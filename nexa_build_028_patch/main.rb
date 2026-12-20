require 'sketchup.rb'
require 'json'
require 'digest'
require 'base64'
require 'tmpdir'
require 'securerandom'
require_relative 'nexa_snapshot_015_r64c_fix1'
require_relative 'capture_scheduler_015_r64n'
require_relative 'sync_gate_015_r64f'
require_relative 'scene_batch'
require_relative 'delivery'
require_relative 'file_picker_r90'
require_relative 'atmosphere'
require_relative 'portable_profiles'
require_relative 'viewport_tools'
require_relative 'linked_profiles'
require_relative 'light_components'
require_relative 'gizmo_r90'
require_relative 'output_r90'
require_relative 'runtime_setup'
require_relative 'standalone_bridge'
module NEXA
  module CPUCandidateR66
    MAX_FRAME_BYTES = 32 * 1024 * 1024 # 32 MiB to accommodate lossless 4K PNG frames
    class ViewEvents < Sketchup::ViewObserver
      def initialize(owner); @owner=owner; end
      def onViewChanged(view); @owner.signal('camera'); end
    end
    class ModelEvents < Sketchup::ModelObserver
      def initialize(owner); @owner=owner; end
      def onActivePathChanged(model); @owner.signal('model'); end
      def onTransactionCommit(model); @owner.signal('model'); end
      def onTransactionUndo(model); @owner.signal('model'); end
      def onTransactionRedo(model); @owner.signal('model'); end
    end
    class Session
      include SceneBatch
      include Delivery
      include FilePickerR90
      include Atmosphere
      include PortableProfiles
      include ViewportTools
      include LinkedProfiles
      include LightComponents
      include GizmoR90
      include OutputR90
      attr_reader :root, :displayed, :pid, :closed, :error, :standalone
      def initialize(python, root=nil, compute_mode="AUTO", standalone: false)
        raise "Unsupported mode" unless %w[CPU CUDA OPTIX AUTO].include?(compute_mode)
        @compute_mode=compute_mode
        raise 'Choose a local python.exe' unless File.file?(python) && File.basename(python).downcase=='python.exe'
        @model=Sketchup.active_model;@root=root || Dir.mktmpdir('nexa-r66-');@token=SecureRandom.hex(16);@seq=0;@revision=0;@displayed=[];@visual={'exposure'=>0.0,'gamma'=>1.0};@live=@camera=true;@overrides={};@lights=[];@world_strength=1.0;@materials=[];@unmatched=[];@export_channels=false;@depth_range=20.0;refresh_light_anchors
        init_scene_batch;init_atmosphere(python);refresh_gizmos;@scheduler=R64N::CaptureScheduler.new;@gate=SyncR64F::Gate.new;@snapshot=SnapshotR64CFix1::Session.new(@model,@root)
        @view=@model.active_view;@vo=ViewEvents.new(self);@mo=ModelEvents.new(self);@view.add_observer(@vo);@model.add_observer(@mo)
        File.binwrite(File.join(@root,'heartbeat'),'active')
        @pid=RuntimeSetup.spawn_python(python,File.join(__dir__,'engine','session_r66.py'),@root,@token,@compute_mode, out:File.join(@root,'service.log'),err:[:child,:out])
        @standalone=StandaloneBridge.new(python,@root,@token,self) if standalone
        @preview=UI::HtmlDialog.new(dialog_title:'NEXA Preview',preferences_key:'NEXA_R66_PREVIEW',width:760,height:520,resizable:true,style:UI::HtmlDialog::STYLE_DIALOG) unless standalone
        @settings=UI::HtmlDialog.new(dialog_title:'NEXA Settings',preferences_key:'NEXA_R66_SETTINGS',width:380,height:420,resizable:true,style:UI::HtmlDialog::STYLE_DIALOG)
        @preview&.add_action_callback('ready'){|_,_|@ready=true;signal('initial')}
        @preview&.add_action_callback('capture'){|_,_|delivery_dialog('capture')}
        @settings.add_action_callback('hdr_import'){|_,_|atmosphere_dialog('hdr')}
        @settings.add_action_callback('ies_import'){|_,slot|atmosphere_dialog('ies',slot)}
        @settings.add_action_callback('profile_export'){|_,_|delivery_dialog('profile_export')}
        @settings.add_action_callback('profile_import'){|_,_|delivery_dialog('profile_import')}
        @preview&.add_action_callback('settings'){|_,_|@settings.show}
        @preview&.add_action_callback('frame_ready'){|_,raw| guard{ack(JSON.parse(raw))}}
        @preview&.add_action_callback('frame_committed'){|_,raw| guard{committed(JSON.parse(raw))}}
        @settings.add_action_callback('ready'){|_,_| reflect}
        @settings.add_action_callback('pick_material'){|_,_| viewport_start('material')}
        @settings.add_action_callback('place_light'){|_,slot| viewport_start('light',slot)}
        @settings.add_action_callback('recover_batch'){|_,_|batch_file_dialog('batch_recover')}
        @settings.add_action_callback('export_batch'){|_,_|batch_file_dialog('batch_export')}
        @settings.add_action_callback('control'){|_,raw|guard{control(JSON.parse(raw))}}
        @preview&.set_on_closed{close};@preview&.set_html(File.read(File.join(__dir__,'preview.html')));@settings.set_html(File.read(File.join(__dir__,'settings.html')))
        @preview&.show;@timer=UI.start_timer(0.1,true){tick}
      rescue StandardError=>e
        close(e.message);raise
      end
      def guard;yield;rescue StandardError=>e;close(e.message);end
      def signal(source);@scheduler.signal(source) unless @closed;end
      def reflect
        state={'compute_mode'=>@compute_mode,'live'=>@live,'camera'=>@camera,'exposure'=>@visual['exposure'],'gamma'=>@visual['gamma'],'materials'=>@materials,'overrides'=>@overrides,'lights'=>effective_lights,'world_strength'=>@world_strength,'unmatched'=>@unmatched,'safe_frame'=>@model.active_view.camera.aspect_ratio,'export_channels'=>(@export_channels==true),'depth_range'=>@depth_range}.merge(scene_batch_state).merge(linked_state).merge('atmosphere'=>atmosphere_state).merge('output_dimensions'=>output_dimensions,'output_safe_frame'=>output_safe_frame_enabled?,'hdr'=>!@atmosphere['hdr'].nil?,'hdr_rotation'=>@atmosphere['rotation']).merge('viewport_pick'=>@viewport_pick,'viewport_status'=>@viewport_status,'material_pending'=>material_pick_waiting?)
        @settings.execute_script("window.reflect(#{JSON.generate(state)})") if @settings.visible?
        if @ready && !@closed; @standalone ? (@standalone.modes(state);@standalone.material_state(state);@standalone.light_state('lights'=>state['lights'],'anchors'=>(@anchor_positions||{}).keys,'ies'=>state['atmosphere']['ies'].keys);@standalone.scene_state(state);@standalone.viewport_state(state);@standalone.gizmo_state(gizmo_state)) : @preview.execute_script("window.modes(#{JSON.generate(state)})");end
      end
      def control(d)
        raise 'Model changed' unless Sketchup.active_model.equal?(@model)
        raise 'Invalid control' unless d.keys.sort==%w[field value]
        v=d['value'];case d['field']
        when 'live','camera'
          raise 'Expected boolean' unless [true,false].include?(v)
          d['field']=='live' ? @live=v : @camera=v;@scheduler.modes(@live,@camera)
          if !@live && material_pick_waiting?
            cancel_material_pick
          end
        when 'export_channels'
          raise 'Expected boolean' unless [true,false].include?(v)
          @export_channels=v;signal('control')
        when 'depth_range'
          number!(v,1,200)
          @depth_range=v.to_f;signal('control')
        when 'exposure','gamma'
          lo,hi=d['field']=='exposure' ? [-3,3] : [0.5,2]
          raise 'Invalid visual value' unless v.is_a?(Numeric) && v.finite? && v.between?(lo,hi)
          if @visual[d['field']]!=v;@visual=@visual.merge(d['field']=>v);signal('control');end
        when 'material'
          raise 'Invalid material request' unless MaterialControlR90.target?(v)
          if !@materials.any?{|m|m['id']==v['id']}
            @standalone&.send('material_notice',{'message'=>'Selection changed; pick again.'})
            return
          end
          if v['pick_serial'] && !valid_material_pick?(v['id'],v['pick_serial'])
            @standalone&.send('material_notice',{'message'=>'Viewport material changed; pick again.'})
            return
          end
          m=v['settings']
          if m['type']=='Glass' && !m.key?('sandblast') && @overrides[v['id']]&.key?('sandblast')
            m=m.merge('sandblast'=>@overrides[v['id']]['sandblast'])
          end
          if !@overrides.key?(v['id']) && @overrides.length>=256
            @standalone&.send('material_notice',{'message'=>'Override limit reached; reset a group first.'})
            return
          end
          if @overrides[v['id']]!=m;@overrides=@overrides.merge(v['id']=>m);signal('control');end
        when 'material_reset'
          raise 'Invalid material reset' unless MaterialControlR90.reset?(v)
          id=v.is_a?(Hash) ? v['id'] : v
          if v.is_a?(Hash) && !valid_material_pick?(id,v['pick_serial'])
            @standalone&.send('material_notice',{'message'=>'Viewport material changed; pick again.'})
            return
          end
          if @overrides.key?(id);@overrides=@overrides.reject{|k,_|k==id};signal('control');end
        when 'output_dimensions';output_dimensions_control(v)
        when 'output_safe_frame';output_safe_frame_control(v)
        when 'light'
          if v.nil?;ls=[]
          else
            raise 'Invalid light' unless v.is_a?(Hash) && valid_light_id?(v['id'])
            extra={'POINT'=>%w[radius],'SPOT'=>%w[radius direction angle blend],'AREA'=>%w[direction size size_y]}[v['type']]
            raise 'Invalid light fields' unless extra && v.keys.sort==(%w[id type location color energy]+extra).sort
            vector!(v['location'],3,-10000,10000);color!(v['color']);number!(v['energy'],0,100000)
            vector!(v['direction'],3,-1,1) if v.key?('direction');raise 'Zero direction' if v['direction'] && Math.sqrt(v['direction'].sum{|x|x*x})<1e-8
            {'radius'=>[0,100],'angle'=>[0.01,Math::PI],'blend'=>[0,1],'size'=>[0.001,100],'size_y'=>[0.001,100]}.each{|k,b|number!(v[k],*b) if v.key?(k)}
            ls=@lights.reject{|l|l['id']==v['id']}+[v];raise 'Light limit' if ls.length>8
          end
          if @lights!=ls;@lights=ls;signal('control');end
        when 'detach_anchor';begin;detach_light_anchor(v);rescue StandardError=>e;UI.messagebox('NEXA anchor: '+e.message);end
        when 'light_remove'
          raise 'Invalid light ID' unless valid_light_id?(v)
          @lights=@lights.reject{|l|l['id']==v};signal('control')
        when 'hdr_rotation','hdr_clear','ies_clear';atmosphere_control(d['field'],v)
        when 'world_strength'
          number!(v,0,10);if @world_strength!=v;@world_strength=v;signal('control');end
        when 'shared_save','shared_link','shared_unlink','shared_override';begin;linked_control(d['field'],v);rescue StandardError=>e;UI.messagebox('NEXA profile: '+e.message);end
        else;scene_batch_control(d['field'],v);end;prune_ies;reflect
      end
      def valid_light_id?(v);v.is_a?(String) && v.match?(/\A(?:local-light|light-[2-8])\z/);end
      def number!(v,lo,hi);raise 'Invalid numeric setting' unless v.is_a?(Numeric) && v.finite? && v.between?(lo,hi);end
      def vector!(v,n,lo,hi);raise 'Invalid vector' unless v.is_a?(Array) && v.length==n;v.each{|x|number!(x,lo,hi)};end
      def color!(v);vector!(v,3,0,1);end
      def write(name,d)
        p=File.join(@root,name);raise 'Duplicate request' if File.exist?(p);File.binwrite(p+'.tmp',JSON.generate(d));File.rename(p+'.tmp',p)
      end
      def prune_session_cache
        packets=[@gate.packet,@active&&@active['packet'],@latest&&@latest['packet']]
        packets.concat((@queued||[]).map{|view|view['packet'] if view.is_a?(Hash)})
        keep=packets.compact.select{|p|p.is_a?(Hash)}.map{|p|p['asset_dir']}.compact
        deadline=Process.clock_gettime(Process::CLOCK_MONOTONIC)+0.5
        @snapshot.prune_owned_assets(keep,deadline)
        displayed=@displayed.last
        pins=[@seq,displayed&&displayed['seq'],@decode&&@decode['seq'],@file_picker&&@file_picker[:capture_seq]].compact
        pins.concat((@cancelled_capture_pins||{}).values)
        (@owned_results||{}).keys.each do |n|
          break if Process.clock_gettime(Process::CLOCK_MONOTONIC)>=deadline
          next if pins.include?(n)
          hashes=@owned_results[n]
          files={"job-#{n}.json"=>hashes['job'],"result-#{n}.json"=>hashes['result'],"frame-#{n}.png"=>hashes['frame']}
          begin
            safe=files.all? do |name,hash|
              f=File.join(@root,name)
              (!File.exist?(f) && !File.symlink?(f)) || (hash && File.file?(f) && !File.symlink?(f) && Digest::SHA256.file(f).hexdigest==hash)
            end
            next unless safe
            files.each_key{|name|f=File.join(@root,name);File.delete(f) if File.file?(f) && !File.symlink?(f)}
            @owned_results.delete(n);@owned_jobs.delete(n) if @owned_jobs
          rescue SystemCallError
            next
          end
        end
      end
      def tick
        return if @closed || @busy;@busy=true
        guard do
          raise 'Active model changed' unless Sketchup.active_model.equal?(@model)
          if @standalone
            @standalone.poll;next if @closed
            poll_gizmo_selection
            if !@bridge_beat || Time.now-@bridge_beat>2;@standalone.send('heartbeat');@bridge_beat=Time.now;end
          end
          File.utime(Time.now,Time.now,File.join(@root,'heartbeat')) if File.file?(File.join(@root,'heartbeat'))
          check_material_wait if @pending_material_pick
          poll_current_material
          poll_file_picker
          err=File.join(@root,'service-error.json');raise JSON.parse(File.read(err)).fetch('error') if File.file?(err)
          raise 'Renderer exited' if File.file?(File.join(@root,'service-stopped.json'))
          page=@model.pages.selected_page
          if @output_page!=page && @camera
            @output_page=page
            page ? restore_output_dimensions(page) : clear_output_dimensions
            signal('control');reflect
          end
          path = (@model.active_path || []).map(&:persistent_id)
          if @edit_path != path; @edit_path=path; signal('model'); end
          if @ready && @scheduler.claim
            prune_session_cache
            raise 'Session cache budget reached; close and reopen Preview' if Dir.glob(File.join(@root,'**','*')).sum{|f| File.file?(f) ? File.size(f) : 0}>512*1024*1024
            refresh_light_anchors;refresh_gizmos;lights=resolved_lights;lighting_atmosphere=resolved_atmosphere(lights);@standalone&.gizmo_state(gizmo_state)
            begin
              raw=@snapshot.capture
            rescue RuntimeError=>e
              raise unless @model.active_path && e.message=='No visible faces'
              raw=nil
            end
            if raw
            gate=@gate.accept(raw,live:@live,camera:@camera);key=[gate['revision'],@visual,@overrides,lights,@world_strength,lighting_atmosphere,output_dimensions['preview'],@export_channels,@depth_range]
            if @last_key!=key;@last_key=Marshal.load(Marshal.dump(key));@revision+=1;@latest={'packet'=>gate['packet'],'revision'=>@revision,'visual'=>@visual.dup,'overrides'=>Marshal.load(Marshal.dump(@overrides)),'lights'=>Marshal.load(Marshal.dump(lights)),'world_strength'=>@world_strength,'atmosphere'=>lighting_atmosphere};@latest['render_size']=output_dimensions['preview'] if output_dimensions['preview'];if @export_channels;@latest['export_channels']=true;@latest['depth_range']=@depth_range;end;end
            end
          end
          if @active && !@decode
            p=File.join(@root,"result-#{@seq}.json")
            if File.file?(p)
              d=JSON.parse(File.read(p));raise 'Result identity' unless d['token']==@token && d['seq']==@seq && d['revision']==@active['revision']
              raw=File.binread(File.join(@root,"frame-#{@seq}.png"));raise 'PNG integrity' unless raw.bytesize.between?(45,MAX_FRAME_BYTES) && Digest::SHA256.hexdigest(raw)==d['sha256']
              if @owned_jobs && @owned_jobs[@seq];@owned_results||={};@owned_results[@seq]={'job'=>@owned_jobs[@seq],'result'=>Digest::SHA256.file(p).hexdigest,'frame'=>d['sha256']};end
              if d['revision']==@revision && !@scheduler.pending?
                @decode=d;@standalone ? @standalone.frame(d) : @preview.execute_script("window.frame(#{JSON.generate(d.merge('uri'=>'data:image/png;base64,'+Base64.strict_encode64(raw)))})")
              else;@active=nil;end
            end
          end
          batch_busy=batch_tick
          if !batch_busy && !@active && @latest && !@scheduler.pending?
            raise 'Session render budget reached; reopen Preview' if @seq>=128
            @active=@latest;@latest=nil;@seq+=1;write("job-#{@seq}.json",@active.merge('seq'=>@seq,'token'=>@token))
            @owned_jobs||={};@owned_jobs[@seq]=Digest::SHA256.file(File.join(@root,"job-#{@seq}.json")).hexdigest
          end
        end
      ensure;@busy=false;end
      def ack(d)
        raise 'Frame acknowledgement mismatch' unless @decode && %w[seq revision sha256].all?{|k|d[k]==@decode[k]}
        if d['ok']!=true;(@standalone ? @standalone.discard(@decode['seq']) : @preview.execute_script("window.discard(#{@decode['seq']})"));@decode=nil;@active=nil;return;end
        raise 'Frame dimensions mismatch' unless %w[width height].all?{|k|d[k]==@decode[k]}
        if @decode['revision']==@revision && !@scheduler.pending?
          (@standalone ? @standalone.commit(@decode['seq']) : @preview.execute_script("window.commit(#{@decode['seq']})"))
        else
          (@standalone ? @standalone.discard(@decode['seq']) : @preview.execute_script("window.discard(#{@decode['seq']})"));@decode=nil;@active=nil
        end
      end
      def committed(d)
        raise 'Commit acknowledgement mismatch' unless @decode && d['seq']==@decode['seq'] && d['ok']==true
        @materials=@decode.fetch('materials');@unmatched=@decode.fetch('unmatched');@displayed << @decode;@decode=nil;@active=nil;resolve_pending_material_pick;reflect
      end
      def standalone_scene_ack(d,revision)
        raise 'Invalid scene acknowledgement' unless d.keys==['revision'] && d['revision'].is_a?(Integer) && d['revision']>0 && revision && d['revision']<=revision
        @standalone_scene_ack=d['revision'] if d['revision']==revision
      end
      def standalone_scene_confirmed;@standalone_scene_ack && @standalone_scene_ack==@standalone.scene_revision;end
      def standalone_scene_control(q,state)
        raise 'Scene session unavailable' if @closed || !Sketchup.active_model.equal?(@model)
        f=q['field'];v=q['value'];raise 'Scene state unavailable' unless state
        if %w[scene_select scene_profile_save].include?(f)
          raise 'Scene not in standalone catalog' unless state['scenes'].any?{|x|x['id']==v}
          raise 'Batch active' unless %w[idle complete].include?(@batch_state)
          raise 'Select scene before save' if f=='scene_profile_save' && @model.pages.selected_page&.persistent_id&.to_s!=v
        end
        control({'field'=>f,'value'=>v})
      end
      def standalone_light_ack(d,revision)
        raise 'Invalid lighting acknowledgement' unless d.keys==['revision'] && d['revision'].is_a?(Integer) && d['revision']>0 && revision && d['revision']<=revision
        @standalone_light_ack=d['revision'] if d['revision']==revision
      end
      def standalone_light_confirmed;@standalone_light_ack && @standalone_light_ack==@standalone.light_revision;end
      def standalone_material_ack(d,state)
        raise 'Invalid material acknowledgement' unless d.keys.sort==%w[count total] && d['count'].is_a?(Integer) && d['total'].is_a?(Integer) && state && d['count'].between?(0,256) && d['total']>=d['count']
        @standalone_material_ack=d if d['count']==state['materials'].length && d['total']==state['total']
      end
      def standalone_material_confirmed; @standalone_material_ack && @standalone_material_ack['count']==[@materials.length,256].min && @standalone_material_ack['total']==@materials.length && @materials.length>0;end
      def standalone_settings_ack(d)
        raise "Invalid settings acknowledgement" unless d.keys.sort==%w[ok] && d["ok"]==true
        @standalone_settings_ack=true
      end
      def standalone_settings_confirmed; @standalone_settings_ack==true; end
      def standalone_ready
        raise 'Duplicate standalone ready' if @ready
        @ready=true;signal('initial');reflect
      end
      def standalone_viewport_action(d)
        raise 'Session or model unavailable' if @closed || !Sketchup.active_model.equal?(@model)
        case d.fetch('action')
        when 'pick_selected_face';pick_selected_face
        when 'cancel_material_pick';cancel_material_pick
        when 'pick_material';raise(@viewport_status) unless viewport_start('material')
        when 'place_light';viewport_start('light',d.fetch('slot'))
        when 'detach_anchor';detach_light_anchor(d.fetch('slot'))
        when 'import_ies'
          slot=d.fetch('slot')
          raise 'Select an existing Point or Spot light first' unless @lights.any?{|l|l['id']==slot && %w[POINT SPOT].include?(l['type'])}
          request_file_picker('import_ies','viewport_notice'){|name|adopt_staged_atmosphere(name,'ies',slot);'IES profile imported.'}
        when 'hdr_import'
          request_file_picker('hdr_import','viewport_notice'){|name|adopt_staged_atmosphere(name,'hdr');'HDR imported.'}
        when 'hdr_clear';control({'field'=>'hdr_clear','value'=>true})
        when 'hdr_rotation';control({'field'=>'hdr_rotation','value'=>d.fetch('degrees')})
        when 'preset_import'
          delivery_dialog('profile_import','viewport_notice')
        when 'preset_export'
          delivery_dialog('profile_export','viewport_notice')
        when 'shared_save';shared_save(d.fetch('name'));reflect
        when 'shared_link';shared_link(d.fetch('name'));reflect
        when 'shared_unlink';shared_unlink;reflect
        when 'shared_override';shared_override(d.fetch('enabled'));reflect
        when 'batch_recover','batch_export';batch_file_dialog(d.fetch('action'),'viewport_notice')
        when 'clear_ies';control({'field'=>'ies_clear','value'=>d.fetch('slot')})
        else;raise 'Unknown viewport action'
        end
      end
      def standalone_action(kind)
        case kind
        when 'settings';@settings.show
        when 'capture'
          begin
            delivery_dialog('capture','capture_done')
          rescue StandardError=>e
            @standalone.send('capture_done',{'message'=>e.message.to_s[0,300]}) unless @closed
          end
        when 'close';close
        else;raise 'Unsupported standalone action';end
      end
      def close(error=nil)
        return if @closed
        if @output_overlay_ratio && @model && Sketchup.active_model.equal?(@model) && @model.pages.selected_page==@output_page
          begin;write_output_camera_ratio(output_base_camera_ratio);rescue StandardError;nil;end
        end
        @closed=true;@error=error;stop_file_picker
        @model.select_tool(nil) if @viewport_tool&.active && Sketchup.active_model.equal?(@model)
        UI.stop_timer(@timer) if @timer;@scheduler&.close;@snapshot&.close
        @view.remove_observer(@vo) if @view && @vo;@model.remove_observer(@mo) if @model && @mo
        File.binwrite(File.join(@root,'stop.flag'),'stop') if @root && @pid
        @standalone&.close;@settings&.close;@preview&.close
        if @pid
          pid=@pid; timer=nil; timer=UI.start_timer(1,true){begin; UI.stop_timer(timer) if Process.waitpid(pid,Process::WNOHANG); rescue Errno::ECHILD; UI.stop_timer(timer); end}
        end
        UI.messagebox('NEXA: '+error) if error && !ENV['NEXA_R66_TEST']
      end
    end
    def self.open(standalone: false)
      return if @session && !@session.closed
      return if @setup_pending
      choice=RuntimeSetup.choose;return unless choice
      python,mode=choice
      @setup_pending=true
      root=Dir.mktmpdir('nexa-r87-setup-');job=RuntimeSetup.verify(python,root)
      timer=nil
      timer=UI.start_timer(0.25,true) do
        next if job.alive?
        UI.stop_timer(timer);@setup_pending=false
        begin
          data=job.value;Dir.rmdir(root) if !data['error'] && Dir.exist?(root) && Dir.empty?(root)
          if data['error']
            UI.messagebox("NEXA runtime startup: #{data['error']}\nDiagnostics: #{data['diagnostics'] || root}")
          else
            @session=Session.new(python,nil,mode,standalone: standalone)
          end
        rescue StandardError=>e
          UI.messagebox('NEXA setup: '+e.message)
        end
      end
    rescue StandardError=>e;UI.messagebox('NEXA: '+e.message)
    end
    unless file_loaded?(__FILE__)
      UI.menu('Extensions').add_item('NEXA Render | Standalone Preview'){open(standalone: true)}
      UI.menu('Extensions').add_item('NEXA Render | Legacy Preview'){open}
      file_loaded(__FILE__)
    end
  end
end
