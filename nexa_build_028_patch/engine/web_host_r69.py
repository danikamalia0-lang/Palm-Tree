"""Modern HTML/CSS desktop host for NEXA Render using Microsoft Edge WebView2 (pywebview).
Preserves the exact file-IPC Bridge contract (no sockets, no external CDNs, 32 MiB 4K PNG cap)."""
import base64
import hashlib
import io
import json
import os
import sys
import threading
import time
from pathlib import Path
from PIL import Image


class _WebApi:
    """Thin allowlisted JS -> Python bridge exposed to window.pywebview.api."""

    ALLOWED = {
        'ready', 'heartbeat', 'control', 'capture', 'viewport_action',
        'gizmo_action', 'scene_control', 'close',
    }

    def __init__(self, host):
        self._host = host

    def send(self, kind, data=None):
        if kind not in self.ALLOWED:
            return {'ok': False, 'error': 'Disallowed action'}
        return self._host.handle_ui_message(kind, data if isinstance(data, dict) else {})

    def stage_map(self, data_url):
        if not isinstance(data_url, str):
            return {'ok': False, 'error': 'Invalid image payload'}
        return self._host.stage_material_map(data_url)


class WebPreviewHost:
    def __init__(self, bridge, html_path):
        self.b = bridge
        self.html_path = Path(html_path).resolve(strict=True)
        self.window = None
        self.pending = None
        self.last_seq = 0
        self.last_host = time.monotonic()
        self.last_beat = 0.0
        self.closed = False
        self.failure = None
        self.reason = 'user'
        self.settings_synced = False
        self.values = {}
        self.send_lock = threading.Lock()
        self.ready_sent = False
        self._pending_events = []
        self._frame_lock = threading.Lock()
        self._queued_frame = None
        self._frame_pushing = False

    def _safe_send(self, kind, data=None):
        with self.send_lock:
            if not self.closed:
                self.b.send(kind, data)

    def _push_js(self, fn_name, *args):
        if self.window is None or self.closed:
            self._pending_events.append((fn_name, args))
            return
        payload = ','.join(json.dumps(a) for a in args)
        try:
            self.window.evaluate_js(f'window.__nexa && window.__nexa.{fn_name}({payload})')
        except Exception:
            pass

    def _enqueue_frame(self, data_uri, meta):
        """Coalesce rapid preview frames so only the newest frame paints in WebView2."""
        should_start = False
        with self._frame_lock:
            self._queued_frame = (data_uri, meta)
            if not self._frame_pushing:
                self._frame_pushing = True
                should_start = True
        if should_start:
            threading.Thread(target=self._drain_frames, daemon=True).start()

    def _drain_frames(self):
        while not self.closed:
            with self._frame_lock:
                item = self._queued_frame
                self._queued_frame = None
                if item is None:
                    self._frame_pushing = False
                    return
            self._push_js('frame', item[0], item[1])
        with self._frame_lock:
            self._frame_pushing = False

    def stage_material_map(self, data_url):
        """Validate and save a user-selected PBR map as content-addressed PNG in session root."""
        try:
            if not data_url.startswith('data:image/') or ';base64,' not in data_url:
                return {'ok': False, 'error': 'Unsupported image data'}
            _, b64 = data_url.split(';base64,', 1)
            raw_in = base64.b64decode(b64, validate=True)
            if len(raw_in) > 16 * 1024 * 1024:
                return {'ok': False, 'error': 'Image exceeds 16 MiB limit'}
            with Image.open(io.BytesIO(raw_in)) as im:
                if getattr(im, 'is_animated', False):
                    return {'ok': False, 'error': 'Animated images are not supported'}
                w, h = im.size
                if w < 1 or h < 1 or w > 4096 or h > 4096:
                    return {'ok': False, 'error': 'Image dimensions must be 1..4096 px'}
                clean = im.convert('RGBA' if im.mode in ('RGBA', 'LA') else 'RGB')
                out = io.BytesIO()
                clean.save(out, format='PNG')
                png_bytes = out.getvalue()
                if len(png_bytes) > 16 * 1024 * 1024:
                    return {'ok': False, 'error': 'Encoded PNG exceeds 16 MiB limit'}
                thumb = clean.convert('RGB')
                thumb.thumbnail((64, 64), Image.Resampling.LANCZOS)
                tbuf = io.BytesIO()
                thumb.save(tbuf, format='PNG')
                preview = 'data:image/png;base64,' + base64.b64encode(tbuf.getvalue()).decode('ascii')
            digest = hashlib.sha256(png_bytes).hexdigest()
            fname = f'{digest}.png'
            dest = self.b.folder.parent / fname
            if not dest.exists():
                tmp = self.b.folder.parent / f'.{digest}.tmp'
                tmp.write_bytes(png_bytes)
                os.replace(tmp, dest)
            return {'ok': True, 'filename': fname, 'width': w, 'height': h, 'preview': preview}
        except Exception as exc:
            return {'ok': False, 'error': str(exc)}

    def handle_ui_message(self, kind, data):
        try:
            if kind == 'ready':
                if not self.ready_sent:
                    self.ready_sent = True
                    self._safe_send('ready')
                # Flush any queued initial updates
                queued = self._pending_events[:]
                self._pending_events.clear()
                for fn_name, args in queued:
                    self._push_js(fn_name, *args)
                return {'ok': True}
            if kind == 'close':
                self.close(notify=True)
                return {'ok': True}
            self._safe_send(kind, data)
            return {'ok': True}
        except Exception as exc:
            return {'ok': False, 'error': str(exc)}

    def _handle_host_message(self, d):
        k, q = d['kind'], d['data']
        if k == 'frame':
            if self.pending or q['seq'] <= self.last_seq:
                raise ValueError('Frame order')
            im = self.b.decode(q)
            self.pending = (q, im)
            self._safe_send(
                'frame_ready',
                {**{x: q[x] for x in ('seq', 'revision', 'sha256', 'width', 'height')}, 'ok': True},
            )
        elif k in ('commit', 'discard'):
            if not self.pending or self.pending[0]['seq'] != q['seq']:
                raise ValueError('Commit identity')
            meta, im = self.pending
            self.pending = None
            self.last_seq = q['seq']
            if k == 'commit':
                buf = io.BytesIO()
                # Use fast JPEG for the live viewport stream; saved/final captures stay lossless PNG.
                im.convert('RGB').save(buf, format='JPEG', quality=88, subsampling=0)
                data_uri = 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode('ascii')
                self._enqueue_frame(
                    data_uri,
                    {
                        'width': meta['width'],
                        'height': meta['height'],
                        'revision': meta['revision'],
                        'backend': (meta.get('compute') or {}).get('backend', 'Unknown'),
                    },
                )
                self._safe_send('frame_committed', {'seq': q['seq'], 'ok': True})
        elif k == 'modes':
            self.values.update(q)
            self._push_js('settings', q)
            required = {'live', 'camera', 'exposure', 'gamma', 'world_strength', 'compute_mode'}
            if required <= self.values.keys() and not self.settings_synced:
                self.settings_synced = True
                self._safe_send('settings_ack', {'ok': True})
        elif k == 'material_state':
            self._push_js('materials', q)
            self._safe_send('material_ack', {'count': len(q.get('materials', [])), 'total': q.get('total', 0)})
        elif k == 'material_notice':
            self._push_js('notice', q.get('message', ''), 'material_notice')
        elif k == 'viewport_state':
            self._push_js('settings', q)
        elif k == 'viewport_notice':
            self._push_js('notice', q.get('message', ''), q.get('action', ''))
        elif k == 'light_state':
            self._push_js('lights', q)
            self._safe_send('light_ack', {'revision': q['revision']})
        elif k == 'gizmo_state':
            self._push_js('settings', {'gizmo': q})
        elif k == 'gizmo_notice':
            self._push_js('notice', q.get('message', ''), 'gizmo_notice')
        elif k == 'scene_state':
            self._push_js('scenes', q)
            self._safe_send('scene_ack', {'revision': q['revision']})
        elif k == 'scene_notice':
            self._push_js('notice', str(q.get('message', '')), 'scene_notice')
        elif k == 'capture_done':
            if isinstance(q, dict) and q.get('message'):
                self._push_js('notice', str(q['message'])[:300], 'capture_done')
        elif k == 'heartbeat':
            pass
        elif k == 'stop':
            self.reason = 'host'
            self.close(notify=False)
        else:
            raise ValueError(f'Unknown host message: {k}')

    def _poll_loop(self):
        while not self.closed:
            try:
                for _ in range(16):
                    d = self.b.next()
                    if d is None:
                        break
                    self.last_host = time.monotonic()
                    self._handle_host_message(d)
                    self.b.acknowledge(d)
                    if self.closed:
                        return
                now = time.monotonic()
                if now - self.last_host > 30:
                    raise TimeoutError('SketchUp connection lost')
                if now - self.last_beat > 2:
                    self._safe_send('heartbeat')
                    self.last_beat = now
                time.sleep(0.05)
            except Exception as exc:
                self.failure = f'{type(exc).__name__}: {exc}'
                print(self.failure, file=sys.stderr, flush=True)
                self.close(notify=True)
                return

    def close(self, notify=True):
        if self.closed:
            return
        self.closed = True
        if notify:
            try:
                with self.send_lock:
                    self.b.send('close')
            except Exception:
                pass
        if self.window is not None:
            try:
                self.window.destroy()
            except Exception:
                pass

    def run(self):
        import webview

        api = _WebApi(self)
        self.window = webview.create_window(
            'NEXA Render | Preview & Settings',
            url=self.html_path.as_uri(),
            js_api=api,
            width=1280,
            height=780,
            min_size=(840, 560),
            background_color='#eef0f3',
        )
        self.window.events.closed += lambda: self.close(notify=True)
        poller = threading.Thread(target=self._poll_loop, daemon=True)
        poller.start()
        webview.start(gui='edgechromium', debug=False)
