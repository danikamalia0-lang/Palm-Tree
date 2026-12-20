"""Native combined snapshot worker; Blender CPU or NVIDIA GPU (or AUTO), up to 4K + optional render channels."""
import sys
# Fail before importing the NEXA package if the embedded interpreter did not
# apply the launch policy. This does not modify the separate Python -I -B host.
if not (sys.dont_write_bytecode and sys.flags.no_user_site and sys.flags.safe_path):
    raise RuntimeError('NEXA Blender Python startup policy was not applied')
import os, json, hashlib, re, colorsys, math
from pathlib import Path
import bpy
from mathutils import Matrix, Vector
sys.path.insert(0, str(Path(__file__).resolve().parent))
from blender_texture_015_r14_fix2 import build
from persistent_015_r36_protocol import serve
from production_plan_015_r65 import config, effective_roughness, map_refs
from atmosphere_r66f import normalize, refs, verify_bytes
from gpu_r68 import configure

CHANNEL_NAMES = ('depth', 'material-id', 'object-id', 'alpha')


def quality(scene, samples, adaptive_preview=False):
    c = scene.cycles
    c.samples = samples
    # Older frozen jobs retain the settings used by their original plan.
    if samples in (8, 32) and not (samples == 8 and adaptive_preview):
        return
    c.use_adaptive_sampling = True
    if samples == 8:
        c.adaptive_min_samples = 4
        c.adaptive_threshold = .06
    else:
        c.adaptive_min_samples = 12 if samples == 24 else 24
        c.adaptive_threshold = .045 if samples == 24 else .02
    c.sample_clamp_indirect = 5.0
    c.use_denoising = False
    try:
        c.denoiser = 'OPENIMAGEDENOISE'
        c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
        c.denoising_prefilter = 'ACCURATE'
        c.use_denoising = True
    except (AttributeError, TypeError, ValueError):
        c.use_denoising = False
    print('NEXA_QUALITY', samples, 'OIDN' if c.use_denoising else 'SAMPLING_ONLY', flush=True)


def _flat_emission_mat(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    em.inputs['Strength'].default_value = 1.0
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    return mat


def _depth_mat(depth_range):
    mat = bpy.data.materials.new('NEXA_PASS_DEPTH')
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    cam = nt.nodes.new('ShaderNodeCameraData')
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.clamp = True
    mr.inputs['From Min'].default_value = 0.5
    mr.inputs['From Max'].default_value = max(1.0, float(depth_range))
    mr.inputs['To Min'].default_value = 1.0
    mr.inputs['To Max'].default_value = 0.0
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Strength'].default_value = 1.0
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(cam.outputs['View Z Depth'], mr.inputs['Value'])
    nt.links.new(mr.outputs['Result'], em.inputs['Color'])
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    return mat


def _render_channels(scene, folder, depth_range):
    """Render Depth, Material-ID, Object-ID, and Alpha passes cleanly when requested."""
    meshes = [o for o in scene.objects if o.type == 'MESH' and o.data is not None]
    prev_vt = scene.view_settings.view_transform
    prev_exp = scene.view_settings.exposure
    prev_gam = scene.view_settings.gamma
    prev_samples = scene.cycles.samples
    prev_adapt = scene.cycles.use_adaptive_sampling
    prev_denoise = scene.cycles.use_denoising
    prev_bg = scene.world.node_tree.nodes.get('Background')
    prev_bg_strength = float(prev_bg.inputs['Strength'].default_value) if prev_bg else 1.0
    prev_bg_color = tuple(prev_bg.inputs['Color'].default_value) if prev_bg else (0.0, 0.0, 0.0, 1.0)
    prev_bg_links = []
    if prev_bg:
        for l in list(prev_bg.inputs['Color'].links):
            prev_bg_links.append((l.from_socket, l.to_socket))
            scene.world.node_tree.links.remove(l)
        prev_bg.inputs['Color'].default_value = (0.0, 0.0, 0.0, 1.0)
        prev_bg.inputs['Strength'].default_value = 0.0

    scene.view_settings.view_transform = 'Raw'
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    scene.cycles.samples = 1
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False

    created_mats = []
    saved_override = scene.view_layers[0].material_override
    saved_obj_mats = []
    for o in meshes:
        saved_obj_mats.append((o, [m for m in o.data.materials]))

    try:
        # 1. Linear Z-Depth
        dm = _depth_mat(depth_range)
        created_mats.append(dm)
        scene.view_layers[0].material_override = dm
        scene.render.filepath = str(folder / 'depth.png')
        bpy.ops.render.render(write_still=True)

        # 2. Alpha Mask (opaque geometry = white, background = black)
        am = _flat_emission_mat('NEXA_PASS_ALPHA', (1.0, 1.0, 1.0))
        created_mats.append(am)
        scene.view_layers[0].material_override = am
        scene.render.filepath = str(folder / 'alpha.png')
        bpy.ops.render.render(write_still=True)

        # 3. Material-ID (distinct flat color per source material)
        scene.view_layers[0].material_override = None
        mat_id_map = {}
        for o, orig_mats in saved_obj_mats:
            new_mats = []
            for m in orig_mats:
                key = m.name if m else '__none__'
                if key not in mat_id_map:
                    idx = len(mat_id_map)
                    rgb = colorsys.hsv_to_rgb((idx * 0.61803398875 + 0.08) % 1.0, 0.78, 0.92)
                    fm = _flat_emission_mat(f'NEXA_MATID_{idx}', rgb)
                    created_mats.append(fm)
                    mat_id_map[key] = fm
                new_mats.append(mat_id_map[key])
            o.data.materials.clear()
            for fm in new_mats:
                o.data.materials.append(fm)
        scene.render.filepath = str(folder / 'material-id.png')
        bpy.ops.render.render(write_still=True)

        # 4. Object-ID (distinct flat color per mesh object)
        for idx, (o, orig_mats) in enumerate(saved_obj_mats):
            rgb = colorsys.hsv_to_rgb((idx * 0.61803398875) % 1.0, 0.80, 0.90)
            om = _flat_emission_mat(f'NEXA_OBJID_{idx}', rgb)
            created_mats.append(om)
            o.data.materials.clear()
            count = max(1, len(orig_mats))
            for _ in range(count):
                o.data.materials.append(om)
        scene.render.filepath = str(folder / 'object-id.png')
        bpy.ops.render.render(write_still=True)
    finally:
        scene.view_layers[0].material_override = saved_override
        for o, orig_mats in saved_obj_mats:
            o.data.materials.clear()
            for m in orig_mats:
                o.data.materials.append(m)
        if prev_bg:
            prev_bg.inputs['Color'].default_value = prev_bg_color
            prev_bg.inputs['Strength'].default_value = prev_bg_strength
            for frm, to in prev_bg_links:
                scene.world.node_tree.links.new(frm, to)
        scene.view_settings.view_transform = prev_vt
        scene.view_settings.exposure = prev_exp
        scene.view_settings.gamma = prev_gam
        scene.cycles.samples = prev_samples
        scene.cycles.use_adaptive_sampling = prev_adapt
        scene.cycles.use_denoising = prev_denoise
        for m in created_mats:
            bpy.data.materials.remove(m)
        scene.render.filepath = str(folder / 'combined.png')


def _load_image_node(nt, folder, fname, non_color=True):
    img = bpy.data.images.load(str(folder / fname), check_existing=True)
    img.colorspace_settings.name = 'Non-Color' if non_color else 'sRGB'
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    return tex


def _apply_material_maps(mat, m, folder):
    """Wire optional Albedo / Base Color / Image Fade / AO / Roughness / Metalness / Height/Normal maps."""
    nt = mat.node_tree
    bs = nt.nodes.get('Principled BSDF')
    out_node = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if bs is None:
        return
    maps = m.get('maps') or {}
    base_inp = bs.inputs['Base Color']

    # 1. Albedo map & solid base_color override with Image Fade
    albedo_sock = None
    if 'albedo' in maps:
        tex = _load_image_node(nt, folder, maps['albedo'], non_color=False)
        albedo_sock = tex.outputs['Color']
    elif base_inp.is_linked:
        albedo_sock = base_inp.links[0].from_socket

    base_col = m.get('base_color')
    fade = float(m.get('image_fade', 1.0))
    if albedo_sock is not None and base_col is not None and fade < 0.999:
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.blend_type = 'MIX'
        mix.inputs['Factor'].default_value = fade
        mix.inputs['A'].default_value = (*base_col, 1.0)
        nt.links.new(albedo_sock, mix.inputs['B'])
        nt.links.new(mix.outputs['Result'], base_inp)
        albedo_sock = mix.outputs['Result']
    elif albedo_sock is not None and 'albedo' in maps:
        nt.links.new(albedo_sock, base_inp)
    elif base_col is not None and not base_inp.is_linked:
        base_inp.default_value = (*base_col, 1.0)
    elif base_col is not None and base_inp.is_linked and fade <= 0.001:
        for l in list(base_inp.links):
            nt.links.remove(l)
        base_inp.default_value = (*base_col, 1.0)

    # 2. AO map multiplied over Base Color
    if 'ao' in maps:
        ao_tex = _load_image_node(nt, folder, maps['ao'], non_color=True)
        ao_mix = nt.nodes.new('ShaderNodeMix')
        ao_mix.data_type = 'RGBA'
        ao_mix.blend_type = 'MULTIPLY'
        ao_mix.inputs['Factor'].default_value = float(m.get('ao_strength', 1.0))
        if base_inp.is_linked:
            prev_sock = base_inp.links[0].from_socket
            nt.links.new(prev_sock, ao_mix.inputs['A'])
        else:
            ao_mix.inputs['A'].default_value = tuple(base_inp.default_value)
        nt.links.new(ao_tex.outputs['Color'], ao_mix.inputs['B'])
        nt.links.new(ao_mix.outputs['Result'], base_inp)

    # 3. Roughness & Metalness maps (lock/replace numeric slider when present)
    if 'roughness' in maps:
        r_tex = _load_image_node(nt, folder, maps['roughness'], non_color=True)
        nt.links.new(r_tex.outputs['Color'], bs.inputs['Roughness'])
    if 'metalness' in maps:
        m_tex = _load_image_node(nt, folder, maps['metalness'], non_color=True)
        nt.links.new(m_tex.outputs['Color'], bs.inputs['Metallic'])

    # 4. Height / Normal / Displacement map
    h_mode = m.get('height_mode', 'Normal')
    h_str = float(m.get('height_strength', 1.0))
    if h_mode == 'Normal' and 'normal' in maps:
        n_tex = _load_image_node(nt, folder, maps['normal'], non_color=True)
        n_sock = n_tex.outputs['Color']
        if m.get('flip_y'):
            sep = nt.nodes.new('ShaderNodeSeparateColor')
            inv = nt.nodes.new('ShaderNodeMath')
            inv.operation = 'SUBTRACT'
            inv.inputs[0].default_value = 1.0
            comb = nt.nodes.new('ShaderNodeCombineColor')
            nt.links.new(n_sock, sep.inputs['Color'])
            nt.links.new(sep.outputs['Red'], comb.inputs['Red'])
            nt.links.new(sep.outputs['Green'], inv.inputs[1])
            nt.links.new(inv.outputs['Value'], comb.inputs['Green'])
            nt.links.new(sep.outputs['Blue'], comb.inputs['Blue'])
            n_sock = comb.outputs['Color']
        nmap = nt.nodes.new('ShaderNodeNormalMap')
        nmap.inputs['Strength'].default_value = h_str * 1.5
        nt.links.new(n_sock, nmap.inputs['Color'])
        nt.links.new(nmap.outputs['Normal'], bs.inputs['Normal'])
    elif h_mode == 'Bump' and 'height' in maps:
        h_tex = _load_image_node(nt, folder, maps['height'], non_color=True)
        bump = nt.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = h_str
        nt.links.new(h_tex.outputs['Color'], bump.inputs['Height'])
        nt.links.new(bump.outputs['Normal'], bs.inputs['Normal'])
    elif h_mode == 'Displacement' and 'height' in maps and out_node is not None:
        h_tex = _load_image_node(nt, folder, maps['height'], non_color=True)
        disp = nt.nodes.new('ShaderNodeDisplacement')
        disp.inputs['Scale'].default_value = h_str * 0.05
        nt.links.new(h_tex.outputs['Color'], disp.inputs['Height'])
        nt.links.new(disp.outputs['Displacement'], out_node.inputs['Displacement'])


def render(folder):
    p = json.loads((folder / 'plan.json').read_text(encoding='utf-8'))
    s = config(p, p['settings'])
    if not all(type(p[k]) is int and 1 <= p[k] <= 4096 for k in ('width', 'height')):
        raise ValueError('Invalid dimensions')
    for m in p['materials'].values():
        n = m['texture']
        if n is not None and (not re.fullmatch('[0-9a-f]{64}\\.png', n) or hashlib.sha256((folder / n).read_bytes()).hexdigest() + '.png' != n):
            raise ValueError('Texture hash mismatch')
    for n in map_refs(p):
        if hashlib.sha256((folder / n).read_bytes()).hexdigest() + '.png' != n:
            raise ValueError('Custom material map hash mismatch')
    samples = p.get('samples', 8)
    if type(samples) is not int or samples not in (8, 24, 32, 64):
        raise ValueError('Invalid samples')
    scene = build(p, folder)
    quality(scene, samples, adaptive_preview=bool(p.get('adaptive_preview', False)))
    compute = configure(bpy, scene, p.get("compute_mode", "AUTO"))
    atm = normalize(p['atmosphere'], s['lights']) if 'atmosphere' in p else None
    for name in refs(p):
        verify_bytes(name, (folder / name).read_bytes())
    actual_ies = {}
    actual_hdr = None
    actual_rotation = 0.0
    material_actual = {}
    light_actual = []
    textures = {}
    sockets = {
        'roughness': 'Roughness', 'metallic': 'Metallic',
        'transmission': 'Transmission Weight', 'ior': 'IOR',
        'emission_color': 'Emission Color', 'emission_strength': 'Emission Strength',
    }
    for k, m in s['materials'].items():
        mat_obj = bpy.data.materials[k]
        bs = mat_obj.node_tree.nodes.get('Principled BSDF')
        a = {}
        for field, socket in sockets.items():
            val = effective_roughness(m) if field == 'roughness' else m[field]
            bs.inputs[socket].default_value = (*val, 1) if field == 'emission_color' else val
            actual = bs.inputs[socket].default_value
            a[field] = list(actual)[:3] if field == 'emission_color' else float(actual)
        _apply_material_maps(mat_obj, m, folder)
        material_actual[k] = a
    for l in s['lights']:
        data = bpy.data.lights.new(l['id'], l['type'])
        obj = bpy.data.objects.new(l['id'], data)
        scene.collection.objects.link(obj)
        obj.location = l['location']
        data.color = l['color']
        data.energy = l['energy']
        if 'radius' in l:
            data.shadow_soft_size = l['radius']
        if 'right' in l:
            z = -Vector(l['direction']).normalized()
            x = Vector(l['right']).normalized()
            y = z.cross(x).normalized()
            x = y.cross(z).normalized()
            obj.rotation_euler = Matrix((x, y, z)).transposed().to_euler()
        elif 'direction' in l:
            obj.rotation_euler = Vector(l['direction']).to_track_quat('-Z', 'Y').to_euler()
        if l['type'] == 'SPOT':
            data.spot_size = l['angle']
            data.spot_blend = l['blend']
        if l['type'] == 'AREA':
            data.shape = 'RECTANGLE'
            data.size = l['size']
            data.size_y = l['size_y']
        a = dict(id=obj.name, type=data.type, location=list(obj.location), color=list(data.color), energy=float(data.energy))
        if 'radius' in l:
            a['radius'] = float(data.shadow_soft_size)
        if 'direction' in l:
            a['direction'] = list(obj.rotation_euler.to_quaternion() @ Vector((0, 0, -1)))
        if 'right' in l:
            a['right'] = list(obj.rotation_euler.to_quaternion() @ Vector((1, 0, 0)))
        if l['type'] == 'SPOT':
            a.update(angle=float(data.spot_size), blend=float(data.spot_blend))
        if l['type'] == 'AREA':
            if data.shape != 'RECTANGLE':
                raise ValueError('Wrong area shape')
            a.update(size=float(data.size), size_y=float(data.size_y))
        light_actual.append(a)
        if atm and l['id'] in atm['ies']:
            name = atm['ies'][l['id']]
            data.use_nodes = True
            nt = data.node_tree
            nt.nodes.clear()
            ies = nt.nodes.new('ShaderNodeTexIES')
            ies.mode = 'EXTERNAL'
            ies.filepath = str(folder / name)
            ies.inputs['Strength'].default_value = 1.0
            em = nt.nodes.new('ShaderNodeEmission')
            em.inputs['Color'].default_value = (*l['color'], 1)
            out = nt.nodes.new('ShaderNodeOutputLight')
            nt.links.new(ies.outputs['Fac'], em.inputs['Strength'])
            nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
            if len(nt.links) != 2 or Path(ies.filepath).name != name:
                raise ValueError('IES node connection')
            actual_ies[l['id']] = Path(ies.filepath).name
    bg = scene.world.node_tree.nodes.get('Background')
    bg.inputs['Strength'].default_value = s['world_strength']
    scene.view_settings.exposure = s['visual']['exposure']
    scene.view_settings.gamma = s['visual']['gamma']
    if atm and atm['hdr']:
        nt = scene.world.node_tree
        tex = nt.nodes.new('ShaderNodeTexEnvironment')
        tex.image = bpy.data.images.load(str(folder / atm['hdr']), check_existing=False)
        tex.projection = 'EQUIRECTANGULAR'
        coord = nt.nodes.new('ShaderNodeTexCoord')
        mapping = nt.nodes.new('ShaderNodeMapping')
        mapping.vector_type = 'POINT'
        mapping.inputs['Rotation'].default_value[2] = math.radians(atm['rotation'])
        nt.links.new(coord.outputs['Generated'], mapping.inputs['Vector'])
        nt.links.new(mapping.outputs['Vector'], tex.inputs['Vector'])
        nt.links.new(tex.outputs['Color'], bg.inputs['Color'])
        if not all(any(l.from_node == a and l.to_node == b for l in nt.links) for a, b in ((coord, mapping), (mapping, tex), (tex, bg))):
            raise ValueError('HDR node connection')
        actual_hdr = Path(tex.image.filepath).name
        actual_rotation = math.degrees(mapping.inputs['Rotation'].default_value[2])
    for k, m in p['materials'].items():
        if m['texture'] is None:
            continue
        nt = bpy.data.materials[k].node_tree
        img = next(n for n in nt.nodes if n.type == 'TEX_IMAGE')
        uv = next(n for n in nt.nodes if n.type == 'UVMAP')
        bsdf = nt.nodes.get('Principled BSDF')
        if not any(l.from_node == uv and l.to_node == img for l in nt.links) or not any(l.from_node == img and l.to_node == bsdf for l in nt.links):
            raise ValueError('Texture connection missing')
        if hashlib.sha256(Path(img.image.filepath).read_bytes()).hexdigest() + '.png' != m['texture']:
            raise ValueError('Wrong texture')
        textures[k] = Path(img.image.filepath).name

    # Render primary beauty pass first (full quality, OIDN denoised)
    scene.render.filepath = str(folder / 'combined.png')
    bpy.ops.render.render(write_still=True)

    r = dict(
        version=bpy.app.version_string,
        device=scene.cycles.device,
        samples=scene.cycles.samples,
        threads=scene.render.threads,
        width=scene.render.resolution_x,
        height=scene.render.resolution_y,
        triangles=sum(len(o.data.polygons) for o in scene.objects if o.type == 'MESH'),
        uv_loops=sum(len(o.data.uv_layers.active.data) for o in scene.objects if o.type == 'MESH' and o.data.uv_layers.active),
        textures=textures,
        settings=dict(
            materials=material_actual,
            lights=light_actual,
            visual=dict(exposure=float(scene.view_settings.exposure), gamma=float(scene.view_settings.gamma)),
            world_strength=float(bg.inputs['Strength'].default_value),
        ),
    )
    r['compute'] = compute
    if atm is not None:
        r['settings']['atmosphere'] = dict(hdr=actual_hdr, rotation=actual_rotation, ies=actual_ies)

    # Conditionally export technical render channels ONLY when checked
    if p.get('export_channels') is True:
        _render_channels(scene, folder, p.get('depth_range', 20.0))
        r['channels'] = list(CHANNEL_NAMES)

    (folder / 'blender-report.json').write_text(json.dumps(r), encoding='utf-8')
    print('NEXA_R65_COMPLETE ' + folder.name, flush=True)


if __name__ == '__main__':
    root = Path(sys.argv[sys.argv.index('--') + 1]).resolve()
    serve(root, (root / 'worker-token.txt').read_text(encoding='utf-8'), render, os.getpid())
