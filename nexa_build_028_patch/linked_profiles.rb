# Shared visual & output profiles; saving automatically updates every linked scene and queued view.
module NEXA
 module CPUCandidateR66
  module LinkedProfiles
   LINK_DICT='NEXA_CPU_LINKS'
   class Store
    def initialize(model,name);@model=model;@prefix=name+':';end
    def get_attribute(d,k);@model.get_attribute(LINK_DICT,@prefix+k);end
    def set_attribute(d,k,v);@model.set_attribute(LINK_DICT,@prefix+k,v);end
    def delete_attribute(d,k);@model.delete_attribute(LINK_DICT,@prefix+k);end
   end
   def linked_names
    raw=@model.get_attribute(LINK_DICT,'names');a=raw ? JSON.parse(raw) : []
    raise 'Invalid shared profile index' unless a.is_a?(Array) && a.length<=16 && a.uniq==a && a.all?{|n|valid_shared_name?(n)};a
   end
   def valid_shared_name?(n);n.is_a?(String) && n.match?(/\A[A-Za-z0-9][A-Za-z0-9 _-]{0,31}\z/);end
   def linked_name(page);n=page.get_attribute(LINK_DICT,'name');raise 'Invalid scene link' if n && !linked_names.include?(n);n;end
   def linked_override(page);page.get_attribute(LINK_DICT,'override')==true;end
   def linked_transaction(label)
    raise 'Session or model unavailable' if @closed || !Sketchup.active_model.equal?(@model)
    started=@model.start_operation(label,true);raise 'Cannot start operation' unless started
    begin;yield;raise 'Commit failed' unless @model.commit_operation;started=false
    ensure;@model.abort_operation if started;end
   end
   def shared_payload
    a=atmosphere_state.merge('ies'=>{})
    data={'schema'=>'nexa-visual-hdr-v2','preset'=>validate_visual_preset(visual_preset),'atmosphere'=>a,'assets'=>portable_assets(a,[])}
    data['output_dimensions']=@output_dimensions if @output_dimensions && OutputR90.valid_dimensions?(@output_dimensions)
    data['export_channels']=(@export_channels==true)
    data['depth_range']=(@depth_range || 20.0).to_f
    data
   end
   def shared_load(name)
    raise 'Shared profile not found' unless linked_names.include?(name)
    page=Store.new(@model,name);h=portable_header(page);raise 'Missing shared profile' unless h
    raw=h['count'].times.map{|i|s=page.get_attribute('','portable_v2_'+i.to_s);raise 'Missing profile chunk' unless s.is_a?(String) && s.bytesize==[PortableProfiles::CHUNK,h['size']-i*PortableProfiles::CHUNK].min;s}.join
    raise 'Shared profile integrity' unless raw.bytesize==h['size'] && Digest::SHA256.hexdigest(raw)==h['sha256']
    d=JSON.parse(raw)
    required=%w[assets atmosphere preset schema]
    optional=%w[output_dimensions export_channels depth_range]
    raise 'Invalid shared schema' unless d.is_a?(Hash) && (d.keys - optional).sort==required && d['schema']=='nexa-visual-hdr-v2'
    if d.key?('output_dimensions') && d['output_dimensions']!=nil && !OutputR90.valid_dimensions?(d['output_dimensions'])
     raise 'Invalid shared output dimensions'
    end
    validate_visual_preset(d['preset']);restore_portable_assets(d['atmosphere'],[],d['assets']);d
   end
   def shared_apply(d)
    p=d['preset'];@visual=p['visual'].dup;@world_strength=p['world_strength'];@atmosphere=d['atmosphere'].merge('ies'=>atmosphere_state['ies'])
    if d.key?('export_channels') && [true,false].include?(d['export_channels'])
     @export_channels=d['export_channels']
    end
    if d.key?('depth_range') && d['depth_range'].is_a?(Numeric) && d['depth_range'].finite? && d['depth_range'].between?(1,200)
     @depth_range=d['depth_range'].to_f
    end
    if d['output_dimensions'] && OutputR90.valid_dimensions?(d['output_dimensions']) && @camera && @batch_state=='idle'
     @output_dimensions=d['output_dimensions'].transform_values{|a|a.dup.freeze}.freeze
     apply_output_safe_frame(@output_dimensions)
    end
    signal('control')
   end
   def shared_save(name)
    raise 'Invalid profile name' unless valid_shared_name?(name);names=linked_names;raise 'Profile limit' if !names.include?(name) && names.length>=16
    payload=shared_payload
    raw=encode_portable(payload)
    linked_transaction('NEXA Save Shared Visual Profile') do
      write_portable_page(Store.new(@model,name),raw)
      @model.set_attribute(LINK_DICT,'names',JSON.generate((names+[name]).uniq))
      # Propagate saved output dimensions immediately to every linked SketchUp scene (unless overridden).
      if payload['output_dimensions']
       @model.pages.each do |pg|
        next unless linked_name(pg)==name && !linked_override(pg)
        pg.set_attribute(OutputR90::DICT,OutputR90::KEY,JSON.generate({'version'=>2,'dimensions'=>payload['output_dimensions'],'safe_frame'=>output_safe_frame_enabled?}))
       end
      end
    end
    # Also update any queued batch views linked to this profile name right away.
    sync_queued_profile(name,payload) if respond_to?(:sync_queued_profile)
    sel=@model.pages.selected_page
    shared_apply(payload) if sel && linked_name(sel)==name && !linked_override(sel)
   end
   def shared_link(name)
    page=@model.pages.selected_page;raise 'Select an existing scene' unless page && portable_header(page)
    d=shared_load(name)
    linked_transaction('NEXA Link Visual Profile'){page.set_attribute(LINK_DICT,'name',name);page.set_attribute(LINK_DICT,'override',false)}
    shared_apply(d)
   end
   def shared_unlink
    page=@model.pages.selected_page;raise 'Select an existing scene' unless page && linked_name(page)
    linked_transaction('NEXA Unlink Visual Profile'){page.delete_attribute(LINK_DICT,'name');page.delete_attribute(LINK_DICT,'override')}
    select_scene_profile(page.persistent_id.to_s)
   end
   def shared_override(v)
    raise 'Expected boolean' unless [true,false].include?(v)
    page=@model.pages.selected_page;raise 'Select a linked scene' unless page && linked_name(page)
    linked_transaction('NEXA Scene Visual Override'){page.set_attribute(LINK_DICT,'override',v)}
    select_scene_profile(page.persistent_id.to_s)
   end
   def linked_state
    p=@model.pages.selected_page;{'shared_names'=>linked_names,'shared_link'=>p ? linked_name(p) : nil,'shared_override'=>p ? linked_override(p) : false}
   end
   def linked_control(field,v)
    case field
    when 'shared_save';shared_save(v)
    when 'shared_link';shared_link(v)
    when 'shared_unlink';raise 'Expected true' unless v==true;shared_unlink
    when 'shared_override';shared_override(v)
    else;raise 'Unknown linked command';end
   end
  end
 end
end
