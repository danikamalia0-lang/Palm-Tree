"""Bounded snapshot-to-CPU plan adapter. No SketchUp edits or installation."""
import json, math, re, hashlib
from copy import deepcopy
from pathlib import Path
import geometry_014_r6a_base as geo
from material_015_r11 import split, srgb
from topology_015_r10 import path_key
from cpu_beta_sources_015_r64a import read_small
from custom_assets_015_r44 import validate_png_bytes
from PIL import Image
from persistent_015_r36 import Worker
from persistent_015_r36_protocol import digest,folder_name
from persistent_adaptive_015_r37 import validate_render_ack
from worker_015_r35_fix1 import publish,message
from capture_015_r5 import read_png

FIXTURE_SHA='36e1905a57d898678a77cc1d0157988f06246fc985ffee4b6d616d91ab3c98e9'
ASSET_RE=r'[0-9a-f]{64}\.png'
def sha(data):return hashlib.sha256(data).hexdigest()
def packet_assets(packet,root):
    folder=packet['asset_dir']; inventory=packet['assets']
    if not isinstance(folder,str) or not re.fullmatch(r'nexa-assets-[A-Za-z0-9_-]+',folder):raise ValueError('Unsafe asset folder')
    if not isinstance(inventory,dict) or len(inventory)>256:raise ValueError('Asset inventory limit')
    files={};total=0
    for name,meta in inventory.items():
        if not re.fullmatch(ASSET_RE,name) or not isinstance(meta,dict) or set(meta)!={'sha256','size'}:raise ValueError('Invalid asset metadata')
        p=root/folder/name;b=read_small(root,p,16*1024*1024);total+=len(b)
        if total>64*1024*1024 or type(meta['size']) is not int or meta['size']!=len(b) or sha(b)!=meta['sha256'] or name!=sha(b)+'.png':raise ValueError('Asset integrity mismatch')
        try:
            validate_png_bytes(b)
        except (OSError,ValueError,SyntaxError,Image.DecompressionBombError) as err:
            snapshot=packet.get('snapshot',{})
            names=snapshot.get('path_material_name',{})
            label=next((names.get(key) for key,ref in snapshot.get('path_texture',{}).items()
                        if ref==name and names.get(key)),None)
            label=' '.join(str(label).split())[:80] if label else 'Texture '+name[:12]
            detail=str(err) if isinstance(err,ValueError) else f'PNG decode failed ({type(err).__name__})'
            raise ValueError(f'Material "{label}": {detail}') from err
        files[name]=b
    return files

def plan(packet,files):
    if not isinstance(packet.get('session_id'),str) or not packet['session_id'] or type(packet.get('sequence')) is not int or packet['sequence']<1:raise ValueError('Invalid snapshot identity')
    s=packet['snapshot'];d=split(s);refs=s['path_texture']
    if not isinstance(refs,dict) or set(refs)!=set(d['material']):raise ValueError('Texture path mismatch')
    if any(n is not None and (not isinstance(n,str) or n not in files) for n in refs.values()) or {n for n in refs.values() if n is not None}!=set(files):raise ValueError('Texture reference mismatch')
    for name,data in files.items():
        if not re.fullmatch(ASSET_RE,name) or sha(data)+'.png'!=name:raise ValueError('Invalid asset bytes')
    w,h,f,matrix=geo.camera(d['camera']);p=dict(width=max(1,round(w/2)),height=max(1,round(h/2)),fov_short=f,matrix=matrix,world=[.35]*3,materials={},meshes=[])
    groups={}
    for t in d['geometry']:
        k=path_key(t['path']);m=d['material'][k];tex=refs[k];uv=t.get('uv')
        if tex is None:
            if uv is not None:raise ValueError('Unexpected solid UV')
        elif not isinstance(uv,list) or len(uv)!=3 or any(not isinstance(v,list) or len(v)!=2 or any(type(x) not in (int,float) or not math.isfinite(x) or abs(x)>1e5 for x in v) for v in uv):raise ValueError('Invalid texture UV')
        key=(tuple(m['rgb']),m['roughness'],m['metallic'],tex or '')
        groups.setdefault(key,[]).append((t['p'],uv))
    for i,((rgb,r,metal,tex),rows) in enumerate(sorted(groups.items())):
        name=f'mat-{i}';p['materials'][name]=dict(rgb=[srgb(x) for x in rgb],roughness=r,metallic=metal,texture=tex or None)
        mesh=dict(material=name,vertices=[],faces=[],uv=[]);lookup={}
        for points,uv in rows:
            face=[]
            for point in points:
                k=tuple(point)
                if k not in lookup:lookup[k]=len(mesh['vertices']);mesh['vertices'].append(point)
                face.append(lookup[k])
            mesh['faces'].append(face)
            if uv is not None:mesh['uv'].extend(uv)
        p['meshes'].append(mesh)
    return p

def diagnostic_plans(packet,files):
    full=plan(packet,files);s=packet['snapshot'];keys={k for k,v in s['path_texture'].items() if v is not None}
    if len(keys)!=1:raise ValueError('Expected single diagnostic textured face')
    close=deepcopy(packet);ss=close['snapshot'];ss['triangles']=[t for t in ss['triangles'] if path_key(t['path']) in keys]
    if len(ss['triangles'])!=2:raise ValueError('Expected two diagnostic triangles')
    for field in ('path_texture','path_colors','path_pbr','path_material_name'):ss[field]={k:v for k,v in ss[field].items() if k in keys}
    pts=[p for t in ss['triangles'] for p in t['p']];lo=[min(p[i] for p in pts) for i in range(3)];hi=[max(p[i] for p in pts) for i in range(3)]
    if hi[2]-lo[2]>1e-8 or min(hi[0]-lo[0],hi[1]-lo[1])<=0:raise ValueError('Expected horizontal diagnostic face')
    center=[(a+b)/2 for a,b in zip(lo,hi)];eye=[center[0],center[1],center[2]+max(hi[0]-lo[0],hi[1]-lo[1])*1.8]
    ss['camera']=dict(type='perspective',eye=eye,target=center,up=[0,1,0],fov_deg=45.,fov_is_height=True,aspect=1.)
    textured=plan(close,files);solid=deepcopy(textured)
    for m in solid['materials'].values():m['texture']=None
    for m in solid['meshes']:m['uv']=[]
    return [full,textured,solid]

def expected(p):
    return dict(device='CPU',samples=p.get('samples',8),threads=4,width=p['width'],height=p['height'],triangles=sum(len(m['faces']) for m in p['meshes']),uv_loops=sum(len(m['uv']) for m in p['meshes']),textures={k:m['texture'] for k,m in p['materials'].items() if m['texture']})

class SnapshotWorker(Worker):
    def render_plan(self,p,files,number):
        with self.lock:
            if self.stopped or self.proc.poll() is not None or number!=self.seq+1:raise RuntimeError('Invalid worker sequence')
            name=folder_name(number);folder=self.out/name;folder.mkdir()
            refs=set(expected(p)['textures'].values())
            for n in refs:
                b=files[n]
                if not re.fullmatch(ASSET_RE,n) or sha(b)+'.png'!=n:raise ValueError('Asset digest mismatch')
                with (folder/n).open('xb') as f:f.write(b)
            pp=folder/'plan.json';pp.write_text(json.dumps(p,allow_nan=False),encoding='utf-8');h=digest(pp)
            self.seq=number;publish(self.root/f'request-{number}.json',message(self.token,number,'render',name=name,plan_sha256=h))
            ack=self._ack(f'ack-{number}.json',number,'complete');png=folder/'combined.png';meta=folder/'blender-report.json'
            validate_render_ack(ack,name,h,pp,png,meta)
            r=json.loads(meta.read_text(encoding='utf-8'))
            if r!=dict(version='5.3.0',**expected(p)):raise ValueError('Renderer metadata mismatch')
            if any(digest(folder/n)+'.png'!=n for n in refs):raise ValueError('Texture changed during render')
            log=(self.out/'blender-worker.log').read_text(errors='replace')
            if log.splitlines().count('NEXA_R64D_COMPLETE '+name)!=1:raise ValueError('Render completion missing')
            im=read_png(png.read_bytes()).convert('RGB')
            if im.size!=(p['width'],p['height']) or not any(a!=b for a,b in im.getextrema()):raise ValueError('Invalid render image')
            self.events.append(ack);return png
