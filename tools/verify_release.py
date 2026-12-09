"""Validate the final flash image, not only the intermediate ELF/build result."""
import hashlib,json,pathlib,struct,sys
root=pathlib.Path(sys.argv[1]); build=root/'build'; prefix='PRISMA-PSYCHO-LAN02-R9'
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
for p in ('/stream','/prisma-psycho-cam','/api/network/ping','/api/network/bandwidth','/api/network/bandwidth-small','/api/network/radio','/api/network/scan','/lab/ui/dream.html','/lab/ui/lab.css','/lab/models/bbc1049/pandas.dnw','/lab/models/bbc1049/eyeballs.dnw','/lab/models/bbc1049/four.dnw'):
    assert p.encode() in app,'missing route '+p
assert b'/stream-reference' not in app and b'/api/video/start' not in app,'experimental transport present'
report={'flash_bytes':len(full),'application_bytes':len(app),'factory_free_bytes':0xc00000-len(app),'flash_sha256':hashlib.sha256(full).hexdigest(),'application_sha256':hashlib.sha256(app).hexdigest(),'models':models,'partitions':parts}
(build/'release-verification.json').write_text(json.dumps(report,indent=2)+'\n')
print('RELEASE_PASS',json.dumps(report))

# Verify the provisioning contract and that scan never switches modes.
net=(root/'main/net_config.c').read_text()
main=(root/'main/main.c').read_text()
scan=net.split('static void scan_worker',1)[1].split('esp_err_t net_config_scan_start',1)[0]
assert 'esp_wifi_set_mode' not in scan and 'esp_netif_create_default_wifi_sta' not in net
assert 'if(use_sta)ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA))' in main
assert 'if(net_config_sta_ip(ip)){esp_err_t e=esp_wifi_set_mode(WIFI_MODE_STA)' in net
assert 'if(!net_config_sta_ip(ip)){esp_err_t e=esp_wifi_set_mode(WIFI_MODE_APSTA)' in net
assert 'net_config_sta_ip(sta_ip)' in (root/'main/display.c').read_text()
print('WIFI_PROVISIONING_SOURCE_PASS')

# Successful provisioning must always boot a clean STA session.
trial=net.split('static void test_worker',1)[1].split('static esp_err_t get(',1)[0]
assert 'esp_restart();' in trial and 'pdMS_TO_TICKS(20000)' not in trial
print('WIFI_CLEAN_STA_BOOT_PASS')

# Reset is independent of editable Wi-Fi fields and preserves hostname.
forget=net.split('static esp_err_t forget_wifi',1)[1].split('static esp_err_t save(',1)[0]
assert 'nvs_erase_key(nv,"ssid")' in forget and 'nvs_erase_key(nv,"pass")' in forget
assert 'nvs_erase_key(nv,"host")' not in forget and 'nvs_commit(nv)' in forget
assert forget.index('esp_timer_start_once') < forget.index('httpd_resp_sendstr')
print('WIFI_FORGET_SOURCE_PASS')
