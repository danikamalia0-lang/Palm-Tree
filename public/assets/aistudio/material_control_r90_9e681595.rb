# Shared strict schema; older projects can omit the opt-in frost amount.
module NEXA
 module CPUCandidateR66
  module MaterialControlR90
   FEATURES=%w[emission_color emission_strength ior metallic roughness transmission type].freeze
   TYPES=%w[Generic Wood Metal Glass Fabric Marble Concrete].freeze
   VALUES={'roughness'=>[0,1],'metallic'=>[0,1],'transmission'=>[0,1],'ior'=>[1,3],'emission_strength'=>[0,100],'sandblast'=>[0,1]}.freeze
   def self.valid?(m)
    return false unless m.is_a?(Hash) && (m.keys.sort==FEATURES || m.keys.sort==(FEATURES+['sandblast']).sort) && TYPES.include?(m['type'])
    return false unless VALUES.all?{|k,(lo,hi)| v=k=='sandblast' ? m.fetch(k,0) : m[k];v.is_a?(Numeric) && v.finite? && v.between?(lo,hi)}
    color=m['emission_color'];return false unless color.is_a?(Array) && color.length==3 && color.all?{|v|v.is_a?(Numeric) && v.finite? && v.between?(0,1)}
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
