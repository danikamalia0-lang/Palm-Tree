"""R65 combined plan contract for the R64 snapshot adapter. No SketchUp mutation.
Overrides are scoped to one frozen plan; generated material IDs are not persistent model IDs.
Build 028 extends material overrides with optional PBR map fields (backward-compatible)."""
import json, math, hashlib, os, re
from pathlib import Path
from copy import deepcopy
from profile_values_015_r60 import visual

def sha(data):
    return hashlib.sha256(data).hexdigest()

KINDS = ('Generic', 'Wood', 'Metal', 'Glass', 'Fabric', 'Marble', 'Concrete')
HEIGHT_MODES = ('Bump', 'Normal', 'Displacement')
MAP_SLOTS = ('albedo', 'normal', 'height', 'roughness', 'metalness', 'ao')
SHA_PNG_RE = re.compile(r'^[0-9a-f]{64}\.png$')
BASE_MATERIAL_KEYS = ('type', 'roughness', 'metallic', 'transmission', 'ior', 'emission_color', 'emission_strength')
OPTIONAL_MATERIAL_KEYS = ('sandblast', 'base_color', 'image_fade', 'height_mode', 'height_strength', 'flip_y', 'ao_strength', 'maps')


def number(v, lo, hi):
    if type(v) not in (int, float) or not math.isfinite(v) or not lo <= v <= hi:
        raise ValueError('Invalid numeric setting')
    return float(v)


def vector(v, n, lo, hi):
    if not isinstance(v, list) or len(v) != n:
        raise ValueError('Invalid vector')
    return [number(x, lo, hi) for x in v]


def color(v):
    return vector(v, 3, 0, 1)


def exact(d, keys):
    if type(d) is not dict or set(d) != set(keys):
        raise ValueError('Unknown or missing setting')


def validate_maps(maps):
    if type(maps) is not dict or not set(maps) <= set(MAP_SLOTS):
        raise ValueError('Invalid material maps dictionary')
    out = {}
    for slot, fname in maps.items():
        if not isinstance(fname, str) or not SHA_PNG_RE.match(fname):
            raise ValueError(f'Invalid map filename for {slot}')
        out[slot] = fname
    return out


def material(v):
    if type(v) is not dict:
        raise ValueError('Invalid material')
    allowed = set(BASE_MATERIAL_KEYS) | set(OPTIONAL_MATERIAL_KEYS)
    if not set(BASE_MATERIAL_KEYS) <= set(v) or set(v) - allowed:
        raise ValueError('Unknown or missing setting')
    if v['type'] not in KINDS:
        raise ValueError('Unknown material type')
    out = dict(
        type=v['type'],
        roughness=number(v['roughness'], 0, 1),
        metallic=number(v['metallic'], 0, 1),
        transmission=number(v['transmission'], 0, 1),
        ior=number(v['ior'], 1, 3),
        emission_color=color(v['emission_color']),
        emission_strength=number(v['emission_strength'], 0, 100),
    )
    if 'sandblast' in v:
        out['sandblast'] = number(v['sandblast'], 0, 1)
    if 'base_color' in v:
        out['base_color'] = color(v['base_color'])
    if 'image_fade' in v:
        out['image_fade'] = number(v['image_fade'], 0, 1)
    if 'height_mode' in v:
        if v['height_mode'] not in HEIGHT_MODES:
            raise ValueError('Invalid height_mode')
        out['height_mode'] = v['height_mode']
    if 'height_strength' in v:
        out['height_strength'] = number(v['height_strength'], 0, 1)
    if 'flip_y' in v:
        if type(v['flip_y']) is not bool:
            raise ValueError('Invalid flip_y')
        out['flip_y'] = v['flip_y']
    if 'ao_strength' in v:
        out['ao_strength'] = number(v['ao_strength'], 0, 1)
    if 'maps' in v:
        out['maps'] = validate_maps(v['maps'])
    if out['type'] != 'Glass' and (out['transmission'] != 0 or out.get('sandblast', 0)):
        raise ValueError('Transmission or sandblast requires Glass')
    return out


def map_refs(plan_dict):
    """Return sorted list of custom PBR map PNG filenames referenced by material overrides."""
    found = set()
    mats = (plan_dict.get('settings') or {}).get('materials') or {}
    for m in mats.values():
        if isinstance(m, dict) and isinstance(m.get('maps'), dict):
            for fname in m['maps'].values():
                if isinstance(fname, str) and SHA_PNG_RE.match(fname):
                    found.add(fname)
    return sorted(found)


def effective_roughness(m):
    # Frost the transmissive surface using the same Principled roughness input.
    return 1 - (1 - m['roughness']) * (1 - m.get('sandblast', 0))


def light(v):
    if type(v) is not dict:
        raise ValueError('Invalid light')
    kind = v.get('type')
    common = ('id', 'type', 'location', 'color', 'energy')
    extra = {'POINT': ('radius',), 'SPOT': ('radius', 'direction', 'angle', 'blend'), 'AREA': ('direction', 'size', 'size_y')}.get(kind)
    if extra is None:
        raise ValueError('Unsupported light type')
    oriented = kind == 'AREA' and 'right' in v and isinstance(v['id'], str) and re.fullmatch(r'g-[0-9a-f]{32}', v['id'])
    exact(v, common + extra + (('right',) if oriented else ()))
    if not isinstance(v['id'], str) or not re.fullmatch('[A-Za-z0-9_-]{1,40}', v['id']):
        raise ValueError('Invalid light ID')
    d = dict(id=v['id'], type=kind, location=vector(v['location'], 3, -10000, 10000), color=color(v['color']), energy=number(v['energy'], 0, 100000))
    if 'radius' in extra:
        d['radius'] = number(v['radius'], 0, 100)
    if 'direction' in extra:
        dr = vector(v['direction'], 3, -1, 1)
        norm = math.hypot(*dr)
        if norm < 1e-8:
            raise ValueError('Zero light direction')
        d['direction'] = [x / norm for x in dr]
    if kind == 'SPOT':
        d.update(angle=number(v['angle'], .01, math.pi), blend=number(v['blend'], 0, 1))
    if kind == 'AREA':
        d.update(size=number(v['size'], .001, 100), size_y=number(v['size_y'], .001, 100))
    if oriented:
        right = vector(v['right'], 3, -1, 1)
        norm = math.hypot(*right)
        if norm < 1e-8:
            raise ValueError('Zero area right axis')
        right = [val / norm for val in right]
        if abs(sum(a * b for a, b in zip(right, d['direction']))) > 1e-6:
            raise ValueError('Invalid area orientation basis')
        d['right'] = right
    return d


def config(base, settings):
    exact(settings, ('materials', 'lights', 'visual', 'world_strength'))
    mats = settings['materials']
    lights = settings['lights']
    if type(mats) is not dict or not set(mats) <= set(base['materials']):
        raise ValueError('Unknown material target')
    if not isinstance(lights, list) or len(lights) > 64:
        raise ValueError('Invalid light count')
    ls = [light(x) for x in lights]
    if len({x['id'] for x in ls}) != len(ls):
        raise ValueError('Duplicate light ID')
    return dict(
        materials={k: material(v) for k, v in mats.items()},
        lights=ls,
        visual=visual(settings['visual']),
        world_strength=number(settings['world_strength'], 0, 10),
    )


def compile_plan(base, settings):
    p = deepcopy(base)
    p['settings'] = config(p, settings)
    return p


def encode(x):
    return json.dumps(x, sort_keys=True, separators=(',', ':'), allow_nan=False).encode('utf-8')


def freeze(views):
    if not isinstance(views, list) or not 1 <= len(views) <= 32:
        raise ValueError('Invalid batch selection')
    jobs = []
    seen = set()
    for name, p in views:
        if not isinstance(name, str) or not re.fullmatch('[A-Za-z0-9_-]{1,40}', name) or name in seen:
            raise ValueError('Invalid or duplicate scene ID')
        seen.add(name)
        raw = encode(p)
        jobs.append((name, raw, sha(raw)))
    return tuple(jobs)


def thaw(job):
    name, raw, digest = job
    if sha(raw) != digest:
        raise ValueError('Frozen plan changed')
    p = json.loads(raw)
    config(p, p['settings'])
    return p


def output(folder, name, png):
    if not isinstance(name, str) or not re.fullmatch('[A-Za-z0-9_-]{1,40}', name):
        raise ValueError('Unsafe output name')
    folder = Path(folder)
    if not folder.is_dir() or folder.is_symlink():
        raise ValueError('Unsafe output directory')
    import tempfile
    fd, tmp = tempfile.mkstemp(prefix='.r65-', suffix='.png', dir=folder)
    dest = folder / (name + '.png')
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(png)
            f.flush()
            os.fsync(f.fileno())
        os.link(tmp, dest)
    finally:
        os.unlink(tmp)
    return dest


def near(a, b):
    if isinstance(b, dict):
        return isinstance(a, dict) and set(a) == set(b) and all(near(a[k], v) for k, v in b.items())
    if isinstance(b, list):
        return isinstance(a, list) and len(a) == len(b) and all(near(x, y) for x, y in zip(a, b))
    if type(b) in (float, int):
        return type(a) in (float, int) and math.isclose(a, b, rel_tol=1e-5, abs_tol=1e-5)
    return a == b
