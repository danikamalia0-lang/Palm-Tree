require 'json'
require 'digest'
require 'base64'

module NEXA
 module CPUCandidateR66
  # The SKP entity is the source of truth. No file or process outside the render session.
  module GizmoR90
   DICT='NEXA_R90_LIGHT'
   LIMIT=64 # Kernel production-plan limit; legacy editor still exposes its original eight.
   RANGE={'energy'=>[0,100000],'radius'=>[0,100],'angle'=>[0.01,Math::PI],'blend'=>[0,1],'size'=>[0.001,100],'size_y'=>[0.001,100]}.freeze
   KINDS=%w[POINT SPOT AREA].freeze
   def self.id?(id); id.is_a?(String) && id.match?(/\Ag-[0-9a-f]{32}\z/);end
   def self.fields(kind)
    case kind
    when 'POINT';%w[radius]
    when 'SPOT';%w[radius angle blend]
    when 'AREA';%w[size size_y]
    else;raise 'Unsupported light type'
    end
   end
   def self.valid_properties?(p)
    return false unless p.is_a?(Hash) && %w[POINT SPOT AREA].include?(p['type'])
    keys=%w[type color energy]+fields(p['type'])
    return false unless p.keys.sort==keys.sort && p['color'].is_a?(Array) && p['color'].length==3
    number=->(x,a,b){x.is_a?(Numeric) && x.finite? && x.between?(a,b)}
    p['color'].all?{|x|number.call(x,0,1)} && keys.grep_v(/\A(type|color)\z/).all?{|k|number.call(p[k],*RANGE.fetch(k))}
   end
   def self.defaults(kind)
    p={'type'=>kind,'color'=>[1.0,1.0,1.0],'energy'=>100.0}
    p.merge(fields(kind).to_h{|k|[k,{'radius'=>0.05,'angle'=>Math::PI/4,'blend'=>0.15,'size'=>0.5,'size_y'=>0.5}[k]]})
   end
   def self.render_id(path)
    'g-'+Digest::SHA256.hexdigest(path.map(&:persistent_id).join('/'))[0,32]
   end
   def self.default_meta(kind)
    {'name'=>"#{kind=='AREA' ? 'Rect' : kind.capitalize} Light", 'enabled'=>true, 'show_gizmo'=>true, 'kelvin'=>nil}
   end
   def self.valid_meta?(v)
    v.is_a?(Hash) && v.keys.sort==%w[enabled kelvin name show_gizmo] &&
      v['name'].is_a?(String) && v['name'].bytesize.between?(1,96) &&
      !v['name'].match?(/[[:cntrl:]]/) && !v['name'].strip.empty? &&
      %w[enabled show_gizmo].all?{|k|[true,false].include?(v[k])} &&
      (v['kelvin'].nil? || (v['kelvin'].is_a?(Integer) && v['kelvin'].between?(1000,12000)))
   end
   def self.meta(entity,kind)
    raw=entity.get_attribute(DICT,'editor')
    v=JSON.parse(raw) if raw.is_a?(String) && raw.bytesize<=512
    valid_meta?(v) ? v : default_meta(kind)
   rescue JSON::ParserError
    default_meta(kind)
   end
   def self.normalized(values)
    n=Math.sqrt(values.sum{|x|x*x})
    raise 'Invalid light orientation' unless n.finite? && n>1e-10
    values.map{|x|x/n}
   end
   def self.axis(tr,x,y,z)
    v=Geom::Vector3d.new(x,y,z).transform(tr)
    [v.x,v.y,v.z].map(&:to_f)
   end
   def self.symbol(kind)
    # Edge-only silhouettes preserve the original origin and crosshair.
    cross=[[[-2,0,0],[2,0,0]],[[0,-2,0],[0,2,0]],[[0,0,0],[0,0,-4]]]
    ring=lambda{|pts|pts.zip(pts.rotate)}
    case kind
    when 'POINT';cross+ring.call([[3,0,0],[0,3,0],[-3,0,0],[0,-3,0]])
    when 'SPOT';cross+ring.call([[2,0,-5],[0,2,-5],[-2,0,-5],[0,-2,-5]])+[[[0,0,0],[2,0,-5]],[[0,0,0],[-2,0,-5]]]
    when 'AREA';cross+ring.call([[-4,-2,0],[4,-2,0],[4,2,0],[-4,2,0]])
    when 'IES';cross+ring.call([[3,0,-4],[0,3,-4],[-3,0,-4],[0,-3,-4]])+ring.call([[1.5,0,-6],[0,1.5,-6],[-1.5,0,-6],[0,-1.5,-6]])
    end
   end
   def self.world_light(props,tr,id)
    point=tr.origin
    pos=[point.x,point.y,point.z].map{|v|v.to_f*0.0254}
    raise 'Light position outside render bounds' unless pos.all?{|x|x.finite? && x.between?(-10000,10000)}
    light=props.merge('id'=>id,'location'=>pos)
    if props['type']!='POINT'
     beam=normalized(axis(tr,0,0,-1))
     light['direction']=beam
     if props['type']=='AREA'
      right=axis(tr,1,0,0)
      dot=right.zip(beam).sum{|a,b|a*b}
      light['right']=normalized(right.zip(beam).map{|a,b|a-dot*b})
     end
    end
    light
   end
   def self.scan(model)
    found={};visited=0;incomplete=false
    visit=lambda do |entities,parent,path,depth|
     if depth>64;incomplete=true;return;end
     entities.each do |e|
      next unless e.is_a?(Sketchup::Group) || e.is_a?(Sketchup::ComponentInstance)
      visited+=1
      if visited>100000;incomplete=true;break;end
      world=parent*e.transformation;chain=path+[e]
      raw=e.get_attribute(DICT,'properties')
      if raw
       if raw.is_a?(String) && raw.bytesize<=1024 && model.drawing_element_visible?(Sketchup::InstancePath.new(chain))
        begin
         p=JSON.parse(raw);id=render_id(chain)
         if valid_properties?(p)
          if found.length==LIMIT
           incomplete=true
          else
           raise 'Light identity collision' if found.key?(id)
           kind=e.get_attribute(DICT,'ies') ? 'IES' : p['type']
           found[id]={entity:e,path:chain,properties:p,editor:meta(e,kind),light:world_light(p,world,id)}
          end
         end
        rescue JSON::ParserError,ArgumentError,RuntimeError
         incomplete=true
        end
       end
       next # Marked gizmos contain edges only; do not recurse into the marker.
      end
      visit.call(e.is_a?(Sketchup::Group) ? e.entities : e.definition.entities,world,chain,depth+1)
      break if visited>100000
     end
    end
    visit.call(model.entities,Geom::Transformation.new,[],0)
    [found,incomplete]
   end
   class Place
    attr_reader :active
    def initialize(owner,kind,profile)
     @owner,@kind,@profile=owner,kind,profile
    end
    def activate;@active=true;Sketchup.status_text='NEXA: click to place light; Esc cancels';end
    def deactivate(view);@active=false;Sketchup.status_text='';end
    def onCancel(reason,view);@owner.viewport_cancel;end
    def onLButtonDown(flags,x,y,view);@owner.place_gizmo_at(@kind,@profile,x,y,view);end
   end
   def gizmo_model!
    raise 'Session or model unavailable' if @closed || !Sketchup.active_model.equal?(@model)
   end
   def gizmo_operation(name)
    gizmo_model!;started=@model.start_operation(name,true)
    raise 'Cannot start SketchUp operation' unless started
    begin
     output=yield;raise 'SketchUp commit failed' unless @model.commit_operation
     started=false;output
    ensure
     @model.abort_operation if started
    end
   end
   def stage_gizmo_ies(name)
    gizmo_model!
    raise 'Invalid IES identity' unless name.match?(/\A[0-9a-f]{64}\.ies\z/)
    bytes=File.binread(File.join(@root,'atmosphere-assets',name),512*1024+1)
    raise 'Invalid IES bytes' unless bytes && bytes.bytesize<=512*1024 && Digest::SHA256.hexdigest(bytes)+'.ies'==name
    Base64.strict_encode64(bytes)
   end
   def start_gizmo(kind,profile=nil)
    gizmo_model!
    raise 'Unknown light type' unless KINDS.include?(kind)
    raise 'IES profile required' if kind=='IES' && !profile
    @pending_material_pick=nil;@material_pick_armed=false if respond_to?(:material_pick_waiting?)
    @viewport_tool=Place.new(self,kind=='IES' ? 'SPOT' : kind,profile)
    @model.select_tool(@viewport_tool);@viewport_status='Click a surface or inference point in SketchUp';reflect
   end
   def place_gizmo_at(kind,profile,x,y,view)
    gizmo_model!
    rows,incomplete=GizmoR90.scan(@model)
    raise 'Render light limit reached (64 total); remove a light first' if incomplete || rows.length+@lights.length>=LIMIT
    ip=view.inputpoint(x,y);raise 'No valid placement point' unless ip.valid?
    # InputPoint position is model-space; the new group belongs to active_entities.
    local=@model.edit_transform.inverse*Geom::Transformation.new(ip.position)
    gizmo_operation('NEXA Place Light') do
     e=@model.active_entities.add_group;e.name="NEXA #{profile ? 'IES' : kind} Light"
     GizmoR90.symbol(profile ? 'IES' : kind).each{|a,b|e.entities.add_line(a,b)}
     props=GizmoR90.defaults(kind);props['angle']=Math::PI if profile
     e.set_attribute(DICT,'properties',JSON.generate(props))
     e.set_attribute(DICT,'editor',JSON.generate(GizmoR90.default_meta(profile ? 'IES' : kind)))
     e.set_attribute(DICT,'ies',profile) if profile
     e.transformation=local
    end
    @model.select_tool(nil);@viewport_status='Light placed';refresh_gizmos;signal('control');reflect
   rescue StandardError=>e
    @viewport_status=e.message;reflect unless @closed
   end
   def refresh_gizmos
    @gizmos,@gizmos_limited=GizmoR90.scan(@model)
   end
   def resolved_lights
    (effective_lights+(@gizmos || {}).values.select{|r|r[:editor]['enabled']}.map{|r|r[:light].dup}).first(LIMIT)
   end
   def selected_gizmo_id
    return nil unless @model.respond_to?(:selection) && @model.selection.length==1
    entity=@model.selection.first
    return nil unless entity && entity.respond_to?(:get_attribute) && entity.get_attribute(DICT,'properties')
    GizmoR90.render_id((@model.active_path || [])+[entity])
   end
   def poll_gizmo_selection
    id=selected_gizmo_id
    return if @gizmo_selection==id
    @gizmo_selection=id
    refresh_gizmos if id
    @standalone&.gizmo_state(gizmo_state)
   end
   def gizmo_state
    rows=(@gizmos || {}).map do |id,r|
     {'id'=>id,'properties'=>r[:properties],'ies'=>!r[:entity].get_attribute(DICT,'ies').nil?,
      'editor'=>r[:editor],'editable_here'=>r[:path][0...-1]==(@model.active_path || [])}
    end
    {'rows'=>rows,'selected'=>selected_gizmo_id,'limit'=>LIMIT,'total'=>rows.length+@lights.length,'limited'=>!!@gizmos_limited || rows.length+@lights.length>LIMIT}
   end
   def gizmo_command(d)
    gizmo_model!
    case d.fetch('action')
    when 'place'
     kind=d.fetch('kind')
     return start_gizmo(kind)
    when 'replace_ies','remove_ies'
     id=d.fetch('id');refresh_gizmos
     original=@gizmos.fetch(id){raise 'Light no longer exists'}
     raise 'Select an editable Spot light' unless original[:properties]['type']=='SPOT' && !original[:entity].locked? &&
      original[:path][0...-1]==(@model.active_path || [])
     target=original[:entity]
     previous=target.get_attribute(DICT,'ies')
     if d['action']=='remove_ies'
      raise 'No profile attached' unless previous
      gizmo_operation('NEXA Remove IES Profile'){target.delete_attribute(DICT,'ies')}
      refresh_gizmos;signal('control');reflect
      return
     end
     state=request_file_picker('gizmo_ies','gizmo_notice') do |name|
      gizmo_model!;refresh_gizmos
      row=@gizmos.fetch(id){raise 'Light no longer exists'}
      e=row[:entity]
      raise 'Selected light changed' unless e.equal?(original[:entity]) && !e.locked? && row[:path][0...-1]==(@model.active_path || [])
      raise 'Spot profile changed while choosing a file' unless row[:properties]['type']=='SPOT' && e.get_attribute(DICT,'ies')==previous
      encoded=stage_gizmo_ies(name)
      gizmo_operation('NEXA Change IES Profile'){e.set_attribute(DICT,'ies',encoded)}
      refresh_gizmos;signal('control');reflect;'IES profile changed.'
     end
     @file_picker[:gizmo_action]='replace_ies';state
    when 'update','remove'
     refresh_gizmos;row=@gizmos.fetch(d.fetch('id')){raise 'Light no longer exists'}
     e=row[:entity];raise 'Light is locked' if e.locked?
     raise 'Enter the containing group or component to edit this light' unless row[:path][0...-1]==(@model.active_path || [])
     if d['action']=='update'
      props=d.fetch('properties');raise 'Invalid light properties' unless GizmoR90.valid_properties?(props) && props['type']==row[:properties]['type']
      editor=d.fetch('editor',row[:editor]);raise 'Invalid light editor fields' unless GizmoR90.valid_meta?(editor)
      return if props==row[:properties] && editor==row[:editor]
      gizmo_operation('NEXA Edit Light') do
       e.set_attribute(DICT,'properties',JSON.generate(props))
       e.set_attribute(DICT,'editor',JSON.generate(editor))
       e.name=editor['name']
       if editor['show_gizmo']!=row[:editor]['show_gizmo']
        # Hide only display edges; never hide the light container or change render state.
        e.entities.each{|edge|edge.hidden=!editor['show_gizmo'] if edge.is_a?(Sketchup::Edge)}
       end
      end
     else
      gizmo_operation('NEXA Delete Light'){e.erase!}
     end
     refresh_gizmos;signal('control');reflect
    else;raise 'Unknown gizmo action'
    end
   end
   def resolved_atmosphere(lights)
    data=atmosphere_state;allowed=lights.select{|l|%w[POINT SPOT].include?(l['type'])}.map{|l|l['id']}
    data['ies'].select!{|id,_|allowed.include?(id)}
    budget=4*1024*1024
    (@gizmos || {}).each do |id,row|
     next unless allowed.include?(id)
     encoded=row[:entity].get_attribute(DICT,'ies')
     next unless encoded.is_a?(String) && encoded.bytesize<=700000
     begin
      raw=Base64.strict_decode64(encoded)
      next unless raw.bytesize.between?(1,512*1024) && raw.start_with?("IESNA:LM-63-2002") && raw.bytesize<=budget
      name=Digest::SHA256.hexdigest(raw)+'.ies';folder=File.join(@root,'atmosphere-assets')
      Dir.mkdir(folder) unless File.directory?(folder)
      raise 'Invalid IES asset folder' if File.symlink?(folder) || File.realpath(folder)!=File.join(File.realpath(@root),'atmosphere-assets')
      dest=File.join(folder,name);raise 'Invalid IES asset path' if File.symlink?(dest)
      unless File.exist?(dest)
       File.open(dest,File::WRONLY|File::CREAT|File::EXCL|File::BINARY){|f|f.write(raw)}
      end
      next unless File.file?(dest) && File.size(dest)==raw.bytesize && Digest::SHA256.file(dest).hexdigest+'.ies'==name
      # Revalidate SKP-restored IES through the existing parser, once per content hash.
      @gizmo_ies_valid ||= {}
      unless @gizmo_ies_valid.key?(name)
       _,status=RuntimeSetup.capture_python(@python,File.join(__dir__,'engine','atmosphere_r66f.py'),dest,@root)
       @gizmo_ies_valid[name]=status.success?
      end
      if @gizmo_ies_valid[name];data['ies'][id]=name;budget-=raw.bytesize;end
     rescue ArgumentError,SystemCallError,RuntimeError
      next
     end
    end
    # Override only render copies. Keep the original cone for Remove and Undo.
    lights.each do |light|
     next unless light['type']=='SPOT' && data['ies'].key?(light['id'])
     light['angle']=Math::PI
     light['blend']=0.0
    end
    data
   end
  end
 end
end
