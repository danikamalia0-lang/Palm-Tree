# Shared strict schema; older projects can omit sandblast and optional PBR map fields.
module NEXA
 module CPUCandidateR66
  module MaterialControlR90
   FEATURES=%w[emission_color emission_strength ior metallic roughness transmission type].freeze
   OPTIONAL=%w[sandblast base_color image_fade height_mode height_strength flip_y ao_strength maps].freeze
   TYPES=%w[Generic Wood Metal Glass Fabric Marble Concrete].freeze
   HEIGHT_MODES=%w[Bump Normal Displacement].freeze
   MAP_SLOTS=%w[albedo normal height roughness metalness ao].freeze
   VALUES={'roughness'=>[0,1],'metallic'=>[0,1],'transmission'=>[0,1],'ior'=>[1,3],'emission_strength'=>[0,100],'sandblast'=>[0,1],'image_fade'=>[0,1],'height_strength'=>[0,1],'ao_strength'=>[0,1]}.freeze
   def self.sha_png?(v); v.is_a?(String) && v.match?(/\A[0-9a-f]{64}\.png\z/); end
   def self.color3?(c); c.is_a?(Array) && c.length==3 && c.all?{|v|v.is_a?(Numeric) && v.finite? && v.between?(0,1)}; end
   def self.valid_maps?(maps)
    maps.is_a?(Hash) && (maps.keys - MAP_SLOTS).empty? && maps.values.all?{|v| sha_png?(v)}
   end
   def self.valid?(m)
    return false unless m.is_a?(Hash)
    keys=m.keys
    return false unless (FEATURES - keys).empty? && (keys - (FEATURES + OPTIONAL)).empty? && TYPES.include?(m['type'])
    return false unless VALUES.all?{|k,(lo,hi)| !m.key?(k) ? %w[sandblast image_fade height_strength ao_strength].include?(k) : (v=m[k]; v.is_a?(Numeric) && v.finite? && v.between?(lo,hi))}
    return false unless color3?(m['emission_color'])
    return false if m.key?('base_color') && !color3?(m['base_color'])
    return false if m.key?('height_mode') && !HEIGHT_MODES.include?(m['height_mode'])
    return false if m.key?('flip_y') && ![true,false].include?(m['flip_y'])
    return false if m.key?('maps') && !valid_maps?(m['maps'])
    m['type']=='Glass' || (m['transmission']==0 && m.fetch('sandblast',0)==0)
   end
   def self.id?(v);v.is_a?(String) && v.match?(/\A[0-9a-f]{64}\z/);end
   def self.reset?(v)
    id?(v) || (v.is_a?(Hash) && v.keys.sort==%w[id pick_serial] && id?(v['id']) &&
               v['pick_serial'].is_a?(Integer) && v['pick_serial']>0)
   end
   def self.target?(v)
    v.is_a?(Hash) && [%w[id settings],%w[id pick_serial settings]].include?(v.keys.sort) &&
      v['id'].is_a?(String) && v['id'].match?(/\A[0-9a-f]{64}\z/) &&
      (!v.key?('pick_serial') || (v['pick_serial'].is_a?(Integer) && v['pick_serial']>0)) && valid?(v['settings'])
   end
  end
 end
end
