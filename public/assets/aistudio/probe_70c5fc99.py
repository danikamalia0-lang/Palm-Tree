from test_png import encode, fixture, compile_request, inventory, face_material_map
from standalone_r69 import Bridge
from pathlib import Path
import tempfile,json
with tempfile.TemporaryDirectory() as d:
 root=Path(d)
 t='a'*32
 (root/'session.json').write_text(json.dumps(dict(token=t,protocol=1)))
 b=Bridge(root,t)
 b.send('ready')
 assert json.loads((root/'app-1.json').read_text())['kind']=='ready'
 for i in (1,2):
  p=root/f'host-{i}.json'
  msg=dict(token=t,index=i,kind='heartbeat',data={})
  p.write_text(json.dumps(msg))
  r=b.next()
  assert r==msg
  b.acknowledge(r)
  assert not p.exists()
 b.send('heartbeat')
 assert json.loads((root/'app-2.json').read_text())['kind']=='heartbeat'
 print('PASS Bridge.send / next / acknowledge (synthetic host, no SketchUp)')
 for mode in ('RGB','RGBA','LA','P','L','1','I;16'):
  q,n=fixture(root,encode(mode))
  try:
   p,f=compile_request(q,root)
   a=inventory(p,q['packet'],f,face_material_map(q['packet'],p))
   assert a[0]['thumbnail_png']
   print(mode,'PASS')
  except ValueError as e: print(mode,'REJECT',str(e))
