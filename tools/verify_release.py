"""Validate the final flash image, not only the intermediate ELF/build result."""
import hashlib,json,pathlib,struct,sys
root=pathlib.Path(sys.argv[1]); build=root/'build'; stage=(root/'tools/static-stage.txt').read_text().strip(); prefix='PRISMA-PSYCHO-STATIC'+stage
full=(build/(prefix+'-16MB.bin')).read_bytes()
app=(build/(prefix+'-app.bin')).read_bytes()
assert len(full)==0x1000000, 'full flash must be 16 MiB'
assert full[0]==0xe9 and app[0]==0xe9,'invalid ESP image magic'
assert full[0x10000:0x10000+len(app)]==app,'factory image differs from app'
assert len(app)<=0xc00000,'factory partition overflow'
parts={}
for off in range(0x8000,0x9000,32):
    magic,typ,sub,offset,size,label,flags=struct.unpack_from('<HBBII16sI',full,off)
    if magic!=0x50aa: break
    name=label.rstrip(b'\0').decode('ascii')
    assert offset+size<=len(full),f'{name}: flash overflow'
    assert name not in parts
    parts[name]=(typ,sub,offset,size)
assert parts.get('factory')==(0,0,0x10000,0xc00000),parts
assert not any(p[0]==0 and p[1]!=0 for p in parts.values()),'OTA app partition present'
ranges=sorted((p[2],p[2]+p[3],n) for n,p in parts.items())
for a,b in zip(ranges,ranges[1:]): assert a[1]<=b[0],f'overlap: {a[2]} / {b[2]}'
models={}
for name,expected in [('pandas',314808),('eyeballs',4840672),('four',5198668)]:
    source=(root/'main/web'/(name+'.dnw')).read_bytes()
    assert len(source)==expected and source[:4]==b'DNW1',name
    location=app.find(source)
    assert location>=0,f'{name}: original DNW bytes missing from application'
    models[name]={'bytes':len(source),'sha256':hashlib.sha256(source).hexdigest(),'flash_offset':hex(0x10000+location)}
bundle=(root/'main/web/dreamnet.mjs').read_bytes()
assert app.find(bundle)>=0,'compiled original neural runtime missing'
for p in ('/stream','/prisma-psycho-cam','/api/network/ping','/api/network/bandwidth','/api/network/bandwidth-small','/api/network/radio','/lab/ui/dream.html','/lab/ui/lab.css','/lab/models/bbc1049/pandas.dnw','/lab/models/bbc1049/eyeballs.dnw','/lab/models/bbc1049/four.dnw'):
    assert p.encode() in app,'missing route '+p
assert b'/stream-reference' not in app and b'/api/video/start' not in app,'experimental transport present'
assert ('PCSTATIC'+stage).encode() in app,'incorrect build marker'
assert b'DNET STATIC' in app,'static UI missing'
expected_hashes={'pandas':'1fcb04f133a74c132c094598d7e58bc5c8df88ddb57b9494ebf9c65b842d606d','eyeballs':'2b4d4057f6a279428e4a64fdb679db86a6e2f2867e7d7e1f65bb46c9d07b88f8','four':'8289db46506b8f92fe4f54238ec07838d8fd2de016e2728b79ad8c007a15fccd'}
assert all(models[k]['sha256']==v for k,v in expected_hashes.items()),'model weights changed'
report={'static_stage':int(stage),'flash_bytes':len(full),'application_bytes':len(app),'factory_free_bytes':0xc00000-len(app),'flash_sha256':hashlib.sha256(full).hexdigest(),'application_sha256':hashlib.sha256(app).hexdigest(),'models':models,'partitions':parts}
(build/'release-verification.json').write_text(json.dumps(report,indent=2)+'\n')
print('RELEASE_PASS',json.dumps(report))
