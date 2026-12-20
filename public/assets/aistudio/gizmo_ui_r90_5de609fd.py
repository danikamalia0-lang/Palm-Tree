"""Editor for model-scoped gizmos; session legacy lights remain in Legacy tools."""
import math

def kelvin_rgb(k):
    k=max(1000,min(12000,int(k)))/100
    clamp=lambda n:max(0,min(255,n))/255
    return [clamp(255 if k<=66 else 329.698727446*(k-60)**-.1332047592),
            clamp(99.4708025861*math.log(k)-161.1195681661 if k<=66 else 288.1221695283*(k-60)**-.0755148492),
            clamp(255 if k>=66 else (0 if k<=19 else 138.5177312231*math.log(k-10)-305.044792731))]
RANGES={'energy':(0,100000), 'radius':(0,100), 'angle':(math.degrees(.01),180), 'blend':(0,1), 'size':(.001,100), 'size_y':(.001,100)}

class GizmoPanel:
    def __init__(self, owner, frame):
        import tkinter as tk
        from tkinter import ttk
        self.owner=owner; self.root=frame; self.state={'rows':[],'total':0,'limit':64,'limited':False}
        self.timer=None;self.loading=False;self.current=None;self.last=None
        self.viewport_selection=None
        self.status=tk.StringVar(value='Waiting for SketchUp.')
        self.color=[1.,1.,1.]
        ttk.Label(frame,text='LIGHTING',font=('Segoe UI',13,'bold')).pack(anchor='w')
        ttk.Label(frame,text='Choose a light, then click in the SketchUp viewport.').pack(anchor='w',pady=(2,6))
        bar=ttk.Frame(frame);bar.pack(fill='x')
        self.add=[]
        for kind,title in [('POINT','Point'),('SPOT','Spot'),('AREA','Rect')]:
            button=ttk.Button(bar,text=title,command=lambda k=kind:self.place(k));button.pack(side='left',padx=(0,4));self.add.append(button)
        self.combo=ttk.Combobox(frame,state='readonly');self.combo.pack(fill='x',pady=(10,4))
        self.combo.bind('<<ComboboxSelected>>',lambda e:self.load())
        self.name=tk.StringVar();self.enabled=tk.BooleanVar();self.show_gizmo=tk.BooleanVar()
        editor=ttk.Frame(frame);editor.pack(fill='x',pady=3)
        ttk.Label(editor,text='Name').pack(side='left')
        self.name_entry=ttk.Entry(editor,textvariable=self.name);self.name_entry.pack(side='left',fill='x',expand=True,padx=6)
        self.enable_check=ttk.Checkbutton(editor,text='Enabled',variable=self.enabled,command=self.schedule);self.enable_check.pack(side='left')
        self.show_check=ttk.Checkbutton(editor,text='Show Light Gizmo',variable=self.show_gizmo,command=self.schedule);self.show_check.pack(side='left',padx=6)
        self.name.trace_add('write',lambda *_:self.schedule())
        self.context=tk.StringVar()
        ttk.Label(frame,textvariable=self.context,wraplength=440).pack(anchor='w',pady=(0,6))
        self.vars={};self.rows={};self.entries={};self.sliders={}
        names={'energy':'Power (W)','radius':'Radius (m)','angle':'Beam angle (°)','blend':'Edge blend','size':'Width (m)','size_y':'Height (m)'}
        for field,(lo,hi) in RANGES.items():
            row=ttk.Frame(frame);self.rows[field]=row
            ttk.Label(row,text=names[field],width=16).pack(side='left')
            var=tk.StringVar();self.vars[field]=var
            entry=ttk.Entry(row,textvariable=var,width=9);entry.pack(side='right')
            entry.bind('<Return>',lambda e:self.flush())
            entry.bind('<FocusOut>',lambda e:self.flush_if_dirty())
            var.trace_add('write',lambda *_:self.schedule())
            ceiling=min(hi,2000 if field=='energy' else 10 if field in ('radius','size','size_y') else hi)
            scale=ttk.Scale(row,from_=lo,to=ceiling,command=lambda n,k=field:self.slider(k,n))
            scale.pack(side='right',fill='x',expand=True,padx=8)
            self.entries[field]=entry;self.sliders[field]=scale
        colorrow=ttk.Frame(frame);colorrow.pack(fill='x',pady=5)
        self.color_button=ttk.Button(colorrow,text='Color Picker',command=self.pick_color);self.color_button.pack(side='left')
        self.temperature=tk.StringVar(value='6500');self.kelvin=None
        ttk.Label(colorrow,text='Kelvin').pack(side='left',padx=(12,4))
        self.temp_entry=ttk.Spinbox(colorrow,from_=1000,to=12000,increment=100,textvariable=self.temperature,width=7)
        self.temp_entry.pack(side='right')
        self.temp_entry.bind('<Return>',lambda _: self.temperature_apply())
        self.temp_entry.bind('<FocusOut>',lambda _: self.temperature_if_edited())
        self.temp_entry.configure(command=self.temperature_apply)
        self.temp_scale=ttk.Scale(colorrow,from_=1000,to=12000,command=self.temperature_slider)
        self.temp_scale.pack(side='left',fill='x',expand=True,padx=6)
        self.temp_button=ttk.Button(colorrow,text='Apply Kelvin',command=self.temperature_apply);self.temp_button.pack(side='right',padx=4)
        self.profile=ttk.LabelFrame(frame,text='IES Profile',padding=8)
        self.profile_text=tk.StringVar()
        ttk.Label(self.profile,textvariable=self.profile_text).pack(side='left')
        self.clear_profile=ttk.Button(self.profile,text='Remove',command=lambda:self.profile_action('remove_ies'))
        self.clear_profile.pack(side='right')
        self.replace_ies_button=ttk.Button(self.profile,command=lambda:self.profile_action('replace_ies'))
        self.replace_ies_button.pack(side='right',padx=6)
        commands=ttk.Frame(frame);commands.pack(fill='x',pady=(8,4))
        self.remove=ttk.Button(commands,text='Delete selected light',command=self.remove_selected);self.remove.pack(side='left')
        ttk.Label(frame,text='Move, rotate, duplicate or Make Unique in SketchUp.').pack(anchor='w')
        ttk.Label(frame,textvariable=self.status,wraplength=445).pack(anchor='w',pady=5)
        self.load()
    def cancel(self):
        if self.timer is not None:self.root.after_cancel(self.timer)
        self.timer=None
    def load(self):
        self.cancel()
        i=self.combo.current();self.current=self.state['rows'][i] if 0<=i<len(self.state['rows']) else None
        self.loading=True
        p=self.current['properties'] if self.current else {}
        self.color=list(p.get('color',[1.,1.,1.]))
        editor=self.current['editor'] if self.current else {}
        self.name.set(editor.get('name',''));self.enabled.set(editor.get('enabled',False));self.show_gizmo.set(editor.get('show_gizmo',False))
        self.kelvin=editor.get('kelvin');value=self.kelvin or 6500
        self.temp_scale.set(value);self.temperature.set(str(value));self.last_temp_value=str(value)
        # Repack the small field stack in type order, before the color row.
        marker=self.color_button.master;self.original_text={}
        for k,row in self.rows.items():
            row.pack_forget()
            if k not in p:continue
            value=math.degrees(p[k]) if k=='angle' else p[k]
            self.original_text[k]=f'{value:.3f}'.rstrip('0').rstrip('.')
            self.vars[k].set(self.original_text[k]);self.sliders[k].set(value)
            row.pack(fill='x',pady=2,before=marker)
        self.loading=False;self.last=None;self.lock()
    def profile_action(self,action):
        if not self.current or not self.current['editable_here'] or self.current['properties']['type']!='SPOT':return
        if action=='remove_ies' and not self.current['ies']:return
        self.flush_if_dirty()
        self.owner.b.send('gizmo_action',{'action':action,'id':self.current['id']})
        self.status.set('Waiting for file selection.' if action=='replace_ies' else 'Removing profile…')

    def lock(self):
        editable=bool(self.current and self.current['editable_here'])
        spot=bool(self.current and self.current['properties']['type']=='SPOT')
        active=spot and self.current['ies']
        if spot:
            self.profile.pack(fill='x',pady=6,before=self.remove.master)
            self.profile_text.set('Profile active  ·  Beam controlled by IES' if active else 'Default spot beam')
            self.replace_ies_button.configure(text='Replace…' if active else 'Import…',state='normal' if editable else 'disabled')
            self.clear_profile.configure(state='normal' if editable and active else 'disabled')
        else:self.profile.pack_forget()
        for b in [*self.entries.values(),*self.sliders.values(),self.color_button,self.temp_entry,self.temp_scale,self.temp_button,self.remove,self.name_entry,self.enable_check,self.show_check]:
            b.configure(state='normal' if editable else 'disabled')
        if active:
            for k in ('angle','blend'):
                self.entries[k].configure(state='disabled')
                self.sliders[k].configure(state='disabled')
        allow=(self.state['total']<self.state['limit'] and not self.state['limited'])
        for b in self.add:b.configure(state='normal' if allow else 'disabled')
        swatch='#'+''.join(f'{round(x*255):02X}' for x in self.color)
        self.context.set(f"{self.state['total']} / {self.state['limit']} render lights" + (' | scan/limit reached' if self.state['limited'] else '') +
                         (f" | {swatch}" if editable else ' | enter its containing component to edit' if self.current else ''))
    def reflect(self,state):
        if set(state)!={'rows','selected','limit','total','limited'} or state['limit']!=64 or not isinstance(state['rows'],list) or len(state['rows'])>64:
            raise ValueError('Invalid R90 light state')
        old=self.current;prev=old['id'] if old else None
        picked=state['selected']
        if picked and picked!=self.viewport_selection:
            self.flush_if_dirty();prev=picked
        self.viewport_selection=picked;self.state=state
        self.combo.configure(values=[f"{i+1}. {r['editor']['name']} · {'Spot + IES' if r['ies'] else r['properties']['type']} [{r['id'][-8:]}]" for i,r in enumerate(state['rows'])])
        if not state['rows']:self.combo.set('')
        else:self.combo.current(next((i for i,r in enumerate(state['rows']) if r['id']==prev),0))
        i=self.combo.current();new=state['rows'][i] if i>=0 else None
        if old!=new:
            if self.timer is not None and old and new and old['id']==new['id'] and new['editable_here']:
                self.current=new;self.lock()
            else:self.load()
        else:self.lock()
    def place(self,kind):
        self.flush_if_dirty()
        self.owner.b.send('gizmo_action',{'action':'place','kind':kind});self.status.set('Waiting for SketchUp…')
    def slider(self,k,v):
        if not self.loading:self.vars[k].set(f'{float(v):.3f}'.rstrip('0').rstrip('.'))
    def pick_color(self):
        from tkinter import colorchooser
        rgb,_=colorchooser.askcolor(parent=self.root,initialcolor='#'+''.join(f'{round(x*255):02x}' for x in self.color))
        if rgb:
            self.color=[x/255 for x in rgb];self.kelvin=None;self.lock();self.schedule()
    def temperature_slider(self,v):
        if self.loading:return
        self.temperature.set(str(round(float(v)/25)*25));self.temperature_apply(slider=True)
    def temperature_if_edited(self):
        if not self.loading and self.temperature.get()!=self.last_temp_value:self.temperature_apply()
    def temperature_apply(self,slider=False):
        if self.loading or not self.current or not self.current['editable_here']:return
        try:
            n=int(self.temperature.get())
            if not 1000<=n<=12000:raise ValueError
        except ValueError:self.status.set('Enter Kelvin between 1000 and 12000.');return
        self.kelvin=n;self.last_temp_value=str(n);self.temperature.set(str(n))
        if not slider:
            self.loading=True
            try:self.temp_scale.set(n)
            finally:self.loading=False
        self.color=kelvin_rgb(n);self.lock();self.schedule()
    def schedule(self):
        if self.loading or not self.current or not self.current['editable_here']:return
        self.cancel();self.timer=self.root.after(400,self.flush_scheduled)
    def flush_scheduled(self):
        self.timer=None;self.flush()
    def flush_if_dirty(self):
        if self.timer is not None:self.flush()
    def flush(self):
        self.cancel()
        if not self.current or not self.current['editable_here']:return
        cur=self.current['properties'];p=dict(cur,color=self.color[:])
        try:
            for k,(lo,hi) in RANGES.items():
                if k not in p:continue
                if self.current.get('ies') and k in ('angle','blend'):continue
                if self.vars[k].get()==getattr(self,'original_text',{}).get(k):continue
                n=float(self.vars[k].get())
                if not lo-1e-6<=n<=hi+1e-6:raise ValueError(k)
                n=max(lo,min(hi,n));p[k]=math.radians(n) if k=='angle' else n
        except ValueError:
            self.status.set('Invalid light value. No change sent.');return
        name=self.name.get().strip()
        if not name or len(name.encode('utf-8'))>96 or any(ord(c)<32 or ord(c)==127 for c in name):
            self.status.set('Enter a light name (up to 96 UTF-8 bytes).');return
        editor=dict(name=name,enabled=self.enabled.get(),show_gizmo=self.show_gizmo.get(),kelvin=self.kelvin)
        request={'action':'update','id':self.current['id'],'properties':p,'editor':editor}
        if (p!=cur or editor!=self.current['editor']) and request!=self.last:
            self.last=request;self.owner.b.send('gizmo_action',request);self.status.set('Waiting for SketchUp…')
    def remove_selected(self):
        self.cancel()
        if self.current and self.current['editable_here']:
            self.owner.b.send('gizmo_action',{'action':'remove','id':self.current['id']})
    def notice(self,msg):
        self.owner.modal_until=0
        if msg['message']:self.last=None
        self.status.set(msg['message'] or ('Click in SketchUp to place the light.' if msg['action']=='place' else 'SketchUp accepted the change.'))
