"""Host-side protocol, validates actual Blender readback, file hashes, and conditional render channels."""
import json
from snapshot_render_015_r64d import (
    SnapshotWorker, expected, digest, folder_name, publish, message, validate_render_ack, read_png,
)
from production_plan_015_r65 import expected_settings, near
from gpu_r68 import validate
from atmosphere_r66f import all_refs, verify_bytes

EXPECTED_CHANNELS = ['depth', 'material-id', 'object-id', 'alpha']


class ProductionWorker(SnapshotWorker):
    def blender_launch(self, exe, env, script):
        argv, _ = super().blender_launch(exe, env, script)
        # Blender normally ignores PYTHON* at embedded interpreter startup.
        # Admit only these three fixed Python startup flags to the child.
        child_env = {
            k: v for k, v in env.items()
            if not k.upper().startswith(('PYTHON', 'BLENDER_SYSTEM_'))
            and k.upper() != 'BLENDER_USER_RESOURCES'
        }
        child_env.update(PYTHONDONTWRITEBYTECODE='1', PYTHONNOUSERSITE='1',
                         PYTHONSAFEPATH='1')
        argv.insert(argv.index('--python-exit-code'), '--python-use-system-env')
        return argv, child_env

    def render_plan(self, p, files, number):
        settings = expected_settings(p)
        want_channels = p.get('export_channels') is True
        with self.lock:
            if self.stopped or self.proc.poll() is not None or number != self.seq + 1:
                raise RuntimeError('Invalid worker sequence')
            name = folder_name(number)
            folder = self.out / name
            folder.mkdir()
            refs = all_refs(p)
            for n in refs:
                b = files[n]
                verify_bytes(n, b)
                with (folder / n).open('xb') as f:
                    f.write(b)
            pp = folder / 'plan.json'
            pp.write_text(json.dumps(p, allow_nan=False), encoding='utf-8')
            h = digest(pp)
            self.seq = number
            publish(self.root / f'request-{number}.json', message(self.token, number, 'render', name=name, plan_sha256=h))
            ack = self._ack(f'ack-{number}.json', number, 'complete')
            png = folder / 'combined.png'
            meta = folder / 'blender-report.json'
            validate_render_ack(ack, name, h, pp, png, meta)
            r = json.loads(meta.read_text(encoding='utf-8'))
            actual = r.pop('settings', None)
            compute = validate(r.pop('compute', None), p.get('compute_mode', 'AUTO'))
            reported_channels = r.pop('channels', None)
            exp = expected(p)
            exp['device'] = 'CPU' if compute['backend'] == 'CPU' else 'GPU'
            self.compute = compute
            if r != dict(version='5.3.0', **exp) or not near(actual, settings):
                raise ValueError('Renderer metadata or settings mismatch')
            if want_channels:
                if reported_channels != EXPECTED_CHANNELS:
                    raise ValueError('Missing expected render channels report')
                for ch in EXPECTED_CHANNELS:
                    cp = folder / f'{ch}.png'
                    if not cp.is_file():
                        raise ValueError(f'Missing render channel file: {ch}.png')
                    cim = read_png(cp.read_bytes()).convert('RGB')
                    if cim.size != (p['width'], p['height']):
                        raise ValueError(f'Invalid render channel dimensions: {ch}.png')
            elif reported_channels is not None:
                raise ValueError('Unexpected render channels produced when disabled')
            for n in refs:
                verify_bytes(n, (folder / n).read_bytes())
            if (self.out / 'blender-worker.log').read_text(errors='replace').splitlines().count('NEXA_R65_COMPLETE ' + name) != 1:
                raise ValueError('Missing render completion')
            im = read_png(png.read_bytes()).convert('RGB')
            if im.size != (p['width'], p['height']) or not any(a != b for a, b in im.getextrema()):
                raise ValueError('Invalid render image')
            self.events.append(ack)
            return png
