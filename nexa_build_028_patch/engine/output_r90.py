"""Independent preview/final pixel dimensions; supports up to 4K (4096 px per axis)."""
from math import gcd

MAX_AXIS = 4096
RATIOS = {
    "16:9": (16, 9), "4:3": (4, 3), "3:2": (3, 2), "1:1": (1, 1),
    "9:16": (9, 16), "21:9": (7, 3),
}
PRESET_EDGES = {
    "HD": 1280,
    "Full HD": 1920,
    "2K (DCI)": 2048,
    "2K (QHD)": 2560,
    "4K (UHD)": 3840,
}


def validate_size(value):
    if (type(value) not in (list, tuple) or len(value) != 2
            or any(type(n) is not int or not 1 <= n <= MAX_AXIS for n in value)):
        raise ValueError(f'Width and height must be integers from 1 to {MAX_AXIS}')
    w, h = value
    if not h <= 4 * w or not w <= 4 * h:
        raise ValueError('Aspect ratio must be between 1:4 and 4:1')
    return w, h


def validate_dimensions(value):
    if type(value) is not dict or set(value) != {'preview', 'final'}:
        raise ValueError('Expected separate preview and final dimensions')
    a, b = validate_size(value['preview']), validate_size(value['final'])
    if a[0] * b[1] != a[1] * b[0]:
        raise ValueError('Preview and Final Render must use the same aspect ratio')
    return {'preview': list(a), 'final': list(b)}


def supported_preset(value):
    return value in PRESET_EDGES and PRESET_EDGES[value] <= MAX_AXIS


def fit_ratio(ratio, max_edge):
    """Largest exact pixel ratio within max_edge. Never rounds aspect silently."""
    if (type(ratio) not in (tuple, list) or len(ratio) != 2
            or any(type(n) is not int or n < 1 for n in ratio)
            or type(max_edge) not in (int,) or not 1 <= max_edge <= MAX_AXIS
            or not ratio[1] <= 4 * ratio[0] or not ratio[0] <= 4 * ratio[1]):
        raise ValueError('Invalid preset aspect or edge')
    w, h = ratio
    d = gcd(w, h)
    w, h = w // d, h // d
    scale = max_edge // max(w, h)
    if not scale:
        raise ValueError('This exact Custom ratio cannot fit the requested edge')
    return w * scale, h * scale


def preset_dimensions(name, ratio):
    if not supported_preset(name):
        raise ValueError(f'Preset unavailable: worker limit is {MAX_AXIS} pixels per axis')
    return fit_ratio(ratio, PRESET_EDGES[name])


def packet_for_size(packet, size):
    """Copy just the camera envelopes, leaving source/model geometry unchanged."""
    if size is None:
        return packet
    w, h = validate_size(size)
    snap = packet['snapshot']
    return dict(packet, snapshot=dict(snap, camera=dict(snap['camera'], aspect=w / h)))
