require_relative 'material_control_r90'
require 'json'
require 'digest'
require 'securerandom'
module NEXA
 module CPUCandidateR66
  class StandaloneBridge
   attr_reader :pid, :folder, :exit_code
   ACTIONS=%w[settings capture close].freeze
   VALID_EDGES=[320,640,1280,1920,2048,2560,3840].freeze
   def initialize(python, root, token, owner, app: File.join(__dir__,'engine','standalone_r69.py'))
    @owner=owner;@token=token;@folder=File.join(root,'standalone');Dir.mkdir(@folder);@out=0;@in=0;@last=Time.now;@closed=false
    write('session.json',{'token'=>token,'protocol'=>1})
    @pid=RuntimeSetup.spawn_python(python,app,@folder,token,out:File.join(@folder,'app.log'),err:[:child,:out])
   end
   def write(name,value)
    p=File.join(@folder,name);raise 'Bridge collision' if File.exist?(p);tmp=p+'.'+SecureRandom.hex(8)+'.tmp';File.open(tmp,'wb'){|f|f.write(JSON.generate(value))};File.rename(tmp,p)
   ensure
    File.delete(tmp) if tmp && File.exist?(tmp)
   end
   def send(kind,data={})
    return if @closed
    @out+=1;write("host-#{@out}.json",{'token'=>@token,'index'=>@out,'kind'=>kind,'data'=>data})
   end
   def frame(d);send('frame',d.slice('seq','revision','sha256','width','height','compute'));end
   def modes(s);send('modes',s.slice('live','camera','compute_mode','exposure','gamma','world_strength','safe_frame','output_edge','batch_state','output_dimensions','output_safe_frame','export_channels','depth_range','hdr','hdr_rotation','shared_names','shared_link','shared_override','selected_scene'));end
   def material_state(s)
    materials=s.fetch('materials'); overrides=s.fetch('overrides');catalog=materials.first(256)
    picked=s['viewport_pick'] && materials.find{|m|m['id']==s['viewport_pick']['id']}
    catalog[-1]=picked if picked && !catalog.include?(picked)
    ids=catalog.map{|m|m.fetch('id')};data={'materials'=>catalog,'overrides'=>overrides.select{|k,_|ids.include?(k)},'total'=>materials.length}
    return if @material_data==data
    @material_data=Marshal.load(Marshal.dump(data));send('material_state',data)
   end
   def viewport_state(s)
    data={'pick'=>s['viewport_pick'],'message'=>s['viewport_status'].to_s[0,300],'pending'=>s['material_pending']==true}
    return if data==@viewport_data
    @viewport_data=data;send('viewport_state',data)
   end
   def validate_viewport_action(d)
    action=d['action']
    valid=if %w[pick_material pick_selected_face cancel_material_pick batch_recover batch_export hdr_import hdr_clear preset_import preset_export shared_unlink].include?(action)
      d.keys==['action']
    elsif %w[shared_save shared_link].include?(action)
      d.keys.sort==%w[action name] && d['name'].is_a?(String) && d['name'].match?(/\A[A-Za-z0-9][A-Za-z0-9 _-]{0,31}\z/)
    elsif action=='shared_override'
      d.keys.sort==%w[action enabled] && [true,false].include?(d['enabled'])
    elsif action=='hdr_rotation'
      d.keys.sort==%w[action degrees] && d['degrees'].is_a?(Numeric) && d['degrees'].finite? && d['degrees'].between?(0,359.999999)
    else
      %w[place_light detach_anchor import_ies clear_ies].include?(action) && d.keys.sort==%w[action slot] && valid_light_id?(d['slot'])
    end
    raise 'Invalid viewport action' unless valid
   end
   def gizmo_state(data)
    return if @gizmo_data==data
    @gizmo_data=data;send('gizmo_state',data)
   end
   def validate_gizmo(d)
    valid=case d['action']
    when 'place';d.keys.sort==%w[action kind] && GizmoR90::KINDS.include?(d['kind'])
    when 'remove','replace_ies','remove_ies';d.keys.sort==%w[action id] && GizmoR90.id?(d['id'])
    when 'update';d.keys.sort==%w[action editor id properties] && GizmoR90.id?(d['id']) && GizmoR90.valid_properties?(d['properties']) && GizmoR90.valid_meta?(d['editor'])
    end
    raise 'Invalid gizmo request' unless valid
   end
   def light_revision;@light_rev;end
   def light_state(s)
    data={'lights'=>s.fetch('lights'),'anchors'=>s.fetch('anchors'),'ies'=>s.fetch('ies')}
    return if @light_data==data
    @light_data=Marshal.load(Marshal.dump(data));@light_rev=(@light_rev||0)+1
    send('light_state',data.merge('revision'=>@light_rev))
   end
   def scene_revision;@scene_rev;end
   def scene_state(s)
    scenes=s.fetch('scenes')
    data={
      'scenes'=>scenes.first(256).map{|x|{'id'=>x.fetch('id'),'name'=>x.fetch('name').to_s[0,160]}},
      'total'=>scenes.length,'selected_scene'=>s['selected_scene'],'camera'=>s['camera'],'live'=>s['live'],
      'batch_state'=>s.fetch('batch_state'),
      'queued'=>s.fetch('queued').map{|x|{'id'=>x.fetch('id'),'label'=>x.fetch('label').to_s[0,160],'render_size'=>x['render_size'],'output_edge'=>x['output_edge'],'profile_name'=>x['profile_name'],'export_channels'=>x['export_channels']==true}},
      'jobs'=>s.fetch('batch_jobs').map{|x|x.slice('id','state')},
      'error'=>s['batch_error'].to_s[0,300],
    }
    return if @scene_data==data
    @scene_data=Marshal.load(Marshal.dump(data));@scene_rev=(@scene_rev||0)+1
    send('scene_state',data.merge('revision'=>@scene_rev))
   end
   def validate_scene_control(d)
    raise 'Invalid scene request' unless d.keys.sort==%w[field revision value] && d['revision'].is_a?(Integer) && d['revision']>0
    f=d['field'];v=d['value']
    valid=if %w[scene_select scene_profile_save].include?(f)
      v.is_a?(String) && v.match?(/\A[0-9]{1,20}\z/)
    elsif f=='scene_set_profile'
      v.is_a?(Hash) && v.keys.sort==%w[id name] &&
        v['id'].is_a?(String) && v['id'].match?(/\Aview-(?:[1-9]|1[0-6])\z/) &&
        v['name'].is_a?(String) && (v['name'].empty? || v['name'].match?(/\A[A-Za-z0-9][A-Za-z0-9 _-]{0,31}\z/))
    elsif %w[batch_add batch_clear batch_start batch_pause batch_resume batch_retry].include?(f)
      v==true
    else
      false
    end
    raise 'Invalid scene control' unless valid
   end
   def commit(seq);send('commit',{'seq'=>seq});end
   def discard(seq);send('discard',{'seq'=>seq});end
   INBOX_RETRY_SECONDS=2.0
   INBOX_IO_ERRORS=[Errno::EACCES,Errno::EPERM,Errno::EBUSY].freeze
   def inbox_clock
    Process.clock_gettime(Process::CLOCK_MONOTONIC)
   end
   def inbox_wait?(operation,p)
    @inbox_retry && @inbox_retry[:key]==[operation,p] && inbox_clock<@inbox_retry[:next_at]
   end
   def inbox_defer(operation,p,error)
    now=inbox_clock;key=[operation,p]
    @inbox_retry={key:key,started:now,next_at:now,attempts:0} unless @inbox_retry && @inbox_retry[:key]==key
    retry_state=@inbox_retry
    raise IOError, "Standalone bridge #{operation} retry exhausted (#{error.class.name})" if now-retry_state[:started]>=INBOX_RETRY_SECONDS
    retry_state[:attempts]+=1
    retry_state[:next_at]=[retry_state[:started]+INBOX_RETRY_SECONDS,now+[0.025*(2**[retry_state[:attempts]-1,4].min),0.25].min].min
    nil
   end
   def read_inbox(p)
    return if inbox_wait?(:read,p)
    stat=File.lstat(p)
    raise 'Bridge message size/path' unless stat.file? && !stat.symlink? && stat.size<=8192
    raw=File.binread(p,8193)
    raise 'Bridge message size/path' if raw.bytesize>8192
    d=JSON.parse(raw)
    raise 'Bridge message identity' unless d.is_a?(Hash)
    @inbox_retry=nil
    d
   rescue Errno::ENOENT=>e
    inbox_defer(:read,p,e) if @inbox_retry && @inbox_retry[:key]==[:read,p]
    nil
   rescue *INBOX_IO_ERRORS, JSON::ParserError=>e
    inbox_defer(:read,p,e)
   end
   def clear_inbox
    return true unless @inbox_remove
    p=@inbox_remove
    return false if inbox_wait?(:cleanup,p)
    begin
     File.delete(p)
    rescue Errno::ENOENT
    rescue *INBOX_IO_ERRORS=>e
     inbox_defer(:cleanup,p,e)
     return false
    end
    @inbox_remove=nil;@inbox_retry=nil
    true
   end
   def poll
    return if @closed
    16.times do
     break unless clear_inbox
     p=File.join(@folder,"app-#{@in+1}.json");d=read_inbox(p);break if d.nil?
     raise 'Bridge message identity' unless d.is_a?(Hash) && d.keys.sort==%w[data index kind token] && d['token']==@token && d['index']==@in+1 && d['data'].is_a?(Hash)
     @last=Time.now
     case d['kind']
     when 'ready';@owner.standalone_ready
     when 'heartbeat';nil
     when 'frame_ready';@owner.ack(d['data'])
     when 'frame_committed';@owner.committed(d['data'])
     when 'control'
      q=d['data'];validate_control(q)
      if %w[output_dimensions output_safe_frame export_channels depth_range].include?(q['field'])
       begin
        @owner.control(q)
       rescue StandardError=>e
        send('viewport_notice',{'action'=>q['field'],'message'=>e.message.to_s[0,300]})
       end
      else
       @owner.control(q)
      end
     when 'viewport_action'
      q=d['data'];validate_viewport_action(q)
      begin
       notice=@owner.standalone_viewport_action(q)
       send('viewport_notice',{'action'=>q['action'],'message'=>%w[batch_recover batch_export].include?(q['action']) ? notice.to_s[0,300] : ''}) unless notice==:picker_pending
      rescue StandardError=>e
       send('viewport_notice',{'action'=>q['action'],'message'=>e.message.to_s[0,300]})
      end
     when 'gizmo_action'
      q=d['data'];validate_gizmo(q)
      begin
       notice=@owner.gizmo_command(q)
       send('gizmo_notice',{'action'=>q['action'],'message'=>''}) unless notice==:picker_pending
      rescue StandardError=>e
       send('gizmo_notice',{'action'=>q['action'],'message'=>e.message.to_s[0,300]})
      end
     when 'scene_ack';@owner.standalone_scene_ack(d['data'],@scene_rev)
     when 'scene_control'
      validate_scene_control(d['data']);q=d['data']
      if q['revision']!=@scene_rev;send('scene_notice',{'ok'=>false,'message'=>'Scene state changed; select again'})
      else
       begin
        @owner.standalone_scene_control(q,@scene_data);send('scene_notice',{'ok'=>true,'message'=>'Request accepted'})
       rescue StandardError=>e
        send('scene_notice',{'ok'=>false,'message'=>e.message.to_s[0,300]})
       end
      end
     when 'light_ack';@owner.standalone_light_ack(d['data'],@light_rev)
     when 'material_ack';@owner.standalone_material_ack(d['data'],@material_data)
     when 'settings_ack';@owner.standalone_settings_ack(d['data'])
     when *ACTIONS;@owner.standalone_action(d['kind'])
     else;raise 'Unsupported standalone action';end
     @in+=1;@inbox_remove=p
     break unless clear_inbox
     break if @closed
    end
    if !@closed && @pid && Process.waitpid(@pid,Process::WNOHANG);@pid=nil;@owner.close('Standalone Preview exited');return;end
    raise 'Standalone Preview heartbeat timeout' if !@closed && Time.now-@last>20
   rescue Errno::ECHILD
    @pid=nil;@owner.close('Standalone Preview exited')
   end
   def validate_control(d)
    raise 'Invalid settings request' unless d.keys.sort==%w[field value]
    v=d['value'];field=d['field'];ranges={'exposure'=>[-3,3],'gamma'=>[0.5,2],'world_strength'=>[0,10],'safe_frame'=>[0,4],'depth_range'=>[1,200]}
    valid=if field=='light_remove';valid_light_id?(v)
    elsif field=='light';valid_light?(v)
    elsif field=='material_reset';MaterialControlR90.reset?(v)
    elsif field=='material'
      MaterialControlR90.target?(v)
    elsif %w[live camera export_channels].include?(field);[true,false].include?(v)
    elsif field=='output_dimensions';OutputR90.valid_dimensions?(v)
    elsif field=='output_safe_frame';v==true || v==false
    elsif field=='output_edge';v.is_a?(Integer) && VALID_EDGES.include?(v)
    elsif ranges.key?(field);v.is_a?(Numeric) && v.finite? && v.between?(*ranges[field]);else;false;end
    raise 'Invalid standalone control' unless valid
   end
   def valid_light_id?(v);v.is_a?(String) && v.match?(/\A(?:local-light|light-[2-8])\z/);end
   def valid_light?(v)
    return false unless v.is_a?(Hash) && valid_light_id?(v['id'])
    extra={'POINT'=>%w[radius],'SPOT'=>%w[radius direction angle blend],'AREA'=>%w[direction size size_y]}[v['type']]
    return false unless extra && v.keys.sort==(%w[id type location color energy]+extra).sort
    number=->(x,a,b){x.is_a?(Numeric) && x.finite? && x.between?(a,b)}
    vector=->(x,a,b){x.is_a?(Array) && x.length==3 && x.all?{|n|number.call(n,a,b)}}
    vector.call(v['location'],-10000,10000) && vector.call(v['color'],0,1) && number.call(v['energy'],0,100000) && (!v.key?('direction') || (vector.call(v['direction'],-1,1) && Math.sqrt(v['direction'].sum{|n|n*n})>=1e-8)) && {'radius'=>[0,100],'angle'=>[0.01,Math::PI],'blend'=>[0,1],'size'=>[0.001,100],'size_y'=>[0.001,100]}.all?{|k,b|!v.key?(k)||number.call(v[k],*b)}
   end
   def close
    return if @closed
    send('stop');@closed=true
    return unless @pid
    pid=@pid;timer=nil;timer=UI.start_timer(0.5,true){begin;pair=Process.waitpid2(pid,Process::WNOHANG);if pair;@exit_code=pair[1].exitstatus;UI.stop_timer(timer);end;rescue Errno::ECHILD;UI.stop_timer(timer);end}
   end
  end
 end
end
