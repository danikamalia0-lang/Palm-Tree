"""Runs only inside an existing Blender's isolated background process."""
import bpy, sys, json
from pathlib import Path
from mathutils import Matrix

def build(d, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.render.engine='CYCLES';scene.cycles.device='CPU';scene.cycles.samples=32;scene.cycles.seed=0
    scene.cycles.use_adaptive_sampling=False;scene.cycles.use_denoising=False
    scene.render.resolution_x=d['width'];scene.render.resolution_y=d['height'];scene.render.resolution_percentage=100
    scene.render.threads_mode='FIXED';scene.render.threads=4;scene.render.image_settings.file_format='PNG';scene.render.image_settings.color_mode='RGB'
    scene.view_settings.view_transform='Standard';scene.view_settings.exposure=0;scene.view_settings.gamma=1
    world=bpy.data.worlds.new('NEXA diagnostic world');world.use_nodes=True;world.node_tree.nodes.get('Background').inputs['Color'].default_value=(*d['world'],1);world.node_tree.nodes.get('Background').inputs['Strength'].default_value=1;scene.world=world
    mats={}
    for name,m in d['materials'].items():
        mat=bpy.data.materials.new(name);mat.use_nodes=True;nodes=mat.node_tree.nodes;links=mat.node_tree.links;bsdf=nodes.get('Principled BSDF');bsdf.inputs['Base Color'].default_value=(*m['rgb'],1);bsdf.inputs['Roughness'].default_value=m['roughness'];bsdf.inputs['Metallic'].default_value=m['metallic']
        if m['texture']:
            img=nodes.new('ShaderNodeTexImage');img.image=bpy.data.images.load(str(out/m['texture']),check_existing=True);img.image.colorspace_settings.name='sRGB';img.extension='REPEAT';img.interpolation='Closest';uv=nodes.new('ShaderNodeUVMap');uv.uv_map='NEXA UV';links.new(uv.outputs['UV'],img.inputs['Vector']);links.new(img.outputs['Color'],bsdf.inputs['Base Color'])
        mats[name]=mat
    for i,m in enumerate(d['meshes']):
        mesh=bpy.data.meshes.new('mesh-'+str(i));mesh.from_pydata(m['vertices'],[],m['faces']);mesh.update();obj=bpy.data.objects.new(mesh.name,mesh);scene.collection.objects.link(obj);mesh.materials.append(mats[m['material']])
        if m['uv']:
            layer=mesh.uv_layers.new(name='NEXA UV')
            assert len(layer.data)==len(m['uv'])
            for j,uv in enumerate(m['uv']):layer.data[j].uv=uv
        for p in mesh.polygons:p.use_smooth=False
    # NEXA XML stores camera right/up/forward in columns; Blender looks along -Z.
    m=d['matrix'];cam=bpy.data.cameras.new('NEXA Camera');obj=bpy.data.objects.new('NEXA Camera',cam);scene.collection.objects.link(obj);scene.camera=obj
    obj.matrix_world=Matrix(((m[0],m[4],-m[8],m[12]),(m[1],m[5],-m[9],m[13]),(m[2],m[6],-m[10],m[14]),(0,0,0,1)))
    cam.sensor_fit='VERTICAL' if d['width']>=d['height'] else 'HORIZONTAL';cam.angle=d['fov_short'];cam.clip_end=10000
    return scene

def main():
    out=Path(sys.argv[sys.argv.index('--')+1]).resolve();plan=json.loads((out/'plan.json').read_text(encoding='utf-8'));results=[]
    for k in ('solid','a','b','tile'):
        d=plan[k];scene=build(d,out);scene.render.filepath=str(out/(k+'.png'));bpy.ops.render.render(write_still=True)
        results.append(dict(id=k,triangles=sum(len(m['faces']) for m in d['meshes']),uv_loops=sum(len(m['uv']) for m in d['meshes']),device=scene.cycles.device,samples=scene.cycles.samples));print('NEXA_RENDER_COMPLETE',k,flush=True)
    (out/'blender-report.json').write_text(json.dumps({'version':bpy.app.version_string,'frames':results},indent=2),encoding='utf-8')
if __name__=='__main__':main()
