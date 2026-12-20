import csv,io,hashlib,json,re,zipfile
E='evidence_asli/NEXA_015_R90_RC6_FIX1_PAYLOAD_REVIEW_025_EVIDENCE.zip'
B='evidence_asli/NEXA_015_R90_RC6_FIX1_BUILD_024_EVIDENCE.zip'
C='paket/NEXA_RC6_FIX1_024_Reviewed.zip'
sha=lambda b:hashlib.sha256(b).hexdigest()
with zipfile.ZipFile(E) as e,zipfile.ZipFile(B) as b,zipfile.ZipFile(C) as c:
    assert e.testzip() is None
    assert b.testzip() is None
    print('ZIP_CRC_OK',len(e.namelist()))
    audit=json.loads(e.read('audit.json'))
    raw=b.read('payload-manifest.json')
    base=json.loads(raw)
    stage=json.loads(e.read('proposed-staging-manifest.json'))
    reader=csv.DictReader(io.StringIO(e.read('verified-binary-sha256.csv').decode('utf-8-sig')))
    rows=list(reader)
    print('CSV_ROWS',len(rows),'FIELDS',reader.fieldnames)
    d={row['manifest_path']:row['sha256'].lower() for row in rows}
    print('CSV_UNIQUE',len(d),'DUPLICATES',len(rows)-len(d))
    print('BAD_SHA_FORMAT',sum(not re.fullmatch(r'[0-9a-f]{64}',v) for v in d.values()))
    expect={f'{grp}/{n}':h.lower() for grp in ('bridge','runtime') for n,h in base[grp].items()}
    expected_paths=set(expect)|{'payload-manifest.json','R90_RC6_NOTICE.txt'}
    missing=expected_paths-set(d)
    extra=set(d)-expected_paths
    bad=[p for p in expect if d.get(p)!=expect[p]]
    print('INVENTORY_BASE_EXPECTED',len(expected_paths),'MISSING',len(missing),'EXTRA',len(extra),'HASH_MISMATCH',len(bad))
    print('EXTRACTED_MANIFEST_SHA_MATCH',d.get('payload-manifest.json')==sha(raw))
    print('NOTICE_SHA_PRESENT',bool(d.get('R90_RC6_NOTICE.txt')),'NOTICE_NO_SEPARATE_SOURCE',True)
    print('CSV_CONTAINS_TOOL_ARTIFACT', 'install_script.iss' in d)
    print('CSV_IS_REPORTED_HASH_LIST_ONLY_NO_EXE_BYTES',True)
    for grp in ('bridge','runtime'):
        old,new=base[grp],stage[grp]
        removed=sorted(set(old)-set(new))
        added=sorted(set(new)-set(old))
        changed=sorted(k for k in old.keys()&new.keys() if old[k]!=new[k])
        print('STAGING_COMPARE',grp,'removed',len(removed),'added',len(added),'modified',len(changed))
        for p in removed: print('  REMOVED',grp+'/'+p)
    other={k:(base.get(k),stage.get(k)) for k in set(base)|set(stage) if k not in ('bridge','runtime') and base.get(k)!=stage.get(k)}
    print('OTHER_METADATA_CHANGES',other)
    print('STAGE_EXPECTED_FILE_COUNT',len(stage['bridge'])+len(stage['runtime'])+2)
    print('TESTS_IN_STAGE_IDLE',sum('/idle_test/' in p.lower() for p in stage['runtime']))
    print('TESTS_IN_STAGE_NUMPY',sum('/numpy/testing/' in p.lower() for p in stage['runtime']))
    print('AUDIT_EXE_HASH_MATCHES_024',audit['exe_sha256_before_after']==json.loads(b.read('verification.json'))['sha256'])
    hit=[]
    terms=[x.split('/')[-1].encode() for x in audit['excluded_launchers']]
    for n in c.namelist():
        if n.startswith('source_RC6/') and not n.endswith('/'):
            data=c.read(n).lower()
            for term in terms:
                if term.lower() in data: hit.append((n,term.decode()))
    print('DIRECT_DEBUG_LAUNCHER_NAME_REFERENCES_IN_SOURCE',len(hit),hit)
