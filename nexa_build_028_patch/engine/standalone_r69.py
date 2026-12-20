"""Independent NEXA Preview & 5-Tab Settings (Profil, Materials, Lights, Render, System).
No sockets, downloads, or arbitrary commands."""
import errno, hashlib, io, json, math, os, re, stat, sys, time, uuid
from pathlib import Path
from PIL import Image
# Python -I omits this script directory. Add only the verified package sibling directory.
_ENGINE_DIR = str(Path(__file__).resolve(strict=True).parent)
if _ENGINE_DIR not in sys.path:
    sys.path.append(_ENGINE_DIR)

from gizmo_ui_r90 import GizmoPanel
from output_ui_r90 import OutputPanel
from output_r90 import validate_size as validate_output_size

MAX_FRAME_BYTES = 32 * 1024 * 1024  # 32 MiB to accommodate lossless 4K (3840x2160) PNG frames
VALID_EDGES = (320, 640, 1280, 1920, 2048, 2560, 3840)


class Bridge:
    def __init__(self, folder, token):
        self.folder = Path(folder).resolve(strict=True)
        self.token = token
        self.out = 0
        self.incoming = 0
        self._retry = None
        self._pending = None
        self._cleanup = None
        if not re.fullmatch(r'[0-9a-f]{32}', token) or json.loads((self.folder / 'session.json').read_text()) != {'token': token, 'protocol': 1}:
            raise ValueError('Session identity')

    def send(self, kind, data=None):
        if kind not in {
            'ready', 'heartbeat', 'settings', 'capture', 'close', 'frame_ready',
            'frame_committed', 'control', 'settings_ack', 'material_ack', 'light_ack',
            'scene_ack', 'scene_control', 'viewport_action', 'gizmo_action',
        }:
            raise ValueError('Action')
        self.out += 1
        p = self.folder / f'app-{self.out}.json'
        tmp = self.folder / f'.{uuid.uuid4().hex}.tmp'
        if p.exists():
            raise ValueError('Message collision')
        with tmp.open('x', encoding='utf-8') as f:
            json.dump(dict(token=self.token, index=self.out, kind=kind, data=data or {}), f)
        os.replace(tmp, p)

    RETRY_SECONDS = 2.0

    def _clock(self):
        return time.monotonic()

    def _wait(self, key):
        return self._retry is not None and self._retry['key'] == key and self._clock() < self._retry['next']

    @staticmethod
    def _transient(error):
        return (isinstance(error, PermissionError) or
                getattr(error, 'winerror', None) in (32, 33) or
                getattr(error, 'errno', None) == errno.EBUSY)

    def _defer(self, key, error):
        now = self._clock()
        if self._retry is None or self._retry['key'] != key:
            self._retry = {'key': key, 'start': now, 'next': now, 'attempt': 0}
        r = self._retry
        if now - r['start'] >= self.RETRY_SECONDS:
            raise OSError(f'Standalone bridge {key[0]} retry exhausted ({type(error).__name__})') from error
        r['attempt'] += 1
        r['next'] = min(r['start'] + self.RETRY_SECONDS, now + min(.025 * 2 ** min(r['attempt'] - 1, 4), .25))

    def _clear(self):
        p = self._cleanup
        if p is None:
            return True
        key = ('cleanup', p)
        if self._wait(key):
            return False
        try:
            p.unlink()
        except FileNotFoundError:
            pass
        except OSError as e:
            if not self._transient(e):
                raise
            self._defer(key, e)
            return False
        self._cleanup = None
        self._retry = None
        return True

    def next(self):
        if self._pending is not None:
            raise RuntimeError('Inbox message not acknowledged')
        if not self._clear():
            return None
        p = self.folder / f'host-{self.incoming + 1}.json'
        key = ('read', p)
        if self._wait(key):
            return None
        try:
            meta = p.lstat()
            if not stat.S_ISREG(meta.st_mode) or meta.st_size > 262144:
                raise ValueError('Message size/path')
            with p.open('rb') as f:
                raw = f.read(262145)
            if len(raw) > 262144:
                raise ValueError('Message size/path')
            d = json.loads(raw.decode('utf-8'))
        except FileNotFoundError as e:
            if self._retry is not None and self._retry['key'] == key:
                self._defer(key, e)
            return None
        except (json.JSONDecodeError, UnicodeDecodeError) as e:
            self._defer(key, e)
            return None
        except OSError as e:
            if not self._transient(e):
                raise
            self._defer(key, e)
            return None
        if not isinstance(d, dict) or set(d) != {'token', 'index', 'kind', 'data'} or d['token'] != self.token or type(d['index']) is not int or d['index'] != self.incoming + 1 or not isinstance(d['data'], dict):
            raise ValueError('Message identity')
        self._retry = None
        self._pending = (p, d)
        return d

    def acknowledge(self, d):
        if self._pending is None or d is not self._pending[1]:
            raise RuntimeError('Inbox acknowledgement order')
        self._cleanup = self._pending[0]
        self._pending = None
        self.incoming += 1
        self._clear()

    def decode(self, d):
        seq = d['seq']
        w = d['width']
        h = d['height']
        if type(seq) is not int or not 1 <= seq <= 128 or any(type(x) is not int or not 1 <= x <= 4096 for x in (w, h)):
            raise ValueError('Frame limits')
        p = self.folder.parent / f'frame-{seq}.png'
        if p.is_symlink() or not 45 <= p.stat().st_size <= MAX_FRAME_BYTES:
            raise ValueError('Frame size/path')
        raw = p.read_bytes()
        if hashlib.sha256(raw).hexdigest() != d['sha256']:
            raise ValueError('Frame hash')
        with Image.open(io.BytesIO(raw)) as im:
            if im.format != 'PNG' or im.size != (w, h):
                raise ValueError('Frame format/dimensions')
            return im.convert('RGB')


class Preview:
    def __init__(self, bridge, root):
        import tkinter as tk
        from tkinter import ttk
        self.b = bridge
        self.root = root
        self.pending = None
        self.image = None
        self.photo = None
        self.last_host = time.monotonic()
        self.last_beat = 0
        self.closed = False
        self.last_seq = 0
        self.failure = None
        self.reason = 'user'
        self.modal_until = 0
        style = ttk.Style(root)
        if 'clam' in style.theme_names():
            style.theme_use('clam')
        accent = '#ec6a18'
        style.configure('TFrame', background='#ffffff')
        style.configure('TLabel', background='#ffffff', foreground='#19273d')
        style.configure('TCheckbutton', background='#ffffff', foreground='#19273d')
        style.configure('TNotebook', background='#f1f4f8', borderwidth=0)
        style.configure('TNotebook.Tab', padding=(14, 8), font=('Segoe UI', 9, 'bold'))
        style.configure('TButton', padding=(8, 5), foreground='#19273d', background='#edf2f8')
        style.map('TButton', background=[('active', '#dce9f7'), ('disabled', '#f4f6f9')], foreground=[('disabled', '#657489')])
        style.configure('TLabelframe', background='#ffffff', bordercolor='#dbe3ed')
        style.configure('TLabelframe.Label', background='#ffffff', foreground='#264863')
        style.map('TNotebook.Tab',
                  background=[('selected', '#ffffff'), ('!selected', '#e8edf5')],
                  foreground=[('selected', accent), ('!selected', '#334155')])
        root.title('NEXA Render | Standalone Preview')
        root.geometry('980x620')
        root.minsize(480, 320)
        root.configure(bg='#f1f4f8')
        top = tk.Frame(root, bg='#ffffff')
        top.pack(fill='x')
        tk.Label(top, text='NEXA  /  PREVIEW', bg='#ffffff', fg='#19273d', font=('Segoe UI', 15, 'bold')).pack(side='left', padx=18, pady=10)
        ttk.Button(top, text='Settings', command=self.show_settings).pack(side='right', padx=8)
        self.capture = ttk.Button(top, text='Capture PNG', command=self.capture_request, state='disabled')
        self.capture.pack(side='right')
        self.viewport = tk.Canvas(root, bg='#e2e8f0', highlightthickness=0)
        self.viewport.pack(fill='both', expand=True, padx=12, pady=8)
        self.zoom = None
        self.offset = [0., 0.]
        self.drag = None
        self.viewport.bind('<Configure>', lambda e: self.redraw())
        self.viewport.bind('<MouseWheel>', lambda e: self.zoom_at(e.x, e.y, 1.2 if e.delta > 0 else 1 / 1.2))
        self.viewport.bind('<Button-4>', lambda e: self.zoom_at(e.x, e.y, 1.2))
        self.viewport.bind('<Button-5>', lambda e: self.zoom_at(e.x, e.y, 1 / 1.2))
        self.viewport.bind('<ButtonPress-2>', lambda e: setattr(self, 'drag', (e.x, e.y)))
        self.viewport.bind('<B2-Motion>', self.pan_image)
        self.viewport.bind('<ButtonRelease-2>', lambda e: setattr(self, 'drag', None))
        self.viewport.bind('<Double-Button-1>', lambda e: self.fit_image())
        root.bind('<Control-0>', lambda e: self.actual_image())
        root.bind('<Key-f>', lambda e: self.fit_image())
        self.scene_window = None
        self.scene_data = None
        self.scene_pending = False
        self.settings = None
        self.light_window = None
        self.light_state = None
        self.material_window = None
        self.materials = []
        self.overrides = {}
        self.material_id = None
        self.values = {}
        self.controls = {}
        self.selects = {}
        self.settings_synced = False
        self.gizmo_panel = None
        self.gizmo_data = None
        self.output_panel = None
        self.frame_meta = None
        self.pick_serial = 0
        self.viewport_message = ''
        self.light_timer = None
        self.light_last_requested = None
        self.pending_light_slot = None
        self.modes = tk.StringVar(value='Live Sync | Camera Sync')
        self.status = tk.StringVar(value='Waiting | Draft')
        self.frame_status = tk.StringVar(value='– × – | Fit')
        foot = tk.Frame(root, bg='#ffffff')
        foot.pack(fill='x')
        tk.Label(foot, textvariable=self.modes, bg='#ffffff', fg='#205c4e').pack(side='left', padx=12, pady=8)
        tk.Label(foot, textvariable=self.status, bg='#ffffff', fg='#334155').pack(side='right', padx=12)
        tk.Label(foot, textvariable=self.frame_status, bg='#ffffff', fg='#334155').pack(side='right', padx=9)
        root.protocol('WM_DELETE_WINDOW', self.close)
        self.b.send('ready')
        root.after(50, self.poll)

    def show_settings(self):
        import tkinter as tk
        from tkinter import ttk
        if self.settings is not None and self.settings.winfo_exists():
            self.settings.deiconify()
            self.settings.lift()
            return
        w = tk.Toplevel(self.root)
        self.settings = w
        w.title('NEXA Render | Settings')
        w.configure(bg='#f1f4f8')
        w.geometry('720x820')
        w.minsize(620, 720)
        self.tabs = ttk.Notebook(w)
        self.tabs.pack(fill='both', expand=True, padx=10, pady=10)

        # EXACT 5-TAB ORDER: Profil | Materials | Lights | Render (default) | System
        # 1. PROFIL TAB (Active Profile + Output 4K + Channels + Visual/Env + Live Sync)
        profil_outer = ttk.Frame(self.tabs)
        self.tabs.add(profil_outer, text='Profil')
        profil_canvas = tk.Canvas(profil_outer, bg='#ffffff', highlightthickness=0)
        profil_scroll = ttk.Scrollbar(profil_outer, orient='vertical', command=profil_canvas.yview)
        frame = ttk.Frame(profil_canvas, padding=16)
        frame.bind('<Configure>', lambda e: profil_canvas.configure(scrollregion=profil_canvas.bbox('all')))
        profil_win = profil_canvas.create_window((0, 0), window=frame, anchor='nw')
        profil_canvas.bind('<Configure>', lambda e: profil_canvas.itemconfigure(profil_win, width=e.width))
        profil_canvas.configure(yscrollcommand=profil_scroll.set)
        profil_canvas.pack(side='left', fill='both', expand=True)
        profil_scroll.pack(side='right', fill='y')

        # Active Profile manager (Save updates all linked scenes!)
        prof_box = ttk.LabelFrame(frame, text='ACTIVE PROFILE (SYNCED TO LINKED SCENES)', padding=10)
        prof_box.pack(fill='x', pady=(0, 10))
        prow = ttk.Frame(prof_box)
        prow.pack(fill='x')
        self.shared_combo = ttk.Combobox(prow, values=self.values.get('shared_names', []), width=22)
        self.shared_combo.pack(side='left', fill='x', expand=True)
        ttk.Button(prow, text='Save Profile', command=lambda: self.submit_shared('shared_save')).pack(side='left', padx=4)
        self.shared_link_button = ttk.Button(prow, text='Link Scene', command=lambda: self.submit_shared('shared_link'), state='disabled')
        self.shared_link_button.pack(side='left', padx=2)
        self.shared_unlink_button = ttk.Button(prow, text='Unlink', command=lambda: self.advanced('shared_unlink'), state='disabled')
        self.shared_unlink_button.pack(side='left', padx=2)
        self.shared_override = tk.BooleanVar(value=False)
        self.shared_override_button = ttk.Checkbutton(
            prof_box, text='Scene-specific override', variable=self.shared_override,
            command=lambda: self.advanced('shared_override', enabled=self.shared_override.get()), state='disabled',
        )
        self.shared_override_button.pack(anchor='w', pady=(4, 0))
        self.shared_status = tk.StringVar(value='Saving a profile automatically updates every scene linked to it.')
        ttk.Label(prof_box, textvariable=self.shared_status, wraplength=520).pack(anchor='w', pady=(2, 0))

        # Live Sync & Visuals
        self.controls = {}
        self.selects = {}
        sync_box = ttk.LabelFrame(frame, text='LIVE SYNC & CAMERA', padding=10)
        sync_box.pack(fill='x', pady=(0, 10))
        srow = ttk.Frame(sync_box)
        srow.pack(fill='x')
        for field, label in [('live', 'Live Sync'), ('camera', 'Camera Sync')]:
            var = tk.BooleanVar(value=self.values.get(field, True))
            self.controls[field] = var
            ttk.Checkbutton(srow, text=label, variable=var, command=lambda f=field, v=var: self.submit(f, v.get())).pack(side='left', padx=(0, 16))
        for field, label, lo, hi in [('exposure', 'Exposure', -3, 3), ('gamma', 'Gamma', 0.5, 2), ('world_strength', 'World strength', 0, 10)]:
            row = ttk.Frame(sync_box)
            row.pack(fill='x', pady=4)
            ttk.Label(row, text=label).pack(side='left')
            var = tk.StringVar(value=str(self.values.get(field, 1 if field != 'exposure' else 0)))
            self.controls[field] = var
            entry = ttk.Spinbox(row, from_=lo, to=hi, increment=.1, textvariable=var, width=9)
            entry.pack(side='right')
            entry.bind('<Return>', lambda e, f=field, v=var: self.submit(f, v.get()))
            ttk.Button(row, text='Set', command=lambda f=field, v=var: self.submit(f, v.get())).pack(side='right', padx=5)

        # Output Dimensions (up to 4K) & Conditional Render Channels
        out_box = ttk.LabelFrame(frame, text='OUTPUT & RENDER CHANNELS', padding=10)
        out_box.pack(fill='x', pady=(0, 10))
        self.output_panel = OutputPanel(self, out_box)
        ttk.Label(out_box, text='Adaptive sampling · Preview 24 spp / Batch 64 spp · OIDN Auto', wraplength=520).pack(anchor='w', pady=(4, 0))
        self.settings_status = tk.StringVar(value='Ready')
        ttk.Label(out_box, textvariable=self.settings_status, wraplength=480).pack(anchor='w', pady=(2, 0))

        self.show_visual_tools(frame)

        # 2. MATERIALS TAB
        self.show_materials()
        # 3. LIGHTS TAB
        self.show_lighting()
        # 4. RENDER TAB (Queue with per-scene Profile dropdown; NO global profile box)
        self.show_scenes()
        # 5. SYSTEM TAB
        system = ttk.Frame(self.tabs, padding=18)
        self.tabs.add(system, text='System')
        ttk.Label(system, text='SYSTEM', font=('Segoe UI', 13, 'bold')).pack(anchor='w', pady=(0, 12))
        self.runtime_label = tk.StringVar()
        self.device_label = tk.StringVar()
        for title, lines in [
            ('Rendering device', [
                self.runtime_label,
                self.device_label,
                'Compute target: Auto (RTX / GPU / CPU).',
                'To switch backend manually, reopen Preview and pick a render mode.',
            ]),
            ('Hardware', self.hardware_info() + ['Output cap: 4096 px / axis (4K UHD supported)']),
            ('Runtime', [
                'Python ' + sys.version.split()[0],
                'Isolation: ' + ('On' if sys.flags.isolated else 'Off'),
                'Blender: ' + ('Detected' if Path(os.environ.get('NEXA_BLENDER_EXE', '')).is_file() else 'Not detected'),
            ]),
            ('About', ['NEXA Render · R90 RC6 FIX1 (028 Patch)', 'SketchUp 2026']),
        ]:
            group = ttk.LabelFrame(system, text=title, padding=12)
            group.pack(fill='x', pady=(0, 12))
            for line in lines:
                ttk.Label(group, wraplength=500, **({'text': line} if isinstance(line, str) else {'textvariable': line})).pack(anchor='w', pady=3)
        self.update_settings(self.values.copy())
        self.refresh_device()
        # Default active tab: Render (index 3)
        self.tabs.select(self.scene_window)
        w.protocol('WM_DELETE_WINDOW', w.withdraw)

    @staticmethod
    def hardware_info():
        info = []
        if os.name == 'nt':
            try:
                import ctypes, winreg
                with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r'HARDWARE\DESCRIPTION\System\CentralProcessor\0') as key:
                    info.append('CPU · ' + str(winreg.QueryValueEx(key, 'ProcessorNameString')[0]).strip())
                kib = ctypes.c_ulonglong()
                if ctypes.windll.kernel32.GetPhysicallyInstalledSystemMemory(ctypes.byref(kib)):
                    info.append(f'Installed RAM · {kib.value / (1024 ** 2):.1f} GiB')
            except (ImportError, AttributeError, OSError):
                pass
        return info + [f'Logical processors · {os.cpu_count() or "Unknown"}']

    def refresh_device(self):
        if not hasattr(self, 'runtime_label'):
            return
        mode = self.values.get('compute_mode', 'Waiting for SketchUp')
        label = 'Auto (RTX / GPU / CPU)' if mode == 'AUTO' else mode
        self.runtime_label.set('Session mode · ' + label)
        info = (self.frame_meta or {}).get('compute', {})
        names = [d.get('name', '') for d in info.get('devices', []) if isinstance(d, dict)]
        self.device_label.set('Last frame · ' + (' / '.join(filter(None, names)) or info.get('backend', 'Waiting for render')))

    def show_visual_tools(self, frame):
        import tkinter as tk
        from tkinter import ttk
        env_box = ttk.LabelFrame(frame, text='ENVIRONMENT & PRESETS', padding=10)
        env_box.pack(fill='x', pady=(0, 8))
        row = ttk.Frame(env_box)
        row.pack(fill='x')
        for action, label in [('hdr_import', 'Import HDR…'), ('hdr_clear', 'Clear HDR'), ('preset_import', 'Import Preset…'), ('preset_export', 'Export Preset…')]:
            b = ttk.Button(row, text=label, command=lambda a=action: self.advanced(a))
            b.pack(side='left', padx=(0, 4))
            if action == 'hdr_clear':
                self.hdr_clear = b
        row = ttk.Frame(env_box)
        row.pack(fill='x', pady=4)
        self.hdr_degrees = tk.StringVar(value='0')
        ttk.Label(row, text='HDR rotation (°)').pack(side='left')
        self.hdr_entry = ttk.Entry(row, textvariable=self.hdr_degrees, width=9)
        self.hdr_entry.pack(side='left', padx=4)
        self.hdr_apply = ttk.Button(row, text='Set Rotation', command=self.submit_hdr)
        self.hdr_apply.pack(side='left')
        self.advanced_status = tk.StringVar(value='')
        ttk.Label(env_box, textvariable=self.advanced_status, wraplength=480).pack(anchor='w')

    def submit_hdr(self):
        try:
            degrees = float(self.hdr_degrees.get())
            if not 0 <= degrees <= 359.999999:
                raise ValueError
            self.advanced('hdr_rotation', degrees=degrees)
        except ValueError:
            self.advanced_status.set('Enter a rotation from 0 to less than 360°.')

    def advanced(self, action, **fields):
        self.b.send('viewport_action', dict(action=action, **fields))

    def submit(self, field, value):
        try:
            if field in ('live', 'camera', 'export_channels'):
                if type(value) is not bool:
                    raise ValueError('Boolean required')
            elif field == 'depth_range':
                value = float(value)
                if not 1.0 <= value <= 200.0:
                    raise ValueError('Out of range')
            elif field == 'output_edge':
                if type(value) is not int or value not in VALID_EDGES or self.values.get('batch_state') != 'idle':
                    raise ValueError('Output unavailable')
            elif field == 'safe_frame':
                if self.values.get('camera') is not True or type(value) not in (int, float) or not 0 <= value <= 4:
                    raise ValueError('Enable Camera Sync')
            else:
                lo, hi = {'exposure': (-3, 3), 'gamma': (.5, 2), 'world_strength': (0, 10)}[field]
                value = float(value)
                if not lo <= value <= hi:
                    raise ValueError('Out of range')
            self.b.send('control', {'field': field, 'value': value})
            self.settings_status.set('Sent to SketchUp')
        except (ValueError, KeyError):
            self.settings_status.set('Invalid value; not sent')

    def update_settings(self, q):
        self.values.update(q)
        self.refresh_device()
        for k, v in self.controls.items():
            if k in self.selects:
                cb, choices = self.selects[k]
                if k in self.values:
                    val = self.values[k]
                    label = next((label for label, x in choices.items() if abs(x - val) < 0.00001), 'Custom')
                    v.set(label)
                enabled = self.values.get('camera') is True if k == 'safe_frame' else self.values.get('batch_state') == 'idle'
                cb.configure(state='readonly' if enabled else 'disabled')
            elif k in q:
                v.set(f'{q[k]:.6g}' if type(q[k]) is float else q[k])
        required = {'live', 'camera', 'exposure', 'gamma', 'world_strength', 'compute_mode'}
        if required <= self.values.keys() and not self.settings_synced:
            self.settings_synced = True
            self.b.send('settings_ack', {'ok': True})
        if hasattr(self, 'pick_button'):
            self.pick_button.configure(state='normal' if self.settings_synced and self.values.get('live') else 'disabled')
        self.pick_controls()
        if hasattr(self, 'light_vars') and hasattr(self, 'current_light'):
            self.light_lock()
        if self.gizmo_panel is not None:
            self.gizmo_panel.lock()
        if self.output_panel is not None:
            self.output_panel.reflect(self.values)
        if hasattr(self, 'hdr_degrees') and 'hdr' in q:
            if getattr(self, 'hdr_reflection', None) != (q['hdr'], q['hdr_rotation']):
                self.hdr_degrees.set(str(q['hdr_rotation']))
                self.hdr_reflection = (q['hdr'], q['hdr_rotation'])
            for w in (self.hdr_entry, self.hdr_apply, self.hdr_clear):
                w.configure(state='normal' if q['hdr'] else 'disabled')
        if hasattr(self, 'shared_combo') and 'shared_names' in q:
            current = self.shared_combo.get()
            self.shared_combo.configure(values=q['shared_names'])
            if current not in q['shared_names']:
                self.shared_combo.set(q['shared_link'] or '')
            self.shared_override.set(q['shared_override'])
            self.shared_status.set('Linked: ' + q['shared_link'] if q['shared_link'] else 'Saving a profile automatically updates every scene linked to it.')
            self.shared_link_button.configure(state='normal' if q['selected_scene'] and q['shared_names'] else 'disabled')
            for w in (self.shared_unlink_button, self.shared_override_button):
                w.configure(state='normal' if q['shared_link'] else 'disabled')
        if hasattr(self, 'row_profile_combo') and 'shared_names' in q:
            self.row_profile_combo.configure(values=['(Scene Default)'] + list(q['shared_names']))

    def show_materials(self):
        import tkinter as tk
        from tkinter import ttk
        if self.material_window is not None and self.material_window.winfo_exists():
            self.tabs.select(self.material_window)
            return
        w = ttk.Frame(self.tabs)
        self.material_window = w
        self.tabs.add(w, text='Materials')
        f = ttk.Frame(w, padding=14)
        f.pack(fill='both', expand=True)
        ttk.Label(f, text='RENDER MATERIALS', font=('Segoe UI', 13, 'bold')).pack(anchor='w')
        ttk.Label(f, text='Render overrides only; SketchUp materials remain unchanged.', wraplength=420).pack(anchor='w', pady=8)
        picker = ttk.Frame(f)
        picker.pack(fill='x', pady=(0, 6))
        self.pick_button = ttk.Button(picker, text='Pick in SketchUp', command=self.toggle_pick)
        self.pick_button.pack(side='left')
        self.selected_face = ttk.Button(picker, text='Use Selected Face', command=lambda: self.viewport_request('pick_selected_face'))
        self.selected_face.pack(side='left', padx=6)
        self.pick_button.configure(state='normal' if self.settings_synced and self.values.get('live') else 'disabled')
        self.pick_status = tk.StringVar(value=self.viewport_message or 'Click a face in the SketchUp model after starting the picker.')
        ttk.Label(f, textvariable=self.pick_status, wraplength=420).pack(anchor='w')
        self.mat_choice = ttk.Combobox(f, state='readonly')
        self.mat_choice.pack(fill='x')
        self.mat_choice.bind('<<ComboboxSelected>>', lambda e: self.choose_material())
        self.material_timer = None
        self.material_request = None
        self.material_pick = None
        self.material_photo = None
        self.material_loaded = None
        self.material_swatch = ttk.Label(f)
        self.material_swatch.pack(anchor='w', pady=(5, 0))
        self.mat_vars = {}
        self.mat_widgets = {}
        for k, label in [
            ('type', 'Type'), ('roughness', 'Roughness'), ('metallic', 'Metallic'),
            ('transmission', 'Transmission (Glass)'), ('sandblast', 'Sandblast (Glass)'),
            ('ior', 'IOR'), ('emission_color', 'Emissive RGB (0–1)'), ('emission_strength', 'Emissive strength'),
        ]:
            if k == 'emission_color':
                self.mat_vars['emission_on'] = tk.BooleanVar()
                crow = ttk.Frame(f)
                crow.pack(fill='x', pady=5)
                cb = ttk.Checkbutton(crow, text='Emissive', variable=self.mat_vars['emission_on'], command=self.toggle_emissive)
                cb.pack(side='left')
                self.mat_widgets['emission_on'] = cb
            row = ttk.Frame(f)
            row.pack(fill='x', pady=5)
            ttk.Label(row, text=label).pack(side='left')
            v = tk.StringVar()
            self.mat_vars[k] = v
            entry = ttk.Combobox(row, textvariable=v, state='readonly', values=('Generic', 'Wood', 'Metal', 'Glass', 'Fabric', 'Marble', 'Concrete'), width=16) if k == 'type' else ttk.Entry(row, textvariable=v, width=19)
            entry.pack(side='right')
            self.mat_widgets[k] = entry
            if k == 'type':
                entry.bind('<<ComboboxSelected>>', lambda e: (self.lock_material(), self.queue_material_update()))
            else:
                entry.bind('<KeyRelease>', lambda e: self.queue_material_update() if (e.char or e.keysym == 'Delete') and e.keysym != 'Return' else None)
                entry.bind('<<Paste>>', lambda e: self.queue_material_update())
                entry.bind('<Return>', lambda e: self.apply_material())
        self.mat_apply = ttk.Button(f, text='Apply override', command=self.apply_material)
        self.mat_apply.pack(fill='x', pady=5)
        self.mat_reset = ttk.Button(f, text='Reset override', command=self.reset_material)
        self.mat_reset.pack(fill='x')
        self.mat_status = tk.StringVar()
        ttk.Label(f, textvariable=self.mat_status, wraplength=440).pack(anchor='w', pady=8)
        self.refresh_materials()
        self.pick_controls()

    def update_materials(self, q):
        if set(q) != {'materials', 'overrides', 'total'} or not isinstance(q['materials'], list) or not isinstance(q['overrides'], dict) or type(q['total']) is not int or not len(q['materials']) <= 256 or q['total'] < len(q['materials']):
            raise ValueError('Material catalog')
        ids = [m['id'] for m in q['materials']]
        if len(ids) != len(set(ids)) or any(not re.fullmatch('[0-9a-f]{64}', x) for x in ids) or not set(q['overrides']) <= set(ids):
            raise ValueError('Material identity')
        self.materials = q['materials']
        self.overrides = q['overrides']
        self.material_total = q['total']
        if self.material_window is not None and self.material_window.winfo_exists():
            self.refresh_materials()
        self.b.send('material_ack', {'count': len(ids), 'total': q['total']})

    def refresh_materials(self):
        self.mat_choice.configure(values=[f"{i + 1}. {m['label']}  ({m['id'][:8]})" for i, m in enumerate(self.materials)])
        index = next((i for i, m in enumerate(self.materials) if m['id'] == self.material_id), 0)
        if self.material_pick and self.material_pick['id'] not in {m['id'] for m in self.materials}:
            self.mat_choice.set('')
            self.load_material()
            self.pick_status.set('Selected material unavailable. Pick the face again.')
            return
        if self.materials:
            self.mat_choice.current(index)
        else:
            self.mat_choice.set('')
        self.load_material()

    def choose_material(self):
        self.cancel_material_update()
        self.material_pick = None
        self.material_request = None
        self.material_loaded = None
        self.load_material()

    def emissive_on(self):
        v = self.mat_vars.get('emission_on')
        return True if v is None else bool(v.get())

    def toggle_emissive(self):
        s = self.mat_vars['emission_strength']
        if self.mat_vars['emission_on'].get():
            try:
                zero = float(s.get()) <= 0
            except ValueError:
                zero = True
            if zero:
                s.set('1')
        else:
            s.set('0')
        self.lock_material()
        self.queue_material_update()

    def lock_material(self):
        enabled = self.material_id is not None and not getattr(self, 'material_pick_pending', False)
        self.mat_choice.configure(state='readonly' if not getattr(self, 'material_pick_pending', False) else 'disabled')
        glass = self.mat_vars['type'].get() == 'Glass'
        for k, w in self.mat_widgets.items():
            allowed = enabled and (glass or k not in ('transmission', 'sandblast')) and (k not in ('emission_strength', 'emission_color') or self.emissive_on())
            w.configure(state=('readonly' if k == 'type' else 'normal') if allowed else 'disabled')
        self.mat_apply.configure(state='normal' if enabled else 'disabled')
        self.mat_reset.configure(state='normal' if enabled and self.material_id in self.overrides else 'disabled')

    def load_material(self):
        i = self.mat_choice.current()
        enabled = 0 <= i < len(self.materials)
        mid = self.materials[i]['id'] if enabled else None
        if mid != self.material_loaded:
            self.cancel_material_update()
            self.material_request = None
        self.material_id = mid
        if enabled:
            m = self.materials[i]
            stored = self.overrides.get(mid)
            pending = self.material_request and self.material_request[0] == mid
            if pending and self.material_request[1] == stored:
                self.material_request = None
                pending = False
            if mid != self.material_loaded or (not pending and self.material_timer is None):
                v = stored or dict(type='Generic', roughness=m['roughness'], metallic=m['metallic'], transmission=0, ior=1.5, emission_color=[1, 1, 1], emission_strength=0)
                for k, var in self.mat_vars.items():
                    if k == 'emission_on':
                        continue
                    value = v.get(k, 0)
                    var.set(', '.join(map(str, value)) if k == 'emission_color' else str(value))
                if 'emission_on' in self.mat_vars:
                    self.mat_vars['emission_on'].set(float(v.get('emission_strength', 0)) > 0)
            self.show_material_swatch(m)
        else:
            for k, var in self.mat_vars.items():
                var.set(False if k == 'emission_on' else '')
            if hasattr(self, 'material_swatch'):
                self.material_swatch.configure(image='', text='')
        self.material_loaded = mid
        self.lock_material()
        total = getattr(self, 'material_total', 0)
        self.mat_status.set(f'{len(self.materials)} / {total} groups. ' + ('Pick a face from the viewport to access other groups.' if total > 256 else 'Valid edits apply in real time.'))

    def show_material_swatch(self, m):
        from PIL import ImageTk
        from base64 import b64decode
        sample = m.get('thumbnail_png')
        if sample is not None and isinstance(sample, str) and len(sample) <= 2048:
            try:
                with Image.open(io.BytesIO(b64decode(sample, validate=True))) as im:
                    if im.format != 'PNG' or not (1 <= im.width <= 16 and 1 <= im.height <= 16):
                        raise ValueError('Thumbnail size')
                    view = im.convert('RGB').resize((32, 32), Image.Resampling.NEAREST)
            except (ValueError, OSError):
                view = None
        else:
            view = None
        if view is None:
            def srgb(x):
                return round((12.92 * x if x <= .0031308 else 1.055 * x ** (1 / 2.4) - .055) * 255)
            view = Image.new('RGB', (32, 32), tuple(srgb(x) for x in m['rgb']))
        self.material_photo = ImageTk.PhotoImage(view)
        pick = self.material_pick
        source = pick.get('name') if pick and pick.get('id') == m['id'] else None
        self.material_swatch.configure(image=self.material_photo, text=source or m['label'], compound='left')

    def cancel_material_update(self):
        timer = getattr(self, 'material_timer', None)
        if timer is not None:
            self.root.after_cancel(timer)
        self.material_timer = None

    def queue_material_update(self):
        self.cancel_material_update()
        mid = self.material_id
        if mid is None or getattr(self, 'material_pick_pending', False):
            return
        self.material_timer = self.root.after(280, lambda: self.flush_material_update(mid))

    def flush_material_update(self, mid):
        self.material_timer = None
        if not self.closed and self.material_id == mid:
            self.apply_material()

    def apply_material(self):
        self.cancel_material_update()
        if self.material_id is None or getattr(self, 'material_pick_pending', False):
            return
        try:
            v = {k: var.get() for k, var in self.mat_vars.items()}
            kind = v['type']
            m = {'type': kind}
            off = v.get('emission_on') is False
            if kind not in ('Generic', 'Wood', 'Metal', 'Glass', 'Fabric', 'Marble', 'Concrete'):
                raise ValueError('Material type')
            for k, (lo, hi) in {'roughness': (0, 1), 'metallic': (0, 1), 'transmission': (0, 1), 'sandblast': (0, 1), 'ior': (1, 3), 'emission_strength': (0, 100)}.items():
                x = 0.0 if (k in ('transmission', 'sandblast') and kind != 'Glass') or (k == 'emission_strength' and off) else float(v.get(k, 0))
                if not lo <= x <= hi:
                    raise ValueError(k)
                m[k] = x
            c = [float(x.strip()) for x in v['emission_color'].split(',')]
            if len(c) != 3 or not all(0 <= x <= 1 for x in c):
                raise ValueError('Emission color')
            m['emission_color'] = c
            sent = (self.material_id, m)
            if self.overrides.get(self.material_id) == m or getattr(self, 'material_request', None) == sent:
                return
            target = dict(id=self.material_id, settings=m)
            pick = getattr(self, 'material_pick', None)
            if pick and pick['id'] == self.material_id:
                target['pick_serial'] = pick['serial']
            self.b.send('control', {'field': 'material', 'value': target})
            self.material_request = sent
            self.mat_status.set('Sent to SketchUp; awaiting host reflection.')
        except (ValueError, KeyError):
            self.mat_status.set('Invalid material value; nothing sent.')

    def reset_material(self):
        self.cancel_material_update()
        self.material_request = None
        if getattr(self, 'material_pick_pending', False) or self.material_id not in self.overrides:
            return
        pick = getattr(self, 'material_pick', None)
        target = {'id': self.material_id, 'pick_serial': pick['serial']} if pick and pick['id'] == self.material_id else self.material_id
        self.b.send('control', {'field': 'material_reset', 'value': target})
        self.mat_status.set('Reset requested.')

    LIGHT_IDS = ('local-light',) + tuple(f'light-{i}' for i in range(2, 9))
    LIGHT_RANGES = {'energy': (0, 100000), 'radius': (0, 100), 'angle': (.01, 3.141592653589793), 'blend': (0, 1), 'size': (.001, 100), 'size_y': (.001, 100)}

    def show_lighting(self):
        from tkinter import ttk
        if self.light_window is not None and self.light_window.winfo_exists():
            self.tabs.select(self.light_window)
            return
        self.light_window = ttk.Frame(self.tabs, padding=14)
        self.tabs.add(self.light_window, text='Lights')
        self.model_lights = ttk.Frame(self.light_window)
        self.model_lights.pack(fill='both', expand=True)
        self.gizmo_panel = GizmoPanel(self, self.model_lights)
        self.session_switch = ttk.Button(self.light_window, command=self.switch_lights, text='Edit saved session lights')
        self.session_mode = False
        if self.light_state and self.light_state['lights']:
            self.session_switch.pack(side='bottom', fill='x')
        if self.gizmo_data is not None:
            self.gizmo_panel.reflect(self.gizmo_data)

    def switch_lights(self):
        if not self.session_mode:
            if not self.light_state or not self.light_state['lights']:
                return
            self.gizmo_panel.flush_if_dirty()
            self.model_lights.pack_forget()
            if not hasattr(self, 'session_editor'):
                self.build_legacy_lights(self.light_window)
            self.session_editor.pack(fill='x')
            self.session_switch.configure(text='Back to model lights')
        else:
            self.cancel_light_update()
            self.session_editor.pack_forget()
            self.model_lights.pack(fill='both', expand=True)
            self.session_switch.configure(text='Edit saved session lights')
        self.session_mode = not self.session_mode

    def build_legacy_lights(self, system):
        import tkinter as tk
        from tkinter import ttk
        self.session_editor = f = ttk.Labelframe(system, text='Saved session lights', padding=10)
        f.pack(fill='x', pady=(4, 0))
        ttk.Label(f, text='Edit a light saved in this scene.', wraplength=480).pack(anchor='w', pady=(0, 6))
        self.light_choice = ttk.Combobox(f, values=[l['id'] for l in self.light_state['lights']], state='readonly')
        self.light_choice.pack(fill='x')
        self.light_choice.current(0)
        self.light_choice.bind('<<ComboboxSelected>>', lambda e: self.load_light())
        self.light_vars = {}
        self.light_widgets = {}
        for k, label in [('type', 'Type'), ('location', 'Position XYZ (m)'), ('color', 'Color RGB (0–1)'), ('energy', 'Energy'), ('radius', 'Radius (m)'), ('direction', 'Direction XYZ'), ('angle', 'Beam angle (°)'), ('blend', 'Spot blend'), ('size', 'Rectangle width (m)'), ('size_y', 'Rectangle height (m)')]:
            row = ttk.Frame(f)
            row.pack(fill='x', pady=2)
            ttk.Label(row, text=label).pack(side='left')
            v = tk.StringVar()
            self.light_vars[k] = v
            entry = ttk.Combobox(row, textvariable=v, state='readonly', values=('POINT', 'SPOT', 'AREA'), width=21) if k == 'type' else ttk.Entry(row, textvariable=v, width=24)
            entry.pack(side='right')
            self.light_widgets[k] = entry
            if k == 'type':
                entry.bind('<<ComboboxSelected>>', lambda e: self.light_lock())
        self.light_apply = ttk.Button(f, text='Apply light', command=self.apply_light)
        self.light_apply.pack(fill='x', pady=5)
        self.light_remove = ttk.Button(f, text='Remove light', command=self.remove_light)
        self.light_remove.pack(fill='x')
        self.light_status = tk.StringVar()
        ttk.Label(f, textvariable=self.light_status, wraplength=430).pack(anchor='w', pady=8)
        row = ttk.Frame(f)
        row.pack(fill='x', pady=4)
        for attr, label, action in [('place_button', 'Place Anchor', 'place_light'), ('detach_button', 'Detach Anchor', 'detach_anchor'), ('ies_button', 'Import IES…', 'import_ies'), ('ies_clear', 'Clear IES', 'clear_ies')]:
            b = ttk.Button(row, text=label, command=lambda a=action: self.viewport_request(a, self.light_id))
            b.pack(side='left', padx=(0, 4))
            setattr(self, attr, b)
        self.load_light()

    def update_lighting(self, q):
        if set(q) != {'lights', 'anchors', 'ies', 'revision'} or type(q['revision']) is not int or q['revision'] < 1 or (self.light_state and q['revision'] <= self.light_state['revision']):
            raise ValueError('Lighting revision')
        if not all(isinstance(q[k], list) for k in ('lights', 'anchors', 'ies')) or len(q['lights']) > 8:
            raise ValueError('Lighting state')
        ids = [l['id'] for l in q['lights']]
        if len(set(ids)) != len(ids) or not set(ids + q['anchors'] + q['ies']) <= set(self.LIGHT_IDS):
            raise ValueError('Light identity')
        for l in q['lights']:
            self.validate_light(l)
        old = self.light_state
        self.light_state = q
        self.light_last_requested = None
        if hasattr(self, 'session_switch'):
            if ids:
                self.session_switch.pack(side='bottom', fill='x')
            else:
                if self.session_mode:
                    self.switch_lights()
                self.session_switch.pack_forget()
        if hasattr(self, 'light_choice') and self.light_window is not None and self.light_window.winfo_exists():
            self.light_choice.configure(values=ids)
            if ids and self.light_choice.get() not in ids:
                self.light_choice.current(0)
            slot = self.light_choice.get()

            def selected(state):
                return (next((l for l in state['lights'] if l['id'] == slot), None), slot in state['anchors'], slot in state['ies'])

            if old is None or selected(old) != selected(q):
                if self.pending_light_slot != slot:
                    self.load_light()
                else:
                    self.current_light = selected(q)[0]
                    self.light_lock()
        self.b.send('light_ack', {'revision': q['revision']})

    def load_light(self):
        self.light_id = self.light_choice.get()
        q = self.light_state or {'lights': [], 'anchors': [], 'ies': []}
        self.current_light = next((l for l in q['lights'] if l['id'] == self.light_id), None)
        v = dict(type='POINT', location=[0, 0, 2], color=[1, 1, 1], energy=100, radius=.2, direction=[0, 0, -1], angle=.8, blend=.15, size=1, size_y=1)
        v.update(self.current_light or {})
        for k, var in self.light_vars.items():
            var.set(', '.join(map(str, v[k])) if isinstance(v[k], list) else (f'{math.degrees(v[k]):.3f}'.rstrip('0').rstrip('.') if k == 'angle' else str(v[k])))
        self.light_lock()
        self.light_status.set('Waiting for SketchUp.' if self.light_state is None else ('Position anchored. ' if self.light_id in q['anchors'] else '') + ('IES loaded. ' if self.light_id in q['ies'] else '') + ('Edits update the preview.' if self.current_light else 'Empty slot. Apply to create a light.'))

    def light_lock(self):
        q = self.light_state or {'anchors': []}
        kind = self.light_vars['type'].get()
        active = self.light_state is not None
        fields = {'POINT': {'radius'}, 'SPOT': {'radius', 'direction', 'angle', 'blend'}, 'AREA': {'direction', 'size', 'size_y'}}.get(kind, set()) | {'type', 'location', 'color', 'energy'}
        for k, w in self.light_widgets.items():
            w.configure(state=('readonly' if k == 'type' else 'normal') if active and k in fields and not (k == 'location' and self.light_id in q['anchors']) else 'disabled')
        self.light_apply.configure(state='normal' if active else 'disabled')
        self.light_remove.configure(state='normal' if active and self.current_light else 'disabled')
        self.place_button.configure(state='normal' if self.current_light and self.values.get('live') and self.values.get('camera') else 'disabled')
        self.detach_button.configure(state='normal' if self.light_id in q.get('anchors', []) and self.values.get('live') else 'disabled')
        self.ies_button.configure(state='normal' if self.current_light and self.current_light['type'] == 'SPOT' else 'disabled')
        self.ies_clear.configure(state='normal' if self.light_id in q.get('ies', []) else 'disabled')

    @classmethod
    def validate_light(cls, v):
        fields = {'POINT': {'radius'}, 'SPOT': {'radius', 'direction', 'angle', 'blend'}, 'AREA': {'direction', 'size', 'size_y'}}.get(v.get('type'))
        if fields is None or set(v) != fields | {'id', 'type', 'location', 'color', 'energy'} or v['id'] not in cls.LIGHT_IDS:
            raise ValueError('Light fields')

        def num(x, a, b):
            return type(x) in (int, float) and a <= x <= b

        for k, (a, b) in cls.LIGHT_RANGES.items():
            if k in v and not num(v[k], a, b):
                raise ValueError(k)
        for k, a, b in [('location', -10000, 10000), ('color', 0, 1), ('direction', -1, 1)]:
            if k in v and (not isinstance(v[k], list) or len(v[k]) != 3 or not all(num(x, a, b) for x in v[k])):
                raise ValueError(k)
        if 'direction' in v and math.hypot(*v['direction']) < 1e-8:
            raise ValueError('Zero direction')

    def cancel_light_update(self):
        if self.light_timer is not None:
            self.root.after_cancel(self.light_timer)
        self.light_timer = None
        self.pending_light_slot = None

    def queue_light_update(self):
        self.cancel_light_update()
        if self.current_light is None:
            return
        slot = self.light_id
        self.pending_light_slot = slot
        self.light_timer = self.root.after(400, lambda: self.flush_light_update(slot))

    def flush_light_update(self, slot):
        self.light_timer = None
        self.pending_light_slot = None
        if not self.closed and slot == self.light_id and self.current_light:
            self.apply_light()

    def apply_light(self):
        self.cancel_light_update()
        if self.light_state is None:
            return
        try:
            kind = self.light_vars['type'].get()
            fields = {'POINT': ['radius'], 'SPOT': ['radius', 'direction', 'angle', 'blend'], 'AREA': ['direction', 'size', 'size_y']}[kind]
            v = {'id': self.light_id, 'type': kind}
            for k in ['location', 'color', 'energy'] + fields:
                raw = self.light_vars[k].get()
                v[k] = [float(x.strip()) for x in raw.split(',')] if k in ('location', 'color', 'direction') else float(raw)
            if 'angle' in v:
                old = (self.current_light or {}).get('angle')
                v['angle'] = old if old is not None and round(math.degrees(old), 3) == v['angle'] else math.radians(v['angle'])
            if self.current_light and self.light_id in self.light_state['anchors']:
                v['location'] = self.current_light['location'][:]
            self.validate_light(v)
            if v == self.current_light or v == self.light_last_requested:
                return
            self.b.send('control', {'field': 'light', 'value': v})
            self.light_last_requested = v
            self.light_status.set('Sent to SketchUp; awaiting host reflection.')
        except (ValueError, KeyError):
            self.light_status.set('Invalid light value; nothing sent.')

    def remove_light(self):
        self.cancel_light_update()
        self.light_last_requested = None
        if self.current_light:
            self.b.send('control', {'field': 'light_remove', 'value': self.light_id})
            self.light_status.set('Remove requested.')

    def toggle_pick(self):
        if getattr(self, 'material_pick_pending', False):
            self.b.send('viewport_action', {'action': 'cancel_material_pick'})
            self.pick_status.set('Cancelling…')
        else:
            self.viewport_request('pick_material')

    def pick_controls(self):
        if not hasattr(self, 'pick_button'):
            return
        pending = getattr(self, 'material_pick_pending', False)
        enabled = bool(self.settings_synced and self.values.get('live'))
        self.pick_button.configure(text='Cancel pick' if pending else 'Pick in SketchUp', state='normal' if pending or enabled else 'disabled')
        self.selected_face.configure(state='normal' if enabled and not pending else 'disabled')
        if not enabled and not pending:
            self.pick_status.set('Enable Live Sync in Profil to pick materials.')
        elif self.pick_status.get().startswith('Enable Live Sync'):
            self.pick_status.set('Click Pick in SketchUp, then click a face in the model.')

    def viewport_request(self, action, slot=None):
        p = {'action': action}
        if slot is not None:
            p['slot'] = slot
        if action in ('pick_material', 'pick_selected_face'):
            self.cancel_material_update()
            self.material_request = None
            self.material_pick_pending = True
            self.pick_controls()
            if hasattr(self, 'mat_widgets'):
                self.lock_material()
        self.b.send('viewport_action', p)
        target = self.pick_status if action in ('pick_material', 'pick_selected_face') else self.light_status
        target.set('Waiting for SketchUp…')

    def receive_viewport(self, q):
        pick = q['pick']
        self.viewport_message = str(q['message'])
        self.material_pick_pending = q.get('pending', False) is True
        self.pick_controls()
        if self.material_pick_pending:
            self.cancel_material_update()
            self.material_request = None
            self.material_pick = None
        if hasattr(self, 'mat_widgets'):
            self.lock_material()
        if hasattr(self, 'pick_status'):
            self.pick_status.set(self.viewport_message)
        if hasattr(self, 'light_status') and not self.viewport_message.startswith('Render group'):
            if self.viewport_message:
                self.light_status.set(self.viewport_message)
        if pick and pick['serial'] > self.pick_serial:
            self.cancel_material_update()
            self.material_request = None
            self.material_loaded = None
            self.pick_serial = pick['serial']
            self.material_id = pick['id']
            self.material_pick = pick
            if hasattr(self, 'pick_status'):
                self.pick_status.set('Selected: ' + (pick.get('name') or 'Default material'))
            if getattr(self, 'settings', None) is not None and self.settings.winfo_exists():
                self.tabs.select(self.material_window)
            if hasattr(self, 'mat_choice'):
                self.refresh_materials()

    def show_scenes(self):
        import tkinter as tk
        from tkinter import ttk
        if self.scene_window is not None and self.scene_window.winfo_exists():
            self.tabs.select(self.scene_window)
            return
        w = ttk.Frame(self.tabs)
        self.scene_window = w
        self.tabs.add(w, text='Render')
        f = ttk.Frame(w, padding=14)
        f.pack(fill='both', expand=True)

        ttk.Label(f, text='SKETCHUP SCENES', font=('Segoe UI', 12, 'bold')).pack(anchor='w')
        self.scene_choice = tk.StringVar()
        self.scene_combo = ttk.Combobox(f, textvariable=self.scene_choice, state='readonly')
        self.scene_combo.pack(fill='x', pady=5)
        self.scene_combo.bind('<<ComboboxSelected>>', lambda e: self.scene_buttons_refresh())
        self.scene_buttons = {}
        row = ttk.Frame(f)
        row.pack(fill='x')
        for field, label in [('scene_select', 'Select Scene'), ('scene_profile_save', 'Save Scene Profile')]:
            b = ttk.Button(row, text=label, command=lambda k=field: self.scene_submit(k))
            b.pack(side='left', padx=2)
            self.scene_buttons[field] = b

        ttk.Label(f, text='RENDER QUEUE', font=('Segoe UI', 12, 'bold')).pack(anchor='w', pady=(14, 4))
        panel = ttk.Frame(f)
        panel.pack(fill='both', expand=True)
        self.scene_queue = tk.Listbox(panel, height=8, width=32, exportselection=False, activestyle='none')
        self.scene_queue.pack(side='left', fill='both', expand=True)
        scroll = ttk.Scrollbar(panel, command=self.scene_queue.yview)
        scroll.pack(side='left', fill='y')
        self.scene_queue.configure(yscrollcommand=scroll.set)
        viewer = ttk.Frame(panel)
        viewer.pack(side='right', fill='both', padx=(8, 0))
        self.batch_canvas = tk.Canvas(viewer, width=250, height=120, bg='#1b2632', highlightthickness=0)
        self.batch_canvas.pack(fill='both', expand=True)
        self.batch_title = tk.StringVar()
        ttk.Label(viewer, textvariable=self.batch_title).pack(pady=3)
        ttk.Button(viewer, text='Show current preview', command=self.batch_live).pack(fill='x')
        self.thumbs = {}
        self.pending_thumb = None
        self.scene_queue.bind('<<ListboxSelect>>', lambda _: self.on_queue_select())
        self.batch_canvas.bind('<Configure>', lambda _: self.draw_batch())

        # Per-scene Profile assignment (NO global Render Profile box in Render tab)
        prow = ttk.Frame(f)
        prow.pack(fill='x', pady=(8, 2))
        ttk.Label(prow, text='Selected scene profile:').pack(side='left')
        self.row_profile_var = tk.StringVar(value='(Scene Default)')
        self.row_profile_combo = ttk.Combobox(
            prow, textvariable=self.row_profile_var,
            values=['(Scene Default)'] + list(self.values.get('shared_names', [])),
            state='readonly', width=22,
        )
        self.row_profile_combo.pack(side='left', padx=6)
        self.row_profile_apply = ttk.Button(prow, text='Assign Profile', command=self.assign_row_profile, state='disabled')
        self.row_profile_apply.pack(side='left')

        for controls in [
            [('batch_add', '+ Add Current View'), ('batch_clear', 'Clear'), ('batch_start', 'Render Batch')],
            [('batch_pause', 'Pause'), ('batch_resume', 'Resume'), ('batch_retry', 'Retry Failed')],
        ]:
            row = ttk.Frame(f)
            row.pack(fill='x', pady=3)
            for field, label in controls:
                b = ttk.Button(row, text=label, command=lambda k=field: self.scene_submit(k))
                b.pack(side='left', padx=2)
                self.scene_buttons[field] = b
        row = ttk.Frame(f)
        row.pack(fill='x', pady=(2, 4))
        self.batch_recover_button = ttk.Button(row, text='Recover Batch…', command=lambda: self.batch_dialog('batch_recover'))
        self.batch_recover_button.pack(side='left', padx=2)
        self.batch_export_button = ttk.Button(row, text='Export Completed PNGs…', command=lambda: self.batch_dialog('batch_export'))
        self.batch_export_button.pack(side='left', padx=2)
        self.scene_status = tk.StringVar(value='Waiting for SketchUp')
        ttk.Label(f, textvariable=self.scene_status, wraplength=540).pack(anchor='w', pady=6)
        self.refresh_scenes()

    def on_queue_select(self):
        self.draw_batch()
        sel = self.scene_queue.curselection()
        items = (self.scene_data or {}).get('queued', [])
        if sel and sel[0] < len(items):
            pname = items[sel[0]].get('profile_name') or '(Scene Default)'
            self.row_profile_var.set(pname)
            idle = (self.scene_data or {}).get('batch_state') == 'idle'
            self.row_profile_apply.configure(state='normal' if idle else 'disabled')
        else:
            self.row_profile_apply.configure(state='disabled')

    def assign_row_profile(self):
        sel = self.scene_queue.curselection()
        items = (self.scene_data or {}).get('queued', [])
        if not sel or sel[0] >= len(items) or not self.scene_data:
            return
        vid = items[sel[0]]['id']
        pname = self.row_profile_var.get()
        if pname == '(Scene Default)':
            pname = ''
        self.b.send('scene_control', {
            'field': 'scene_set_profile',
            'value': {'id': vid, 'name': pname},
            'revision': self.scene_data['revision'],
        })
        self.scene_pending = True
        self.scene_status.set('Updating scene profile…')
        self.scene_buttons_refresh()

    def batch_live(self):
        self.scene_queue.selection_clear(0, 'end')
        self.draw_batch()
        if hasattr(self, 'row_profile_apply'):
            self.row_profile_apply.configure(state='disabled')

    def draw_batch(self):
        if not hasattr(self, 'batch_canvas'):
            return
        from PIL import ImageTk
        c = self.batch_canvas
        w = max(1, c.winfo_width())
        h = max(1, c.winfo_height())
        c.delete('all')
        selected = self.scene_queue.curselection()
        items = (self.scene_data or {}).get('queued', [])
        if selected and selected[0] < len(items):
            key = items[selected[0]]['id']
            im = self.thumbs.get(key)
            self.batch_title.set(key + ' · Preview at add')
        else:
            im = self.image
            self.batch_title.set('Latest preview frame')
        if im is None:
            c.create_text(w // 2, h // 2, text='No saved preview' if selected else 'Waiting for preview', fill='white')
            return
        ratio = min(w / im.width, h / im.height)
        self.batch_photo = ImageTk.PhotoImage(im.resize((max(1, int(im.width * ratio)), max(1, int(im.height * ratio))), Image.Resampling.BILINEAR))
        c.create_image(w // 2, h // 2, image=self.batch_photo)

    def update_scenes(self, q):
        if set(q) != {'scenes', 'total', 'selected_scene', 'camera', 'live', 'batch_state', 'queued', 'jobs', 'error', 'revision'} or type(q['revision']) is not int or q['revision'] <= 0 or (self.scene_data and q['revision'] <= self.scene_data['revision']):
            raise ValueError('Scene state revision')
        if not isinstance(q['scenes'], list) or len(q['scenes']) > 256 or type(q['total']) is not int or q['total'] < len(q['scenes']) or len(q['queued']) > 16 or len(q['jobs']) > 16:
            raise ValueError('Scene state limits')
        if any(not re.fullmatch(r'[0-9]{1,20}', s['id']) or not isinstance(s['name'], str) for s in q['scenes']) or len({s['id'] for s in q['scenes']}) != len(q['scenes']):
            raise ValueError('Scene identity')
        if hasattr(self, 'thumbs'):
            ids = [x['id'] for x in q['queued']]
            self.thumbs = {k: v for k, v in self.thumbs.items() if k in ids}
            if self.pending_thumb is not None:
                old, im = self.pending_thumb
                if ids[:-1] == old and len(ids) == len(old) + 1:
                    self.thumbs[ids[-1]] = im
                    self.pending_thumb = None
                elif ids != old:
                    self.pending_thumb = None
        self.scene_data = q
        self.refresh_scenes()
        self.b.send('scene_ack', {'revision': q['revision']})

    def refresh_scenes(self):
        if self.scene_window is None or not self.scene_window.winfo_exists():
            return
        q = self.scene_data
        if q:
            labels = [s['name'] + ' [' + s['id'] + ']' for s in q['scenes']]
            old = self.scene_choice.get()
            self.scene_combo.configure(values=labels)
            selected = next((label for label, s in zip(labels, q['scenes']) if s['id'] == q['selected_scene']), '')
            self.scene_choice.set(old if old in labels else selected)
            selected_index = self.scene_queue.curselection() if hasattr(self, 'batch_canvas') else ()
            self.scene_queue.delete(0, 'end')
            jobs = {j['id']: j['state'] for j in q['jobs']}
            for x in q['queued']:
                size = x.get('render_size')
                edge = x.get('output_edge')
                pname = x.get('profile_name')
                ptag = f' [{pname}]' if pname else ''
                ch_tag = ' +CH' if x.get('export_channels') else ''
                if size:
                    try:
                        w, h = validate_output_size(size)
                        dimensions = f' | {w}×{h} px'
                    except ValueError:
                        dimensions = ''
                else:
                    dimensions = f' | long edge {edge} px' if type(edge) is int and edge in VALID_EDGES else ''
                self.scene_queue.insert('end', x['label'] + ptag + dimensions + ch_tag + ' | ' + jobs.get(x['id'], 'queued'))
            if selected_index and selected_index[0] < len(q['queued']):
                self.scene_queue.selection_set(selected_index[0])
            self.on_queue_select()
            self.scene_status.set(q['batch_state'].upper() + f" | {len(q['queued'])}/16 views | {len(q['scenes'])}/{q['total']} scenes" + (' | ' + q['error'] if q['error'] else ''))
        self.scene_buttons_refresh()

    def scene_selected(self):
        if not self.scene_data or self.scene_combo.current() < 0:
            return None
        return self.scene_data['scenes'][self.scene_combo.current()]['id']

    def scene_buttons_refresh(self):
        q = self.scene_data
        enabled = set()
        if q and not self.scene_pending:
            st = q['batch_state']
            idle = st == 'idle'
            sel = self.scene_selected()
            if st in ('idle', 'complete') and sel:
                if q['camera']:
                    enabled.add('scene_select')
                if sel == q['selected_scene']:
                    enabled.add('scene_profile_save')
            if idle and q['live'] and q['camera'] and len(q['queued']) < 16:
                enabled.add('batch_add')
            if st in ('idle', 'complete') and q['queued']:
                enabled.add('batch_clear')
            if idle and q['queued']:
                enabled.add('batch_start')
            if st in ('pending', 'running'):
                enabled.add('batch_pause')
            if st == 'paused':
                enabled.add('batch_resume')
            if st == 'failed':
                enabled.add('batch_retry')
        for k, b in self.scene_buttons.items():
            b.configure(state='normal' if k in enabled else 'disabled')
        self.batch_recover_button.configure(state='normal' if q and q['batch_state'] == 'idle' and not q['queued'] else 'disabled')
        self.batch_export_button.configure(state='normal' if q and q['batch_state'] == 'complete' else 'disabled')

    def scene_submit(self, field):
        if not self.scene_data or self.scene_pending or str(self.scene_buttons[field]['state']) == 'disabled':
            return
        v = self.scene_selected() if field.startswith('scene_') else True
        if field == 'scene_profile_save':
            from tkinter import messagebox
            if not messagebox.askyesno('Save profile', 'Save the current NEXA profile to the selected SketchUp scene?', parent=self.scene_window):
                return
        if field == 'batch_add' and self.image is not None:
            thumb = self.image.copy()
            thumb.thumbnail((420, 320))
            self.pending_thumb = ([x['id'] for x in self.scene_data['queued']], thumb)
        elif field in ('scene_select', 'batch_clear'):
            self.pending_thumb = None
            self.batch_live()
        self.b.send('scene_control', {'field': field, 'value': v, 'revision': self.scene_data['revision']})
        self.scene_pending = True
        self.scene_status.set('Waiting for SketchUp')
        self.scene_buttons_refresh()

    def submit_shared(self, action):
        name = self.shared_combo.get()
        if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9 _-]{0,31}', name):
            self.shared_status.set('Enter a 1–32 character name (letters, numbers, spaces, _ or -).')
            return
        self.advanced(action, name=name)

    def batch_dialog(self, action):
        self.b.send('viewport_action', {'action': action})
        self.scene_status.set('Waiting for SketchUp…')

    def capture_request(self):
        self.b.send('capture')

    def image_scale(self):
        if self.image is None:
            return 1.
        return self.zoom if self.zoom is not None else min(self.viewport.winfo_width() / self.image.width, self.viewport.winfo_height() / self.image.height)

    def fit_image(self):
        self.zoom = None
        self.offset = [0., 0.]
        self.redraw()

    def actual_image(self):
        self.zoom = 1.
        self.offset = [0., 0.]
        self.redraw()

    def zoom_at(self, x, y, factor):
        if self.image is None:
            return
        old = self.image_scale()
        new = max(.05, min(8., old * factor))
        cx = self.viewport.winfo_width() / 2
        cy = self.viewport.winfo_height() / 2
        self.offset = [x - cx - (x - cx - self.offset[0]) * new / old, y - cy - (y - cy - self.offset[1]) * new / old]
        self.zoom = new
        self.redraw()

    def pan_image(self, e):
        if self.drag is None:
            return
        self.offset[0] += e.x - self.drag[0]
        self.offset[1] += e.y - self.drag[1]
        self.drag = (e.x, e.y)
        self.redraw()

    def redraw(self):
        from PIL import ImageTk
        if self.image is None:
            return
        w, h = self.viewport.winfo_width(), self.viewport.winfo_height()
        if min(w, h) < 2:
            return
        z = self.image_scale()
        iw, ih = self.image.size
        if hasattr(self, 'frame_status'):
            d = math.gcd(iw, ih)
            self.frame_status.set(f'{iw} × {ih} px | {iw // d}:{ih // d} | {z:.0%}' + (' Fit' if self.zoom is None else ''))
        left = w / 2 + self.offset[0] - iw * z / 2
        top = h / 2 + self.offset[1] - ih * z / 2
        x0 = max(0, int(left))
        y0 = max(0, int(top))
        x1 = min(w, int(left + iw * z))
        y1 = min(h, int(top + ih * z))
        self.viewport.delete('all')
        if x1 <= x0 or y1 <= y0:
            return
        box = (max(0, (x0 - left) / z), max(0, (y0 - top) / z), min(iw, (x1 - left) / z), min(ih, (y1 - top) / z))
        im = self.image.resize((x1 - x0, y1 - y0), Image.Resampling.LANCZOS, box=box)
        self.photo = ImageTk.PhotoImage(im)
        self.viewport.create_image(x0, y0, anchor='nw', image=self.photo)

    def receive(self, d):
        k, q = d['kind'], d['data']
        if k == 'frame':
            if self.pending or q['seq'] <= self.last_seq:
                raise ValueError('Frame order')
            im = self.b.decode(q)
            self.pending = (q, im)
            self.b.send('frame_ready', {**{x: q[x] for x in ('seq', 'revision', 'sha256', 'width', 'height')}, 'ok': True})
        elif k in ('commit', 'discard'):
            if not self.pending or self.pending[0]['seq'] != q['seq']:
                raise ValueError('Commit identity')
            meta, im = self.pending
            self.pending = None
            self.last_seq = q['seq']
            if k == 'commit':
                self.image = im
                self.frame_meta = meta
                self.redraw()
                self.refresh_device()
                self.draw_batch()
                self.capture.configure(state='normal')
                self.status.set(f"{meta.get('compute', {}).get('backend', 'Unknown')} | Draft | Revision {meta['revision']}")
                self.b.send('frame_committed', {'seq': q['seq'], 'ok': True})
        elif k == 'modes':
            self.update_settings(q)
            self.modes.set(('Live Sync Active' if q['live'] else 'Live Sync Paused') + ' | ' + ('Camera Sync Active' if q['camera'] else 'Camera Sync Paused'))
        elif k == 'material_state':
            self.update_materials(q)
        elif k == 'material_notice':
            self.material_request = None
            if hasattr(self, 'mat_status'):
                self.mat_status.set(q['message'])
        elif k == 'viewport_state':
            self.receive_viewport(q)
        elif k == 'viewport_notice':
            if q['action'] in ('output_dimensions', 'output_safe_frame', 'export_channels', 'depth_range'):
                if self.output_panel is not None:
                    self.output_panel.reflect(self.values)
                    self.output_panel.status.set(q['message'])
                return
            if q['action'].startswith(('hdr_', 'preset_', 'shared_')):
                self.modal_until = 0
                target = getattr(self, 'shared_status' if q['action'].startswith('shared_') else 'advanced_status', None)
                if target is not None and q['message']:
                    target.set(q['message'])
                return
            if q['action'] in ('batch_recover', 'batch_export'):
                self.modal_until = 0
                if hasattr(self, 'scene_status'):
                    self.scene_status.set(q['message'] or 'SketchUp closed the folder chooser.')
                return
            if q['action'] == 'import_ies':
                self.modal_until = 0
                if hasattr(self, 'light_status'):
                    self.light_status.set(q['message'] or 'IES chooser closed.')
            elif q['message']:
                if q['action'] in ('pick_material', 'pick_selected_face', 'cancel_material_pick'):
                    self.material_pick_pending = False
                    self.pick_controls()
                    if hasattr(self, 'mat_widgets'):
                        self.lock_material()
                target = getattr(self, 'pick_status' if q['action'] in ('pick_material', 'pick_selected_face', 'cancel_material_pick') else 'light_status', None)
                if target is not None:
                    target.set(q['message'])
        elif k == 'light_state':
            self.update_lighting(q)
        elif k == 'gizmo_state':
            last = (self.gizmo_data or {}).get('selected')
            self.gizmo_data = q
            if self.gizmo_panel is not None:
                self.gizmo_panel.reflect(q)
                if q.get('selected') and last != q['selected'] and self.settings.winfo_viewable():
                    if self.session_mode:
                        self.switch_lights()
                    self.tabs.select(self.light_window)
        elif k == 'gizmo_notice':
            self.modal_until = 0
            if self.gizmo_panel is not None:
                self.gizmo_panel.notice(q)
        elif k == 'scene_state':
            self.update_scenes(q)
        elif k == 'scene_notice':
            self.scene_pending = False
            if not q.get('ok'):
                self.pending_thumb = None
            if self.scene_window is not None and self.scene_window.winfo_exists():
                self.refresh_scenes()
                self.scene_status.set(str(q['message']))
        elif k == 'heartbeat':
            pass
        elif k == 'capture_done':
            self.modal_until = 0
            if isinstance(q, dict) and q.get('message'):
                self.status.set(str(q['message'])[:300])
        elif k == 'stop':
            self.reason = 'host'
            self.close(False)
        else:
            raise ValueError('Unknown host message')

    def poll(self):
        if self.closed:
            return
        try:
            for _ in range(16):
                d = self.b.next()
                if d is None:
                    break
                self.last_host = time.monotonic()
                self.receive(d)
                self.b.acknowledge(d)
                if self.closed:
                    return
            now = time.monotonic()
            if now - self.last_host > 30 and now > self.modal_until:
                raise TimeoutError('SketchUp connection lost')
            if now - self.last_beat > 2:
                self.b.send('heartbeat')
                self.last_beat = now
            self.root.after(50, self.poll)
        except Exception as e:
            self.failure = type(e).__name__ + ': ' + str(e)
            print(self.failure, file=sys.stderr, flush=True)
            self.close()

    def close(self, notify=True):
        if self.closed:
            return
        self.closed = True
        if notify:
            try:
                self.b.send('close')
            except Exception:
                pass
        self.root.destroy()


def main():
    if len(sys.argv) < 3:
        raise SystemExit('Launch from SketchUp using the NEXA menu.')
    bridge = Bridge(sys.argv[1], sys.argv[2])
    force_tk = '--tk' in sys.argv[3:]
    html_path = Path(_ENGINE_DIR) / 'web_ui' / 'index.html'
    app = None
    if not force_tk and html_path.is_file():
        try:
            import webview  # noqa: F401
            from web_host_r69 import WebPreviewHost
            app = WebPreviewHost(bridge, html_path)
            app.run()
        except ImportError:
            print('pywebview not installed; falling back to Tkinter UI.', file=sys.stderr, flush=True)
            app = None
    if app is None:
        import tkinter as tk
        root = tk.Tk()
        app = Preview(bridge, root)
        root.mainloop()
    p = bridge.folder / 'app-stopped.json'
    with p.open('x', encoding='utf-8') as f:
        json.dump({'token': bridge.token, 'reason': app.reason, 'error': app.failure, 'last_seq': app.last_seq}, f)
    if app.failure:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
