from pathlib import Path
import zipfile,hashlib,json,re
E=Path('evidence_asli/NEXA_015_R90_RC6_FIX1_PATCH_BUILD_027_EVIDENCE.zip')
C=Path('paket/NEXA_RC6_FIX1_027_REVIEWED_SOURCE_V2.zip')
O=Path('evidence_asli/NEXA_015_R90_RC6_FIX1_HYGIENE_BUILD_026_EVIDENCE.zip')
sha=lambda b:hashlib.sha256(b).hexdigest()
with zipfile.ZipFile(E) as e,zipfile.ZipFile(C) as c,zipfile.ZipFile(O) as o:
 assert e.testzip() is None and c.testzip() is None and o.testzip() is None
 def check_archive(z):
  d={n:h for h,n in (x.split('  ',1) for x in z.read('SHA256SUMS.txt').decode().splitlines())}
  assert set(d)==set(z.namelist())-{'SHA256SUMS.txt'}
  assert all(sha(z.read(n))==h for n,h in d.items())
  return len(d)
 print('EVIDENCE_INTERNAL_HASHES',check_archive(e))
 print('SOURCE_INTERNAL_HASHES',check_archive(c))
 report=json.loads(e.read('verification.json'))
 assert report['package_sha256']==sha(C.read_bytes())
 print('SOURCE_ZIP_HASH_MATCH',report['package_sha256'])
 m=json.loads(e.read('payload-manifest.json'));old=json.loads(o.read('payload-manifest.json'))
 v=json.loads(c.read('build_022/versions.json'))
 assert len(v)==14
 assert all(c.read('source_RC6/'+n)==c.read('build_022/changes/'+n) and sha(c.read('build_022/changes/'+n))==meta['new']==m['bridge'][n] for n,meta in v.items())
 print('OVERLAYS_MATCH',len(v))
 print('BRIDGE_COUNT',len(m['bridge']),'RUNTIME_COUNT',len(m['runtime']))
 print('RUNTIME_VS_026_IDENTICAL',m['runtime']==old['runtime'])
 diffs=sorted(n for n in m['bridge'] if m['bridge'][n]!=old['bridge'].get(n))
 print('BRIDGE_CHANGED',len(diffs),*diffs,sep='\n')
 lines=e.read('verified-binary-sha256.txt').decode('utf-8-sig').splitlines()
 rows=[x.split('  ',1) for x in lines]
 got={n:h.lower() for h,n in rows}
 expected={f'{kind}/{n}':h.lower() for kind in ('bridge','runtime') for n,h in m[kind].items()}
 print('EXTRACTED_HASH_LIST',len(rows),'UNIQUE',len(got))
 print('EXPECTED_MISSING',len((set(expected)|{'payload-manifest.json','R90_RC6_NOTICE.txt'})-set(got)))
 print('EXTRA',len(set(got)-(set(expected)|{'payload-manifest.json','R90_RC6_NOTICE.txt'})))
 print('MANIFEST_HASH_MISMATCH',sum(got.get(n)!=h for n,h in expected.items()))
 print('PAYLOAD_MANIFEST_SELF_HASH',got.get('payload-manifest.json')==sha(e.read('payload-manifest.json')))
 print('EXE_HASH_FROM_DOT',report['sha256'])
 print('EXE_NOT_ATTACHED',all(not n.lower().endswith('.exe') for n in e.namelist()))
