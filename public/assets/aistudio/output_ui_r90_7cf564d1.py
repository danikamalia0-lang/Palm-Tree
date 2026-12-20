from output_r90 import RATIOS, PRESET_EDGES, fit_ratio, validate_dimensions, preset_dimensions
class OutputPanel:
    def __init__(self,owner,frame):
        import tkinter as tk
        from tkinter import ttk
        self.owner=owner
        self.status=tk.StringVar(value='Maximum 1920 px per axis. 2K and 4K are not enabled.')
        hdr,preset=ttk.Frame(frame),ttk.Frame(frame)
        hdr.pack(fill='x',pady=4);preset.pack(fill='x',pady=4)
        self.ratio=tk.StringVar(value='16:9')
        ttk.Label(hdr,text='Aspect Ratio').pack(side='left')
        box=ttk.Combobox(hdr,textvariable=self.ratio,values=[*RATIOS,'Custom'],state='readonly',width=12)
        box.pack(side='right');box.bind('<<ComboboxSelected>>',lambda e:self.apply_ratio())
        self.preset=tk.StringVar(value='HD')
        ttk.Label(preset,text='Final Render Preset').pack(side='left')
        box=ttk.Combobox(preset,textvariable=self.preset,values=['HD','Full HD'],state='readonly',width=12)
        box.pack(side='right');box.bind('<<ComboboxSelected>>',lambda e:self.use_preset())
        self.values={}
        for key,title,sizes in [('preview','Preview',(640,360)),('final','Final Render',(1280,720))]:
            row=ttk.Frame(frame);row.pack(fill='x',pady=4)
            ttk.Label(row,text=title+' (px)').pack(side='left')
            self.values[key]=[tk.StringVar(value=str(n)) for n in sizes]
            ttk.Entry(row,textvariable=self.values[key][1],width=8).pack(side='right')
            ttk.Label(row,text=' × ').pack(side='right')
            ttk.Entry(row,textvariable=self.values[key][0],width=8).pack(side='right')
        self.button=ttk.Button(frame,text='Apply Output Dimensions',command=self.submit)
        self.button.pack(anchor='w',pady=(6,2))
        self.safe_frame=tk.BooleanVar(value=False)
        self.safe_check=ttk.Checkbutton(frame,text='Show Safe Frame in SketchUp',variable=self.safe_frame,command=self.toggle_safe_frame,state='disabled')
        self.safe_check.pack(anchor='w',pady=(2,6))
        ttk.Label(frame,textvariable=self.status,wraplength=460).pack(anchor='w')
        self.last=None
    def write_size(self,k,dims):
        for var,n in zip(self.values[k],dims):var.set(str(n))
    def read_size(self,k):
        return [int(var.get()) for var in self.values[k]]
    def apply_ratio(self):
        ratio=RATIOS.get(self.ratio.get())
        if ratio:
            self.write_size('preview',fit_ratio(ratio,640))
            self.write_size('final',preset_dimensions(self.preset.get(),ratio))
    def use_preset(self):
        try:
            ratio=RATIOS.get(self.ratio.get()) or self.read_size('final')
            self.write_size('final',preset_dimensions(self.preset.get(),ratio))
            # A Final preset does not change independently configured Preview dimensions.
        except ValueError as e:self.status.set(str(e))
    def submit(self):
        try:
            val=validate_dimensions({k:self.read_size(k) for k in ('preview','final')})
            ratio=RATIOS.get(self.ratio.get())
            if ratio and ratio[0]*val['final'][1]!=ratio[1]*val['final'][0]:
                self.ratio.set('Custom')
            self.owner.b.send('control',{'field':'output_dimensions','value':val})
            self.status.set('Sent to SketchUp.')
        except ValueError as e:self.status.set(str(e))
    def toggle_safe_frame(self):
        self.owner.b.send('control',{'field':'output_safe_frame','value':self.safe_frame.get()})
    def reflect(self,q):
        data=q.get('output_dimensions');self.button.configure(state='normal' if q.get('camera') and q.get('batch_state')=='idle' else 'disabled')
        self.safe_frame.set(q.get('output_safe_frame') is True)
        self.safe_check.configure(state='normal' if q.get('camera') and data and data.get('preview') else 'disabled')
        if data==self.last:return
        self.last=data
        if data and data.get('preview') and data.get('final'):
            for k in ('preview','final'):self.write_size(k,data[k])
            w,h=data['final']
            self.ratio.set(next((k for k,(a,b) in RATIOS.items() if a*h==b*w),'Custom'))
            self.status.set('Applied. Save Scene Profile to store dimensions on the scene.')
