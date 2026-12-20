# Explicit scene-profile writes; batch captures stay linked to saved profiles until batch starts.
module NEXA
 module CPUCandidateR66
  module SceneBatch
   VALID_EDGES=[320,640,1280,1920,2048,2560,3840].freeze
   def init_scene_batch
    @output_edge=320;@queued=[];@batch_state='idle';@batch_id=nil;@batch_serial=0;@batch_auto=false;@batch_jobs=[]
   end
   def scene_list
    @model.pages.map{|p| {'id'=>p.persistent_id.to_s,'name'=>p.name}}
   end
   def scene_page(id)
    raise 'Scene ID invalid' unless id.is_a?(String) && id.match?(/\A\d+\z/)
    @model.pages.find{|p|p.persistent_id.to_s==id} || raise('Scene no longer exists')
   end
   def current_profile
    Marshal.load(Marshal.dump({'visual'=>@visual,'overrides'=>@overrides,'lights'=>@lights,'world_strength'=>@world_strength,'ratio'=>output_base_camera_ratio}))
   end
   def validate_profile(p)
    raise 'Invalid profile' unless p.is_a?(Hash) && p.keys.sort==%w[lights overrides ratio visual world_strength] && p['visual'].is_a?(Hash) && p['visual'].keys.sort==%w[exposure gamma]
    number!(p['visual']['exposure'],-3,3);number!(p['visual']['gamma'],0.5,2);number!(p['world_strength'],0,10);number!(p['ratio'],0,4)
    raise 'Invalid profile overrides' unless p['overrides'].is_a?(Hash) && p['overrides'].length<=256 &&
      p['overrides'].all?{|k,m|k.is_a?(String) && k.match?(/\A[0-9a-f]{64}\z/) && MaterialControlR90.valid?(m)}
    raise 'Invalid profile lights' unless p['lights'].is_a?(Array) && p['lights'].length<=8 && p['lights'].all?{|l|l.is_a?(Hash)} && p['lights'].map{|l|l['id']}.uniq.length==p['lights'].length
    p['lights'].each{|l| raise 'Invalid light' unless l.is_a?(Hash) && valid_light_id?(l['id']);extra={'POINT'=>%w[radius],'SPOT'=>%w[radius direction angle blend],'AREA'=>%w[direction size size_y]}[l['type']];raise 'Invalid light fields' unless extra && l.keys.sort==(%w[id type location color energy]+extra).sort;vector!(l['location'],3,-10000,10000);color!(l['color']);number!(l['energy'],0,100000);vector!(l['direction'],3,-1,1) if l.key?('direction');raise 'Zero direction' if l['direction'] && l['direction'].all?{|x|x==0};{'radius'=>[0,100],'angle'=>[0.01,Math::PI],'blend'=>[0,1],'size'=>[0.001,100],'size_y'=>[0.001,100]}.each{|k,b|number!(l[k],*b) if l.key?(k)}}
    p
   end
   def save_scene_profile(id)
    p=scene_page(id);raise 'Select the scene before saving its profile' unless @model.pages.selected_page==p
    raw=encode_portable(portable_scene_payload);started=@model.start_operation('NEXA Save Scene Profile',true);raise 'Cannot start operation' unless started
    begin
      write_portable_page(p,raw);save_output_dimensions(p);raise 'Commit failed' unless @model.commit_operation;started=false
    ensure
      @model.abort_operation if started
    end
   end
   def select_scene_profile(id)
    raise 'Enable Camera Sync to select a scene' unless @camera
    p=scene_page(id);raise 'Scene does not store camera' unless p.use_camera?;bundle=read_portable_page(p);raw=p.get_attribute('NEXA_CPU','profile_v1');profile=bundle ? bundle['profile'] : (raw ? validate_profile(JSON.parse(raw)) : nil)
    @model.pages.selected_page=p
    @atmosphere=bundle ? bundle['atmosphere'] : {'hdr'=>nil,'rotation'=>0.0,'ies'=>{}} if respond_to?(:atmosphere_state)
    if profile
      c=@model.active_view.camera;c.aspect_ratio=profile['ratio'];@model.active_view.camera=c
      @visual=profile['visual'];@overrides=profile['overrides'];@lights=profile['lights'];@world_strength=profile['world_strength']
    end
    shared_apply(shared_load(linked_name(p))) if respond_to?(:linked_name) && linked_name(p) && !linked_override(p)
    @output_page=p;restore_output_dimensions(p);@model.active_view.invalidate;signal('control')
   end
   def apply_profile_to_queue_item(item,payload)
    preset=payload['preset']
    item['visual']=preset['visual'].dup
    item['world_strength']=preset['world_strength']
    if payload['output_dimensions'] && OutputR90.valid_dimensions?(payload['output_dimensions'])
     item['render_size']=payload['output_dimensions']['final'].dup
    end
    item['export_channels']=(payload['export_channels']==true) if payload.key?('export_channels')
    item['depth_range']=payload['depth_range'].to_f if payload['depth_range'].is_a?(Numeric)
   end
   def sync_queued_profile(name,payload)
    return unless @batch_state=='idle' && @queued
    @queued.each do |item|
     apply_profile_to_queue_item(item,payload) if item['profile_name']==name
    end
   end
   def scene_set_profile(req)
    raise 'Finish or clear the current batch before changing scene profiles' unless @batch_state=='idle'
    raise 'Invalid profile assignment' unless req.is_a?(Hash) && req.keys.sort==%w[id name]
    item=@queued.find{|x|x['id']==req['id']} || raise('Queued scene no longer exists')
    name=req['name']
    if name=='' || name.nil?
     item.delete('profile_name')
    else
     raise 'Unknown saved profile' unless respond_to?(:shared_load)
     payload=shared_load(name)
     item['profile_name']=name
     apply_profile_to_queue_item(item,payload)
    end
   end
   def batch_recover(folder)
    raise 'Session or model unavailable' if @closed || !Sketchup.active_model.equal?(@model)
    raise 'Clear batch before recovery' unless @batch_state=='idle' && @queued.empty?
    raise 'Invalid recovery folder' unless folder.is_a?(String) && File.directory?(folder) && !File.symlink?(folder)
    @batch_id=SecureRandom.hex(8);@batch_state='pending';@batch_auto=false;@batch_action='recover';@batch_source=File.expand_path(folder)
   end
   def batch_add
    raise 'Enable both sync controls before adding the current view' unless @live && @camera
    raise 'Batch already started or full' unless @batch_state=='idle' && @queued.length<16
    p=@model.pages.selected_page;id="view-#{@queued.length+1}"
    refresh_light_anchors;refresh_gizmos;profile=current_profile;profile['lights']=resolved_lights;profile.delete('ratio')
    profile['render_size']=output_dimensions['final'].dup if output_dimensions['final']
    profile['atmosphere']=resolved_atmosphere(profile['lights'])
    profile['export_channels']=(@export_channels==true)
    profile['depth_range']=(@depth_range || 20.0).to_f
    pname=(p && respond_to?(:linked_name)) ? linked_name(p) : nil
    profile['profile_name']=pname if pname
    @queued<<profile.merge('id'=>id,'label'=>p ? p.name : 'Current view','packet'=>@snapshot.capture,'revision'=>[1,@revision].max,'output_edge'=>@output_edge)
   end
   def batch_start
    raise 'No queued views' unless @batch_state=='idle' && !@queued.empty?
    @batch_id=SecureRandom.hex(8);@batch_state='pending';@batch_auto=true;@batch_action='create'
   end
   def batch_resume(retry_failed=false)
    raise 'Batch not paused or failed' unless @batch_state== (retry_failed ? 'failed' : 'paused')
    @batch_state='pending';@batch_auto=true;@batch_action=retry_failed ? 'retry' : 'next'
   end
   def batch_tick
    return false unless @batch_id
    if @batch_state=='running'
      p=File.join(@root,"batch-result-#{@batch_serial}.json")
      if File.file?(p)
        d=JSON.parse(File.read(p));raise 'Batch result identity' unless d['token']==@token && d['serial']==@batch_serial && d['id']==@batch_id
        @batch_jobs=d.fetch('jobs');@queued=@batch_jobs.map{|j|{'id'=>j['id'],'label'=>'Recovered '+j['id']}} if @batch_action=='recover';@batch_state=d.fetch('state');@batch_error=d['error'];if @batch_action=='recover' && @batch_state=='recovery_error';@batch_state='idle';@batch_id=nil;@queued=[];reflect;return false;end;raise 'Unknown batch result' unless %w[complete paused failed].include?(@batch_state)
        if @batch_state=='paused' && @batch_auto;@batch_state='pending';@batch_action='next';end
        reflect
      end
    end
    if @batch_state=='pending' && !@active && !@decode
      @batch_serial+=1;d={'token'=>@token,'serial'=>@batch_serial,'id'=>@batch_id,'action'=>@batch_action};d['views']=@queued if @batch_action=='create';d['source']=@batch_source if @batch_action=='recover'
      write("batch-#{@batch_serial}.json",d);@batch_state='running';reflect
    end
    %w[pending running].include?(@batch_state)
   end
   def scene_batch_state
    {'output_edge'=>@output_edge,'scenes'=>scene_list,'selected_scene'=>@model.pages.selected_page&.persistent_id&.to_s,'batch_state'=>@batch_state,'queued'=>@queued.map{|x|x.slice('id','label','render_size','output_edge','profile_name','export_channels')},'batch_jobs'=>@batch_jobs,'batch_error'=>@batch_error,'batch_folder'=>@batch_id ? File.join(@root,'batch-'+@batch_id) : nil}
   end
   def scene_batch_control(field,v)
    case field
    when 'safe_frame';number!(v,0,4);raise 'Enable Camera Sync' unless @camera;clear_output_dimensions;c=@model.active_view.camera;c.aspect_ratio=v;@model.active_view.camera=c;@model.active_view.invalidate;signal('control')
    when 'scene_select';select_scene_profile(v)
    when 'scene_profile_save';save_scene_profile(v)
    when 'scene_set_profile';scene_set_profile(v)
    when 'output_edge';raise 'Invalid output size' unless VALID_EDGES.include?(v) && v.is_a?(Integer) && @batch_state=='idle';@output_edge=v
    when 'batch_add';raise 'Expected true' unless v==true;batch_add
    when 'batch_clear';raise 'Cannot clear active batch' unless v==true && %w[idle complete].include?(@batch_state);@queued=[];@batch_state='idle';@batch_id=nil;@batch_jobs=[];@batch_error=nil
    when 'batch_start';raise 'Expected true' unless v==true;batch_start
    when 'batch_pause';raise 'No running batch' unless v==true && %w[pending running].include?(@batch_state);@batch_auto=false;if @batch_state=='pending' && !%w[create recover].include?(@batch_action);@batch_state='paused';end
    when 'batch_resume';raise 'Expected true' unless v==true;batch_resume
    when 'batch_retry';raise 'Expected true' unless v==true;batch_resume(true)
    else;raise 'Unknown field';end
   end
  end
 end
end
