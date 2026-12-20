# frozen_string_literal: true
require 'json'

module NEXA
 module CPUCandidateR66
  module OutputR90
   MAX_AXIS=4096
   DICT='NEXA_CPU'
   KEY='output_dimensions_r90'
   def self.valid_dimensions?(v)
    return false unless v.is_a?(Hash) && v.keys.sort==%w[final preview]
    return false unless v.values.all?{|s|s.is_a?(Array) && s.size==2 &&
      s.all?{|n|n.is_a?(Integer)&&n.between?(1,MAX_AXIS)} && s[0]*4>=s[1] && s[0]<=s[1]*4}
    a,b=v.values_at('preview','final')
    a[0]*b[1]==a[1]*b[0]
   end
   def output_dimensions
    @output_dimensions || {'preview'=>nil,'final'=>nil}
   end
   def output_safe_frame_enabled?
    @output_safe_frame_enabled == true
   end
   def output_base_camera_ratio
    current=@model.active_view.camera.aspect_ratio
    @output_overlay_ratio && (current-@output_overlay_ratio).abs<1e-6 ? @output_prior_ratio : current
   end
   def write_output_camera_ratio(ratio)
    view=@model.active_view
    camera=view.camera
    camera.aspect_ratio=ratio
    view.camera=camera
    view.invalidate
   end
   def apply_output_safe_frame(dimensions)
    return unless dimensions && output_safe_frame_enabled?
    prior=output_base_camera_ratio
    w,h=dimensions.fetch('preview')
    overlay=w.to_f/h
    write_output_camera_ratio(overlay)
    @output_prior_ratio=prior
    @output_overlay_ratio=overlay
   end
   def output_safe_frame_control(enabled)
    raise 'Invalid Safe Frame mode' unless enabled==true || enabled==false
    raise 'Enable Camera Sync to change Safe Frame' unless @camera
    raise 'Apply Output dimensions first' if enabled && !@output_dimensions
    return if enabled==output_safe_frame_enabled?
    if enabled
     @output_safe_frame_enabled=true
     begin
      apply_output_safe_frame(@output_dimensions)
     rescue StandardError
      @output_safe_frame_enabled=false
      raise
     end
    else
     write_output_camera_ratio(output_base_camera_ratio) if @output_overlay_ratio
     @output_safe_frame_enabled=false
     @output_overlay_ratio=@output_prior_ratio=nil
    end
    signal('control')
   end
   def output_dimensions_control(v)
    raise 'Output dimensions must share an aspect from 1:4 to 4:1 and fit within 4096 pixels per axis' unless OutputR90.valid_dimensions?(v)
    raise 'Enable Camera Sync to change the output frame' unless @camera
    raise 'Finish or clear the current batch before changing output dimensions' unless @batch_state=='idle'
    apply_output_safe_frame(v)
    @output_dimensions=v.transform_values{|a|a.dup.freeze}.freeze
    signal('control')
   end
   # Called inside the existing Save Scene Profile transaction.
   def save_output_dimensions(page)
    if @output_dimensions
     page.set_attribute(DICT,KEY,JSON.generate({'version'=>2,'dimensions'=>@output_dimensions,'safe_frame'=>output_safe_frame_enabled?}))
    elsif page.get_attribute(DICT,KEY)
     page.delete_attribute(DICT,KEY)
    end
   end
   # Called after restoring the portable camera profile. No model write.
   def restore_output_dimensions(page)
    reset_output_overlay # never replay the previous scene's camera into the new scene
    raw=page.get_attribute(DICT,KEY)
    candidate=raw.is_a?(String) && raw.bytesize<=256 ? JSON.parse(raw) : nil
    if candidate.is_a?(Hash) && candidate.keys.sort==%w[dimensions safe_frame version] && candidate['version']==2
     @output_safe_frame_enabled=candidate['safe_frame']==true
     candidate=candidate['dimensions']
    elsif OutputR90.valid_dimensions?(candidate)
     @output_safe_frame_enabled=true # STEP3 behavior for an old saved record
    end
    @output_dimensions=OutputR90.valid_dimensions?(candidate) ? candidate.transform_values{|a|a.freeze}.freeze : nil
    @output_safe_frame_enabled=false unless @output_dimensions
    apply_output_safe_frame(@output_dimensions)
   rescue JSON::ParserError
    @output_dimensions=nil
   end
   def reset_output_overlay
    @output_safe_frame_enabled=false
    @output_prior_ratio=@output_overlay_ratio=nil
   end
   # Legacy Crop / Safe Frame opts back into legacy sizing; its caller sets the ratio.
   def clear_output_dimensions
    @output_dimensions=nil
    reset_output_overlay
   end
  end
 end
end
