"""Explicit NVIDIA compute mode; no implicit CPU fallback or hybrid."""
MODES=('CPU','CUDA','OPTIX')
def mode(value):
    if value not in MODES: raise ValueError('Unsupported render mode')
    return value

def configure(bpy,scene,value):
    value=mode(value)
    if value=='CPU':
        scene.cycles.device='CPU';return {'backend':'CPU','devices':[]}
    prefs=bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type=value
    prefs.refresh_devices()
    selected=[]
    for d in prefs.devices:
        d.use=(d.type==value)
        if d.use:selected.append({'name':str(d.name),'type':str(d.type),'id':str(d.id)})
    if not selected:raise RuntimeError('No compatible '+value+' device. Restart with CPU or a supported GPU backend.')
    scene.cycles.device='GPU'
    if scene.cycles.device!='GPU' or prefs.compute_device_type!=value:raise RuntimeError('GPU configuration rejected')
    return {'backend':value,'devices':selected}

def validate(report,value):
    value=mode(value)
    if not isinstance(report,dict) or set(report)!= {'backend','devices'} or report['backend']!=value or not isinstance(report['devices'],list):raise ValueError('Device report mismatch')
    devices=report['devices']
    if value=='CPU':
        if devices:raise ValueError('CPU device report mismatch')
    elif not devices or any(not isinstance(d,dict) or set(d)!= {'name','type','id'} or d['type']!=value or not all(isinstance(d[k],str) and d[k] for k in d) for d in devices):raise ValueError('GPU device report mismatch')
    return report
