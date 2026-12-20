"""Local bounded session; no network, installer or SketchUp mutation."""
import os, sys, json, time, traceback, math
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from snapshot_render_015_r64d import plan, packet_assets, sha, read_small
from production_plan_015_r65 import compile_plan, material, light, number, encode, map_refs
from atmosphere_r66f import normalize, read_assets
import hashlib
from production_worker_015_r65 import ProductionWorker
from gpu_r68 import mode
from output_r90 import packet_for_size, validate_size
from blender_discovery_015_r64d_fix1 import prepare, EXPECTED_BLENDER
from worker_015_r35_fix1 import publish
from geometry_014_r6a_base import sha as file_sha

# Session-level thumbnail cache keyed by texture sha256 to avoid re-decoding unchanged PNGs.
from collections import OrderedDict
_THUMB_CACHE = OrderedDict()
_MAX_THUMBS = 256


def material_key(m):
    return hashlib.sha256(encode(m)).hexdigest()


def inventory(base, packet=None, asset_bytes=None, mapping=None):
    """Compact names and hashed staged texture previews; never expose local paths."""
    from base64 import b64encode
    from io import BytesIO
    from PIL import Image
    aliases = {}
    if packet is not None:
        names = packet['snapshot'].get('path_material_name', {})
        for path, key in (mapping if mapping is not None else face_material_map(packet, base)).items():
            name = names.get(path) or 'Default'
            label = ' '.join(str(name).split()).encode('utf-8')[:96].decode('utf-8', 'ignore')
            found = aliases.setdefault(key, [])
            if label not in found and len(found) < 3:
                found.append(label)
    rows = []
    for label, m in base['materials'].items():
        key = material_key(m)
        row = dict(id=key, label=' / '.join(aliases.get(key, [])) or label,
                   rgb=m['rgb'], roughness=m['roughness'], metallic=m['metallic'])
        tex = m.get('texture')
        if asset_bytes is not None and tex in asset_bytes:
            if tex not in _THUMB_CACHE:
                with Image.open(BytesIO(asset_bytes[tex])) as im:
                    if im.mode in ('I', 'I;16', 'I;16B'):
                        preview = im.convert('I').point(lambda x: x * (1 / 257)).convert('RGB')
                    else:
                        preview = im.convert('RGB')
                    # Do not propagate PNG palette transparency to a new indexed swatch.
                    preview.info.clear()
                    preview.thumbnail((16, 16), Image.Resampling.LANCZOS)
                    buf = BytesIO()
                    preview.quantize(colors=8).save(buf, format='PNG', bits=4, optimize=True)
                    _THUMB_CACHE[tex] = b64encode(buf.getvalue()).decode('ascii')
            _THUMB_CACHE.move_to_end(tex)
            if len(_THUMB_CACHE) > _MAX_THUMBS:
                _THUMB_CACHE.popitem(last=False)
            row['thumbnail_png'] = _THUMB_CACHE[tex]
        rows.append(row)
    return rows


def face_material_map(packet, base):
    # Map exported persistent instance paths to the exact render-group identity.
    from material_015_r11 import split, srgb
    d = split(packet['snapshot'])
    refs = packet['snapshot']['path_texture']
    keys = {material_key(m) for m in base['materials'].values()}
    result = {}
    for k, m in d['material'].items():
        key = material_key(dict(rgb=[srgb(v) for v in m['rgb']], roughness=m['roughness'], metallic=m['metallic'], texture=refs[k] or None))
        if key not in keys:
            raise ValueError('Face material map mismatch')
        result[k] = key
    return result


def resolve_settings(base, d):
    overrides = d.get('overrides', {})
    if type(overrides) is not dict or len(overrides) > 256:
        raise ValueError('Override count')
    import re
    for k, v in overrides.items():
        if not isinstance(k, str) or not re.fullmatch('[0-9a-f]{64}', k):
            raise ValueError('Material identity')
        material(v)
    keys = {material_key(m): k for k, m in base['materials'].items()}
    mats = {keys[k]: v for k, v in overrides.items() if k in keys}
    return dict(materials=mats, lights=d.get('lights', []), visual=d['visual'], world_strength=d.get('world_strength', 1.0)), sorted(set(overrides) - set(keys))


def compile_request(d, root):
    p, assets, _ = _compile_with_unmatched(d, root)
    return p, assets


def preview_profile_for_backend(backend, compute_mode='AUTO'):
    """Use fast denoised 8 spp on lightweight CPU systems; crisp 24 spp on RTX/GPU."""
    is_cpu = (backend == 'CPU') or (backend is None and compute_mode == 'CPU')
    if is_cpu:
        return {'samples': 8, 'adaptive_preview': True, 'max_edge': 480}
    return {'samples': 24, 'adaptive_preview': True, 'max_edge': 640}


def cap_preview_size(width, height, max_edge):
    """Scale preview proportionally down to max_edge without enlarging or distorting aspect."""
    longest = max(width, height)
    if longest <= max_edge:
        return width, height
    scale = max_edge / float(longest)
    return max(1, int(round(width * scale))), max(1, int(round(height * scale)))


def _compile_with_unmatched(d, root, preview_backend=None, compute_mode='AUTO'):
    allowed = {'token', 'seq', 'revision', 'packet', 'visual', 'overrides', 'lights',
               'world_strength', 'atmosphere', 'render_size', 'export_channels', 'depth_range'}
    if not {'token', 'seq', 'revision', 'packet', 'visual'} <= set(d) or set(d) - allowed:
        raise ValueError('Request fields')
    if type(d['revision']) is not int or d['revision'] < 1:
        raise ValueError('Revision')
    size = d.get('render_size')
    packet = packet_for_size(d['packet'], size)
    assets = packet_assets(packet, root)
    base = plan(packet, assets)
    if size is not None:
        base['width'], base['height'] = validate_size(size)
    settings, unmatched = resolve_settings(base, d)
    p = compile_plan(base, settings)
    # Apply adaptive quality & resolution for live preview only (final batch stays untouched).
    prof = preview_profile_for_backend(preview_backend, compute_mode)
    p['samples'] = prof['samples']
    p['adaptive_preview'] = prof['adaptive_preview']
    if prof['max_edge'] and max(p['width'], p['height']) > prof['max_edge']:
        p['width'], p['height'] = cap_preview_size(p['width'], p['height'], prof['max_edge'])
    # Always validate channel parameters, but skip expensive extra passes during Live Sync preview.
    if 'export_channels' in d and type(d['export_channels']) is not bool:
        raise ValueError('Invalid export_channels')
    if 'depth_range' in d:
        dr = d['depth_range']
        if type(dr) not in (int, float) or not math.isfinite(dr) or not 1.0 <= dr <= 200.0:
            raise ValueError('Invalid depth_range')
    p['export_channels'] = False
    if 'atmosphere' in d:
        p['atmosphere'] = normalize(d['atmosphere'], p['settings']['lights'])
        assets.update(read_assets(p, root))
    # Stage any optional user-uploaded PBR material map PNGs (content-addressed + SHA-256 checked).
    for fname in map_refs(p):
        if fname not in assets:
            raw_map = read_small(root, root / fname, 16 * 1024 * 1024)
            if sha(raw_map) + '.png' != fname:
                raise ValueError(f'Material map hash mismatch: {fname}')
            assets[fname] = raw_map
    return p, assets, unmatched


def run(root, token, compute_mode="AUTO"):
    _THUMB_CACHE.clear()
    compute_mode = mode(compute_mode)
    root = Path(root).resolve()
    worker = None
    exe = None
    epoch = 0
    seq = 0
    batch_serial = 0
    last = time.monotonic()
    code = 1
    try:
        if not root.is_dir() or not len(token) == 32 or any(c not in '0123456789abcdef' for c in token):
            raise ValueError('Session identity')
        publish(root / 'service-ready.json', dict(token=token, pid=os.getpid()))

        def render(p, a):
            nonlocal worker, exe, epoch, last
            if worker is None or worker.seq >= 24:
                if worker:
                    worker.stop()
                    worker = None
                epoch += 1
                out = root / f'epoch-{epoch}'
                out.mkdir()
                report = {}
                exe, env = prepare(root, out, dict(os.environ), report)
                if file_sha(exe) != EXPECTED_BLENDER:
                    raise ValueError('Runtime changed')
                worker = ProductionWorker(out, exe, env, Path(__file__).with_name('blender_worker_015_r65.py'))
            try:
                p = dict(p, compute_mode=compute_mode)
                png = worker.render_plan(p, a, worker.seq + 1)
                last = time.monotonic()
                return png.read_bytes()
            except Exception:
                worker.abort()
                worker = None
                raise

        last_backend = 'CPU' if compute_mode == 'CPU' else None
        last_frame = None
        while not (root / 'stop.flag').exists():
            bp = root / f'batch-{batch_serial + 1}.json'
            if bp.exists():
                from batch_session_r66b import step
                batch_serial += 1
                cmd = json.loads(read_small(root, bp, 128 * 1024 * 1024))
                result = step(root, token, batch_serial, cmd, render)
                publish(root / f'batch-result-{batch_serial}.json', result)
                continue
            n = seq + 1
            path = root / f'job-{n}.json'
            if not path.exists():
                # Retire worker before its fixed protocol timeout; restart lazily.
                if worker and time.monotonic() - last > 60:
                    worker.stop()
                    worker = None
                if time.time() - (root / 'heartbeat').stat().st_mtime > 30:
                    raise TimeoutError('Host heartbeat lost')
                time.sleep(.05)
                continue
            d = json.loads(read_small(root, path, 128 * 1024 * 1024))
            if d['token'] != token or d['seq'] != n:
                raise ValueError('Job identity')
            p, a, unmatched = _compile_with_unmatched(d, root, preview_backend=last_backend, compute_mode=compute_mode)
            mapping = face_material_map(d['packet'], p)
            catalog = inventory(p, d['packet'], a, mapping)
            # Frame skip: if a newer preview job is already waiting, bypass redundant Blender render.
            newer_waiting = (root / f'job-{n + 1}.json').exists()
            if newer_waiting and last_frame is not None:
                raw = last_frame['raw']
                fw, fh = last_frame['width'], last_frame['height']
                f_compute = last_frame['compute']
                elapsed = 0.0
                skipped = True
            else:
                raw = render(p, a)
                fw, fh = p['width'], p['height']
                f_compute = worker.compute
                last_backend = (f_compute or {}).get('backend', last_backend)
                elapsed = worker.events[-1]['seconds']
                skipped = False
                last_frame = {'raw': raw, 'width': fw, 'height': fh, 'compute': f_compute}
            dest = root / f'frame-{n}.png'
            with dest.open('xb') as f:
                f.write(raw)
            publish(root / f'result-{n}.json', dict(
                token=token, seq=n, revision=d['revision'], sha256=sha(raw),
                width=fw, height=fh, seconds=elapsed, skipped=skipped,
                compute=f_compute, materials=catalog, unmatched=unmatched, face_materials=mapping))
            seq = n
            last = time.monotonic()
        if worker:
            worker.stop()
            worker = None
        if exe and file_sha(exe) != EXPECTED_BLENDER:
            raise ValueError('Runtime changed after render')
        code = 0
    except BaseException as e:
        publish(root / 'service-error.json', dict(token=token, error=str(e), traceback=traceback.format_exc()))
    finally:
        if worker:
            worker.abort()
        publish(root / 'service-stopped.json', dict(token=token, pid=os.getpid(), code=code, jobs=seq))
    return code


if __name__ == '__main__':
    sys.exit(run(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "AUTO"))
