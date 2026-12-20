"""Compute backend selector: CPU, CUDA, OPTIX, or AUTO (RTX/GPU/CPU mixed target)."""
MODES = ('CPU', 'CUDA', 'OPTIX', 'AUTO')
CONCRETE_MODES = ('CPU', 'CUDA', 'OPTIX')


def mode(value):
    if value not in MODES:
        raise ValueError('Unsupported render mode')
    return value


def _try_gpu(bpy, scene, backend):
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = backend
    prefs.refresh_devices()
    selected = []
    for d in prefs.devices:
        d.use = (d.type == backend)
        if d.use:
            selected.append({'name': str(d.name), 'type': str(d.type), 'id': str(d.id)})
    if not selected:
        return None
    scene.cycles.device = 'GPU'
    if scene.cycles.device != 'GPU' or prefs.compute_device_type != backend:
        return None
    return {'backend': backend, 'devices': selected}


def configure(bpy, scene, value):
    value = mode(value)
    if value == 'CPU':
        scene.cycles.device = 'CPU'
        return {'backend': 'CPU', 'devices': []}
    if value == 'AUTO':
        for candidate in ('OPTIX', 'CUDA'):
            try:
                res = _try_gpu(bpy, scene, candidate)
            except Exception:
                res = None
            if res is not None:
                return res
        scene.cycles.device = 'CPU'
        return {'backend': 'CPU', 'devices': []}
    res = _try_gpu(bpy, scene, value)
    if res is None:
        raise RuntimeError(f'No compatible {value} device. Restart with AUTO, CPU, or a supported GPU backend.')
    return res


def validate(report, value):
    value = mode(value)
    if not isinstance(report, dict) or set(report) != {'backend', 'devices'} or not isinstance(report['devices'], list):
        raise ValueError('Device report mismatch')
    backend = report['backend']
    if value == 'AUTO':
        if backend not in CONCRETE_MODES:
            raise ValueError('Device report mismatch')
    elif backend != value:
        raise ValueError('Device report mismatch')
    devices = report['devices']
    if backend == 'CPU':
        if devices:
            raise ValueError('CPU device report mismatch')
    elif (not devices or any(
        not isinstance(d, dict) or set(d) != {'name', 'type', 'id'}
        or d['type'] != backend or not all(isinstance(d[k], str) and d[k] for k in d)
        for d in devices
    )):
        raise ValueError('GPU device report mismatch')
    return report
