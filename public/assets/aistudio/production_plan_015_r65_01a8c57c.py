"""R65 combined plan contract for the R64 snapshot adapter. No SketchUp mutation.
Overrides are scoped to one frozen plan; generated material IDs are not persistent model IDs.
"""
import json, math, hashlib, os, re
from pathlib import Path
from copy import deepcopy
from profile_values_015_r60 import visual
def sha(data):return hashlib.sha256(data).hexdigest()
KINDS=('Generic','Wood','Metal','Glass','Fabric','Marble','Concrete')

def number(v, lo, hi):
    if type(v) not in (int,float) or not math.isfinite(v) or not lo<=v<=hi:raise ValueError('Invalid numeric setting')
    return float(v)
def vector(v,n,lo,hi):
    if not isinstance(v,list) or len(v)!=n:raise ValueError('Invalid vector')
    return [number(x,lo,hi) for x in v]
def color(v):return vector(v,3,0,1)
def exact(d,keys):
    if type(d) is not dict or set(d)!=set(keys):raise ValueError('Unknown or missing setting')
def material(v):
    if type(v) is not dict:raise ValueError('Invalid material')
    exact(v,('type','roughness','metallic','transmission','ior','emission_color','emission_strength')+ (('sandblast',) if 'sandblast' in v else ()))
    if v['type'] not in KINDS:raise ValueError('Unknown material type')
    out=dict(type=v['type'],roughness=number(v['roughness'],0,1),metallic=number(v['metallic'],0,1),transmission=number(v['transmission'],0,1),ior=number(v['ior'],1,3),emission_color=color(v['emission_color']),emission_strength=number(v['emission_strength'],0,100))
    if 'sandblast' in v:out['sandblast']=number(v['sandblast'],0,1)
    if out['type']!='Glass' and (out['transmission']!=0 or out.get('sandblast',0)):raise ValueError('Transmission or sandblast requires Glass')
    return out

def effective_roughness(m):
    # Frost the transmissive surface using the same Principled roughness input.
    return 1-(1-m['roughness'])*(1-m.get('sandblast',0))

def light(v):
    if type(v) is not dict:raise ValueError('Invalid light')
    kind=v.get('type');common=('id','type','location','color','energy')
    extra={'POINT':('radius',),'SPOT':('radius','direction','angle','blend'),'AREA':('direction','size','size_y')} .get(kind)
    if extra is None:raise ValueError('Unsupported light type')
    oriented=kind=='AREA' and 'right' in v and isinstance(v['id'],str) and re.fullmatch(r'g-[0-9a-f]{32}',v['id'])
    exact(v,common+extra+(('right',) if oriented else ()))
    if not isinstance(v['id'],str) or not re.fullmatch('[A-Za-z0-9_-]{1,40}',v['id']):raise ValueError('Invalid light ID')
    d=dict(id=v['id'],type=kind,location=vector(v['location'],3,-10000,10000),color=color(v['color']),energy=number(v['energy'],0,100000))
    if 'radius' in extra:d['radius']=number(v['radius'],0,100)
    if 'direction' in extra:
        dr=vector(v['direction'],3,-1,1);norm=math.hypot(*dr)
        if norm<1e-8:raise ValueError('Zero light direction')
        d['direction']=[x/norm for x in dr]
    if kind=='SPOT':d.update(angle=number(v['angle'],.01,math.pi),blend=number(v['blend'],0,1))
    if kind=='AREA':d.update(size=number(v['size'],.001,100),size_y=number(v['size_y'],.001,100))
    if oriented:
        right=vector(v['right'],3,-1,1); norm=math.hypot(*right)
        if norm<1e-8:raise ValueError('Zero area right axis')
        right=[v/norm for v in right]
        if abs(sum(a*b for a,b in zip(right,d['direction'])))>1e-6:raise ValueError('Invalid area orientation basis')
        d['right']=right
    return d

def config(base,settings):
    exact(settings,('materials','lights','visual','world_strength'))
    mats=settings['materials'];lights=settings['lights']
    if type(mats) is not dict or not set(mats)<=set(base['materials']):raise ValueError('Unknown material target')
    if not isinstance(lights,list) or len(lights)>64:raise ValueError('Invalid light count')
    ls=[light(x) for x in lights]
    if len({x['id'] for x in ls})!=len(ls):raise ValueError('Duplicate light ID')
    return dict(materials={k:material(v) for k,v in mats.items()},lights=ls,visual=visual(settings['visual']),world_strength=number(settings['world_strength'],0,10))

def compile_plan(base,settings):
    p=deepcopy(base);p['settings']=config(p,settings);return p

def encode(x):return json.dumps(x,sort_keys=True,separators=(',',':'),allow_nan=False).encode('utf-8')

def freeze(views):
    if not isinstance(views,list) or not 1<=len(views)<=32:raise ValueError('Invalid batch selection')
    jobs=[];seen=set()
    for name,p in views:
        if not isinstance(name,str) or not re.fullmatch('[A-Za-z0-9_-]{1,40}',name) or name in seen:raise ValueError('Invalid or duplicate scene ID')
        seen.add(name);raw=encode(p);jobs.append((name,raw,sha(raw)))
    return tuple(jobs)

def thaw(job):
    name,raw,digest=job
    if sha(raw)!=digest:raise ValueError('Frozen plan changed')
    p=json.loads(raw);config(p,p['settings']);return p

def output(folder,name,png):
    if not isinstance(name,str) or not re.fullmatch('[A-Za-z0-9_-]{1,40}',name):raise ValueError('Unsafe output name')
    folder=Path(folder)
    if not folder.is_dir() or folder.is_symlink():raise ValueError('Unsafe output directory')
    import tempfile
    fd,tmp=tempfile.mkstemp(prefix='.r65-',suffix='.png',dir=folder)
    dest=folder/(name+'.png')
    try:
        with os.fdopen(fd,'wb') as f:f.write(png);f.flush();os.fsync(f.fileno())
        os.link(tmp,dest) # fail if dest exists, including symlink
    finally:os.unlink(tmp)
    return dest

def near(a,b):
    if isinstance(b,dict):return isinstance(a,dict) and set(a)==set(b) and all(near(a[k],v) for k,v in b.items())
    if isinstance(b,list):return isinstance(a,list) and len(a)==len(b) and all(near(x,y) for x,y in zip(a,b))
    if type(b) in (float,int):return type(a) in (float,int) and math.isclose(a,b,rel_tol=1e-5,abs_tol=1e-5)
    return a==b

def expected_settings(p):
    s=config(p,p['settings']);result=dict(materials={k:{a:(effective_roughness(m) if a=='roughness' else v) for a,v in m.items() if a not in ('type','sandblast')} for k,m in s['materials'].items()},lights=s['lights'],visual=s['visual'],world_strength=s['world_strength'])
    if 'atmosphere' in p:
        from atmosphere_r66f import normalize
        result['atmosphere']=normalize(p['atmosphere'],s['lights'])
    return result
