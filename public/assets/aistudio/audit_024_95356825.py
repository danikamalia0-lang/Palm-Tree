import collections,hashlib,json,re,zipfile
E='evidence_asli/NEXA_015_R90_RC6_FIX1_BUILD_024_EVIDENCE.zip'
C='paket/NEXA_RC6_FIX1_024_Reviewed.zip'
O='evidence_asli/NEXA_015_R90_RC6_WINDOWS_BUILD_022_EVIDENCE.zip'
sha=lambda b:hashlib.sha256(b).hexdigest()
with zipfile.ZipFile(E) as e,zipfile.ZipFile(C) as c,zipfile.ZipFile(O) as o:
    assert e.testzip() is None and c.testzip() is None
    hashes=dict((name,hash) for hash,name in (r.split('  ',1) for r in e.read('SHA256SUMS.txt').decode().splitlines()))
    assert set(hashes)==set(e.namelist())-{'SHA256SUMS.txt'}
    assert all(sha(e.read(n))==h for n,h in hashes.items())
    print('EVIDENCE_SHA_OK',len(hashes),'/',len(e.namelist())-1)
    cm=dict((name,hash) for hash,name in (r.split('  ',1) for r in c.read('SHA256SUMS.txt').decode().splitlines()))
    assert set(cm)==set(c.namelist())-{'SHA256SUMS.txt'}
    assert all(sha(c.read(n))==h for n,h in cm.items())
    print('SOURCE_ZIP_SHA_OK',len(cm),'/',len(c.namelist())-1)
    versions=json.loads(c.read('build_022/versions.json'))
    m=json.loads(e.read('payload-manifest.json'))
    old=json.loads(o.read('payload-manifest.json'))
    same=[n for n,v in versions.items() if sha(c.read('build_022/changes/'+n))==v['new']==m['bridge'][n] and c.read('build_022/changes/'+n)==c.read('source_RC6/'+n)]
    print('OVERLAYS_MATCH',len(same),'/',len(versions))
    mismatches=[n for n,h in m['bridge'].items() if sha(c.read('source_RC6/'+n))!=h]
    print('BRIDGE_RAW_MISMATCH',len(mismatches),mismatches)
    for n in mismatches:
        b=c.read('source_RC6/'+n)
        print('NORM_CRLF_MATCH',n,sha(b.replace(b'\r\n',b'\n').replace(b'\n',b'\r\n'))==m['bridge'][n])
    print('RUNTIME_ENTRIES',len(m['runtime']),'UNCHANGED_FROM_022',m['runtime']==old['runtime'])
    allfiles=[f'bridge/{p}' for p in m['bridge']]+[f'runtime/{p}' for p in m['runtime']]
    cats={'debug':lambda p:'debug' in p.lower(),'test_names':lambda p:bool(re.search(r'(^|/)(test|tests|testing|__tests__)(/|$)',p,re.I)),'pyc':lambda p:p.lower().endswith('.pyc'),'pdb':lambda p:p.lower().endswith('.pdb'),'skp':lambda p:p.lower().endswith('.skp'),'screenshot':lambda p:'screenshot' in p.lower(),'lib':lambda p:p.lower().endswith('.lib')}
    for label,fn in cats.items():
        items=[p for p in allfiles if fn(p)]
        print('CATEGORY',label,len(items))
        for p in items[:25]:print(' ',p)
    log=e.read('compiler.log').decode('utf-8-sig',errors='replace')
    found=[]
    for line in log.splitlines():
        match=re.match(r'\s*Compressing: <STAGED_PAYLOAD>\\(.+)$',line)
        if match:
            path=re.sub(r'\s{3,}\([^)]*\)$','',match.group(1)).replace('\\','/')
            found.append(path)
    counts=collections.Counter(found)
    expect=set(allfiles)|{'payload-manifest.json','R90_RC6_NOTICE.txt'}
    print('COMPRESSING',len(found),'UNIQUE',len(counts),'EXPECTED',len(expect))
    print('COMPILER_MISSING',len(expect-set(counts)),list(sorted(expect-set(counts)))[:12])
    print('COMPILER_EXTRA',len(set(counts)-expect),list(sorted(set(counts)-expect))[:12])
    print('DUPLICATES',sum(v-1 for v in counts.values()),[(k,v) for k,v in counts.items() if v>1][:8])
    print('BUILD_NOTES','compiler log path comparison does not unpack EXE')
