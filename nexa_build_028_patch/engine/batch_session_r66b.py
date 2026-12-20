"""One durable batch step at a time; owned session root, frozen plans and assets."""
import re
from production_batch_015_r65a import Queue
from session_r66 import compile_request

VALID_EDGES = (320, 640, 1280, 1920, 2048, 2560, 3840)


def size_plan(plan, edge):
    if type(edge) is not int or edge not in VALID_EDGES:
        raise ValueError('Output size')
    w, h = plan['width'], plan['height']
    scale = edge / max(w, h)
    if edge != 320:
        plan['width'] = max(1, round(w * scale))
        plan['height'] = max(1, round(h * scale))
    return plan


def step(root, token, serial, d, render):
    action = d.get('action')
    ident = d.get('id')
    if (type(d) is not dict or d.get('token') != token or d.get('serial') != serial or
        not isinstance(ident, str) or not re.fullmatch('[0-9a-f]{16}', ident) or
        action not in ('create', 'next', 'retry', 'recover') or
        set(d) != ({'token', 'serial', 'id', 'action', 'views'} if action == 'create'
                   else {'token', 'serial', 'id', 'action', 'source'} if action == 'recover'
                   else {'token', 'serial', 'id', 'action'})):
        raise ValueError('Batch command identity')
    folder = root / ('batch-' + ident)
    if action == 'recover':
        from recovery_r66j import clone_queue
        try:
            q = clone_queue(d['source'], folder)
        except Exception as e:
            return dict(token=token, serial=serial, id=ident, state='recovery_error', error=str(e), jobs=[])
        state = 'complete' if all(j['state'] == 'complete' for j in q.jobs) else 'failed' if any(j['state'] == 'failed' for j in q.jobs) else 'paused'
        return dict(token=token, serial=serial, id=ident, state=state, error=None, jobs=q.jobs)
    if action == 'create':
        views = d['views']
        plans = []
        assets = {}
        if not isinstance(views, list) or not 1 <= len(views) <= 16:
            raise ValueError('Batch view count')
        allowed_optional = {'output_edge', 'atmosphere', 'render_size', 'export_channels', 'depth_range', 'profile_name'}
        required = {'id', 'label', 'packet', 'revision', 'visual', 'overrides', 'lights', 'world_strength'}
        for i, v in enumerate(views, 1):
            if (type(v) is not dict or set(v) - allowed_optional != required or
                v['id'] != f'view-{i}' or not isinstance(v['label'], str)):
                raise ValueError('Batch view schema')
            req = {k: x for k, x in v.items() if k not in ('id', 'label', 'output_edge', 'profile_name')}
            req.update(token=token, seq=i)
            plan, files = compile_request(req, root)
            if v.get('render_size') is None:
                size_plan(plan, v.get('output_edge', 320))
            plan['samples'] = 64
            plans.append((v['id'], plan))
            assets.update(files)
        q = Queue(folder, plans, assets)
    else:
        q = Queue.reopen(folder)
        if action == 'retry':
            q.retry()
    try:
        q.run(render, pause_after=lambda: True)
        state = 'complete' if all(j['state'] == 'complete' for j in q.jobs) else 'paused'
        error = None
    except Exception as e:
        state = 'failed'
        error = str(e)
    return dict(token=token, serial=serial, id=ident, state=state, error=error, jobs=q.jobs)
