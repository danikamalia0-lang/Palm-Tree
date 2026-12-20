"""Native combined snapshot worker; Blender CPU or explicit NVIDIA GPU, no host model edits."""
import sys
# Fail before importing the NEXA package if the embedded interpreter did not
# apply the launch policy. This does not modify the separate Python -I -B host.
if not (sys.dont_write_bytecode and sys.flags.no_user_site and sys.flags.safe_path):
    raise RuntimeError('NEXA Blender Python startup policy was not applied')
import os,json,hashlib,re
from pathlib import Path
import bpy
from mathutils import Matrix, Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
from blender_texture_015_r14_fix2 import build
from persistent_015_r36_protocol import serve
from production_plan_015_r65 import config, effective_roughness
from atmosphere_r66f import normalize, refs, verify_bytes
import math
from gpu_r68 import configure

def quality(scene,samples):
    c=scene.cycles
    c.samples=samples
    # Older frozen jobs retain the settings used by their original plan.
    if samples in (8,32):return
    c.use_adaptive_sampling=True
    c.adaptive_min_samples=12 if samples==24 else 24
    c.adaptive_threshold=.045 if samples==24 else .02
    c.sample_clamp_indirect=5.0
    c.use_denoising=False
    try:
        c.denoiser='OPENIMAGEDENOISE'
        c.denoising_input_passes='RGB_ALBEDO_NORMAL'
        c.denoising_prefilter='ACCURATE'
        c.use_denoising=True
    except (AttributeError,TypeError,ValueError):
        c.use_denoising=False
    print('NEXA_QUALITY',samples,'OIDN' if c.use_denoising else 'SAMPLING_ONLY',flush=True)

def render(folder):
    p=json.loads((folder/'plan.json').read_text(encoding='utf-8'));s=config(p,p['settings'])
    if not all(type(p[k]) is int and 1<=p[k]<=1920 for k in ('width','height')):raise ValueError('Invalid dimensions')
    for m in p['materials'].values():
        n=m['texture']
        if n is not None and (not re.fullmatch('[0-9a-f]{64}\\.png',n) or hashlib.sha256((folder/n).read_bytes()).hexdigest()+'.png'!=n):raise ValueError('Texture hash mismatch')
    samples=p.get('samples',8)
    if type(samples) is not int or samples not in (8,24,32,64):raise ValueError('Invalid samples')
    scene=build(p,folder);quality(scene,samples)
    compute=configure(bpy,scene,p.get("compute_mode","CPU"))
    atm=normalize(p['atmosphere'],s['lights']) if 'atmosphere' in p else None
    for name in refs(p):verify_bytes(name,(folder/name).read_bytes())
    actual_ies={};actual_hdr=None;actual_rotation=0.0
    material_actual={};light_actual=[];textures={}
    sockets={'roughness':'Roughness','metallic':'Metallic','transmission':'Transmission Weight','ior':'IOR','emission_color':'Emission Color','emission_strength':'Emission Strength'}
    for k,m in s['materials'].items():
        bs=bpy.data.materials[k].node_tree.nodes.get('Principled BSDF');a={}
        for field,socket in sockets.items():
            val=effective_roughness(m) if field=='roughness' else m[field];bs.inputs[socket].default_value=(*val,1) if field=='emission_color' else val
            actual=bs.inputs[socket].default_value;a[field]=list(actual)[:3] if field=='emission_color' else float(actual)
        material_actual[k]=a
    for l in s['lights']:
        data=bpy.data.lights.new(l['id'],l['type']);obj=bpy.data.objects.new(l['id'],data);scene.collection.objects.link(obj)
        obj.location=l['location'];data.color=l['color'];data.energy=l['energy']
        if 'radius' in l:data.shadow_soft_size=l['radius']
        if 'right' in l:
            z=-Vector(l['direction']).normalized();x=Vector(l['right']).normalized();y=z.cross(x).normalized()
            x=y.cross(z).normalized()
            obj.rotation_euler=Matrix((x,y,z)).transposed().to_euler()
        elif 'direction' in l:obj.rotation_euler=Vector(l['direction']).to_track_quat('-Z','Y').to_euler()
        if l['type']=='SPOT':data.spot_size=l['angle'];data.spot_blend=l['blend']
        if l['type']=='AREA':data.shape='RECTANGLE';data.size=l['size'];data.size_y=l['size_y']
        a=dict(id=obj.name,type=data.type,location=list(obj.location),color=list(data.color),energy=float(data.energy))
        if 'radius' in l:a['radius']=float(data.shadow_soft_size)
        if 'direction' in l:a['direction']=list(obj.rotation_euler.to_quaternion() @ Vector((0,0,-1)))
        if 'right' in l:a['right']=list(obj.rotation_euler.to_quaternion() @ Vector((1,0,0)))
        if l['type']=='SPOT':a.update(angle=float(data.spot_size),blend=float(data.spot_blend))
        if l['type']=='AREA':
            if data.shape!='RECTANGLE':raise ValueError('Wrong area shape')
            a.update(size=float(data.size),size_y=float(data.size_y))
        light_actual.append(a)
        if atm and l['id'] in atm['ies']:
            name=atm['ies'][l['id']];data.use_nodes=True;nt=data.node_tree;nt.nodes.clear()
            ies=nt.nodes.new('ShaderNodeTexIES');ies.mode='EXTERNAL';ies.filepath=str(folder/name);ies.inputs['Strength'].default_value=1.0
            em=nt.nodes.new('ShaderNodeEmission');em.inputs['Color'].default_value=(*l['color'],1);out=nt.nodes.new('ShaderNodeOutputLight')
            nt.links.new(ies.outputs['Fac'],em.inputs['Strength']);nt.links.new(em.outputs['Emission'],out.inputs['Surface'])
            if len(nt.links)!=2 or Path(ies.filepath).name!=name:raise ValueError('IES node connection')
            actual_ies[l['id']]=Path(ies.filepath).name
    bg=scene.world.node_tree.nodes.get('Background');bg.inputs['Strength'].default_value=s['world_strength'];scene.view_settings.exposure=s['visual']['exposure'];scene.view_settings.gamma=s['visual']['gamma']
    if atm and atm['hdr']:
        nt=scene.world.node_tree;tex=nt.nodes.new('ShaderNodeTexEnvironment');tex.image=bpy.data.images.load(str(folder/atm['hdr']),check_existing=False);tex.projection='EQUIRECTANGULAR'
        coord=nt.nodes.new('ShaderNodeTexCoord');mapping=nt.nodes.new('ShaderNodeMapping');mapping.vector_type='POINT';mapping.inputs['Rotation'].default_value[2]=math.radians(atm['rotation'])
        nt.links.new(coord.outputs['Generated'],mapping.inputs['Vector']);nt.links.new(mapping.outputs['Vector'],tex.inputs['Vector']);nt.links.new(tex.outputs['Color'],bg.inputs['Color'])
        if not all(any(l.from_node==a and l.to_node==b for l in nt.links) for a,b in ((coord,mapping),(mapping,tex),(tex,bg))):raise ValueError('HDR node connection')
        actual_hdr=Path(tex.image.filepath).name;actual_rotation=math.degrees(mapping.inputs['Rotation'].default_value[2])
    for k,m in p['materials'].items():
        if m['texture'] is None:continue
        nt=bpy.data.materials[k].node_tree;img=next(n for n in nt.nodes if n.type=='TEX_IMAGE');uv=next(n for n in nt.nodes if n.type=='UVMAP');bsdf=nt.nodes.get('Principled BSDF')
        if not any(l.from_node==uv and l.to_node==img for l in nt.links) or not any(l.from_node==img and l.to_node==bsdf for l in nt.links):raise ValueError('Texture connection missing')
        if hashlib.sha256(Path(img.image.filepath).read_bytes()).hexdigest()+'.png'!=m['texture']:raise ValueError('Wrong texture')
        textures[k]=Path(img.image.filepath).name
    scene.render.filepath=str(folder/'combined.png');bpy.ops.render.render(write_still=True)
    r=dict(version=bpy.app.version_string,device=scene.cycles.device,samples=scene.cycles.samples,threads=scene.render.threads,width=scene.render.resolution_x,height=scene.render.resolution_y,triangles=sum(len(o.data.polygons) for o in scene.objects if o.type=='MESH'),uv_loops=sum(len(o.data.uv_layers.active.data) for o in scene.objects if o.type=='MESH' and o.data.uv_layers.active),textures=textures,settings=dict(materials=material_actual,lights=light_actual,visual=dict(exposure=float(scene.view_settings.exposure),gamma=float(scene.view_settings.gamma)),world_strength=float(bg.inputs['Strength'].default_value)))
    r['compute']=compute
    if atm is not None:r['settings']['atmosphere']=dict(hdr=actual_hdr,rotation=actual_rotation,ies=actual_ies)
    (folder/'blender-report.json').write_text(json.dumps(r),encoding='utf-8');print('NEXA_R65_COMPLETE '+folder.name,flush=True)
if __name__=='__main__':
    root=Path(sys.argv[sys.argv.index('--')+1]).resolve();serve(root,(root/'worker-token.txt').read_text(encoding='utf-8'),render,os.getpid())
