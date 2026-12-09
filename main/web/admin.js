
const pages={
'GENERAL':{intro:'Resumen del appliance. Video y procesamiento exclusivamente en PSYCHO CAM.',live:['build','uptime_s','display','touch','camera','capture','stream_server','stream_clients','stream_fps'],todo:['Controller de video']},
'DEVICE':{intro:'Identificación y memoria detectadas.',live:['model','cores','revision','flash_bytes','psram_bytes','heap_free','heap_min'],todo:[]},
'DISPLAY & TOUCH':{intro:'CST816D filtrado: el contacto necesita varias muestras válidas; pantalla local dedicada a administración.',live:['display','touch','touch_poll_ms','touch_confirm_samples','touch_swipe_threshold_px','touch_debounce_ms','touch_taps','touch_swipes','touch_rejected'],todo:['Brillo configurable','Orientación configurable','Prueba gráfica de coordenadas','Uso del pin INT del touch']},
'NETWORK':{intro:'AP local con administración en puerto 80 y stream MJPEG separado en puerto 81.',live:['ssid','hostname','mdns','ip','clients','stream_server','stream_port','stream_clients'],todo:[]},
'ESP-NOW / NODES':{todo:['Vinculación de nodos','Canal y confirmación de comandos']},
'STORAGE':{todo:['Montar microSD','Prueba de lectura y escritura','Archivos y espacio libre']},
'SENSORS & POWER':{todo:['Acelerómetro y giroscopio','Voltaje de batería','Ahorro de pantalla']},
'CAMERA':{intro:'OV5640 en JPEG VGA 640×480. Quality 18 prioriza equilibrio entre detalle y transmisión.',live:['camera','camera_sensor','camera_pid','camera_expected','camera_midh','camera_midl','camera_ver','camera_error','camera_jpeg_quality','camera_fb_count','camera_grab_mode'],todo:['Resolución configurable (próxima revisión)']},
'VIDEO & STREAM':{intro:'Streaming MJPEG VGA para PSYCHO CAM. Un cliente de video; sin preview duplicado.',live:['capture','frame_width','frame_height','frame_bytes','frame_format','capture_ms','capture_error','stream_server','stream_clients','stream_frames','stream_bytes','stream_frame_ms','stream_fps','stream_error'],todo:['Resolución configurable','Múltiples clientes de stream']},
'RECORDING & LOOPS':{todo:['Grabación SOURCE / DEVICE / PROGRAM','Biblioteca y loops']},
'PROCESSING':{todo:['Efectos locales','Efectos browser y capas']},
'PRESETS':{todo:['Guardar y cargar','Importar y exportar']},
'SECURITY':{intro:'La red AP está abierta. Usar solo en un entorno de confianza. El diagnóstico es de solo lectura; el inicio de sesión administrativo queda pendiente.',todo:['Credenciales administrativas','Sesiones y recuperación']},
'SYSTEM':{live:['build','uptime_s','heap_free','heap_min'],todo:['Historial de logs','Actualización y recuperación','Reinicio y restauración']}};
const labels={build:'Firmware',uptime_s:'Tiempo encendido (s)',display:'Pantalla',touch:'Táctil',model:'Procesador',cores:'Núcleos',revision:'Revisión del chip',flash_bytes:'Flash (bytes)',psram_bytes:'PSRAM (bytes)',heap_free:'Heap libre (bytes)',heap_min:'Heap mínimo (bytes)',hostname:'Nombre del dispositivo',mdns:'Descubrimiento mDNS',ssid:'Red Wi-Fi',ip:'Dirección IP',clients:'Clientes Wi-Fi',touch_poll_ms:'Touch poll (ms)',touch_confirm_samples:'Muestras para confirmar touch',touch_swipe_threshold_px:'Umbral swipe (px)',touch_debounce_ms:'Debounce post-swipe (ms)',touch_taps:'Taps aceptados',touch_swipes:'Swipes aceptados',touch_rejected:'Pulsos touch rechazados',stream_server:'Servidor stream',stream_port:'Puerto stream',stream_clients:'Clientes stream',stream_frames:'Frames stream',stream_bytes:'Bytes stream',stream_frame_ms:'Ciclo stream (ms)',stream_fps:'FPS stream aprox.',stream_error:'Error stream',camera:'Estado cámara',camera_sensor:'Sensor',camera_pid:'PID',camera_expected:'OV5640 esperado',camera_midh:'MIDH',camera_midl:'MIDL',camera_ver:'Versión sensor',camera_error:'Error cámara',camera_jpeg_quality:'JPEG quality',camera_fb_count:'Framebuffers cámara',camera_grab_mode:'Grab mode',capture:'Captura de prueba',frame_width:'Ancho fuente',frame_height:'Alto fuente',frame_bytes:'JPEG actual (bytes)',frame_format:'Formato fuente',capture_ms:'Captura inicial (ms)',capture_error:'Error captura',preview:'Preview local',preview_frames:'Frames decodificados',preview_capture_ms:'Captura preview (ms)',preview_decode_ms:'Decode VGA→320×240 (ms)',preview_frame_ms:'Captura + decode (ms)',preview_pipeline_fps:'FPS captura + decode',preview_display_ms:'Salida LCD (ms)',preview_loop_ms:'Loop LCD completo (ms)',preview_fps:'FPS LCD aprox.',preview_error:'Error preview'};
let current='GENERAL',state=null,busy=false,connected=false;const nav=document.querySelector('#nav'),cards=document.querySelector('#cards');
function render(){document.querySelector('#title').textContent=current;document.querySelector('#intro').textContent=pages[current].intro||'Función planificada: se habilitará en su build correspondiente.';cards.replaceChildren();for(const b of nav.children)b.setAttribute('aria-current',String(b.textContent===current));for(const key of pages[current].live||[]){const c=document.createElement('div');c.className='card';c.textContent=labels[key];const v=document.createElement('strong');v.className='value';let value=state?.[key];if(!connected)value='Sin conexión';else if(key==='flash_bytes'&&!state.flash_read_ok)value='Error de lectura';else if(key==='camera_expected'&&typeof value==='boolean')value=value?'Sí':'No';else if(typeof value==='boolean')value=value?'Activo':'No / error';v.textContent=value??'Sin datos';c.append(v);cards.append(c);}for(const name of pages[current].todo){const c=document.createElement('div');c.className='card pending';c.textContent=name;const b=document.createElement('button');b.disabled=true;b.textContent='Pendiente · No implementado';c.append(b);cards.append(c);}}
for(const name of Object.keys(pages)){const b=document.createElement('button');b.textContent=name;b.onclick=()=>{current=name;render()};nav.append(b);}
async function refresh(){if(busy)return;busy=true;const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),4000);try{const r=await fetch('/api/status',{cache:'no-store',signal:ctl.signal});if(!r.ok)throw Error(r.status);state=await r.json();connected=true;document.querySelector('#connection').textContent='Conectado';document.querySelector('#updated').textContent='Actualizado: '+new Date().toLocaleTimeString();}catch(e){connected=false;document.querySelector('#connection').textContent='Sin conexión';document.querySelector('#updated').textContent='No se pudo consultar el appliance. Reconectá a su Wi-Fi y reintentá.';}finally{clearTimeout(timer);busy=false;render();}}
document.querySelector('#refresh').onclick=refresh;render();refresh();

// Independent network configuration panel, attached only to Network view.
const netPanel=document.createElement('section');netPanel.className='card';netPanel.hidden=true;netPanel.innerHTML='<h3>Red y nombre</h3><p>AP solo para configuración o recuperación. Cuando recibe IP del router, el AP se apaga.</p><p id="netState"></p><h3>Radio / estabilidad</h3><p id="radioState"></p><label>Canal AP <select id="radioChannel"><option>1</option><option>6</option><option>11</option></select></label><p><label>Potencia máxima solicitada <select id="radioPower"><option value="44">11 dBm</option><option value="60">15 dBm</option><option value="72">18 dBm</option><option value="80">20 dBm (límite regional)</option></select></label></p><p><label><input type="checkbox" id="radioOnly"> AP exclusivo (conserva datos STA)</label></p><p>Con red guardada inicia directamente en STA. Si no logra obtener IP, abre el AP de recuperación.</p><button id="radioSave">Guardar radio y reiniciar</button><p id="radioResult"></p><label>Hostname <input id="netHost" maxlength="32" pattern="[a-z0-9-]+"></label><p><button id="netScan">Escanear redes</button> <select id="netNetworks" aria-label="Redes disponibles"><option value="">Seleccionar red</option></select></p><p id="scanState"></p><p id="selectedNetwork">Seleccioná una red de la lista.</p><p><label>Clave de Wi-Fi <input id="netPass" type="password" maxlength="63" autocomplete="new-password"></label></p><p>Seleccioná una red y escribí solamente su clave. Para borrar la red usá Olvidar Wi-Fi.</p><button id="netLoad">Consultar estado</button> <button id="netSave">Probar conexión y guardar</button> <button id="netForget">Olvidar Wi-Fi y reiniciar</button><p id="netResult"></p>';document.querySelector('article').append(netPanel);
const el=id=>document.getElementById(id);let selectedSsid='',selectionDirty=false,netSaving=false;function showSelected(){el('selectedNetwork').textContent=selectedSsid?'Red seleccionada: '+selectedSsid:'Seleccioná una red de la lista.';el('netSave').disabled=netSaving||!selectedSsid;}async function netLoad(quiet=false){
 const b=el('netLoad');b.disabled=true;if(!quiet)el('netResult').textContent='Consultando estado del appliance…';
 try{
  const r=await fetch('/api/network',{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('HTTP '+r.status);
  const n=await r.json();if(!el('netHost').value)el('netHost').value=n.hostname||state?.hostname||'';
  if(!selectionDirty&&!netSaving){selectedSsid=n.sta_ssid||'';showSelected();}
  el('radioChannel').value=String(n.ap_channel);el('radioPower').value=String(n.tx_limit);el('radioOnly').checked=!!n.ap_only;
  el('radioState').textContent=n.mode+' · Canal '+n.actual_channel+' · '+(n.tx_effective/4)+' dBm';
  const stateText=n.sta_connected?'LAN CONECTADA · '+n.sta_ip:n.sta_associated?'Asociado · esperando DHCP':n.configured&&!n.ap_only?'Conectando / recuperación AP · motivo '+n.sta_reason+' · reintentos '+n.sta_retries:'AP de configuración';
  el('netState').textContent=stateText+' · Red guardada: '+(n.sta_ssid||'ninguna')+' · '+n.hostname+'.local · AP '+(n.ap_active?'ACTIVO':'APAGADO')+' · AP DHCP '+n.ap_dhcp_ms+' ms · cortes AP '+n.ap_disconnects;
  if(!quiet)el('netResult').textContent=n.test_state===3?'Prueba OK · IP '+n.test_ip+' · guardado':n.test_state===4?'Prueba fallida · motivo '+n.test_error:n.test_state===2?'Asociado · esperando DHCP':n.test_state===1?'Probando conexión…':'Consulta OK · '+new Date().toLocaleTimeString();
  return n;
 }catch(e){if(!quiet)el('netResult').textContent='Consulta fallida: '+e.message+' · verificá que sigas conectado al appliance.';return null;}
 finally{b.disabled=false;}
}
async function netSave(forget){
 if(netSaving)return;const ssid=forget?'':selectedSsid,password=forget?'':el('netPass').value;
 if(!forget&&!ssid){el('netResult').textContent='Seleccioná una red primero';return;}
 if(!forget&&password.length>0&&password.length<8){el('netResult').textContent='La clave debe tener entre 8 y 63 caracteres, o vacía si la red es abierta.';return;}
 netSaving=true;showSelected();el('netForget').disabled=true;el('netScan').disabled=true;el('radioSave').disabled=true;
 el('netResult').textContent=forget?'Olvidando red…':'Probando conexión al router…';
 try{
  if(!el('netHost').value){const n=await netLoad(true);if(!n)throw Error('No se pudo obtener el hostname');}
  const r=await fetch('/api/network',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({hostname:el('netHost').value,ssid,password,forget}),signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error(await r.text());const ack=await r.json();
  if(forget){if(!ack.saved)throw Error('No se confirmó el borrado');el('netPass').value='';el('netResult').textContent='Red olvidada. Reiniciando en AP.';return;}
  if(!ack.testing)throw Error('No se confirmó el inicio de prueba');
  const deadline=Date.now()+65000;
  while(Date.now()<deadline){
   await new Promise(resolve=>setTimeout(resolve,1000));
   const n=await netLoad(true);
   if(!n){el('netResult').textContent='Cambio de canal Wi-Fi posible. Reconectá al AP para consultar el resultado o mirá la pantalla.';continue;}
   if(n.test_state===3){el('netPass').value='';el('netResult').textContent='ÉXITO: IP '+n.test_ip+' · DHCP confirmado · red guardada. Reinicio automático en modo STA. Volvé a tu Wi-Fi habitual y usá la IP que muestre el LCD después del reinicio.';return;}
   if(n.test_state===4){el('netResult').textContent='FALLÓ: motivo '+n.test_error+' · no se guardó la nueva red. Revisá clave y DHCP del router.';return;}
   el('netResult').textContent=n.test_state===2?'Wi-Fi asociado · esperando IP del router…':'Probando asociación y autenticación…';
  }
  el('netResult').textContent='Resultado no confirmado desde navegador. Consultá estado o mirá el LCD antes de repetir.';
 }catch(e){el('netResult').textContent='No confirmado: '+e.message+' · consultá el estado antes de volver a guardar.';}
 finally{netSaving=false;el('netForget').disabled=false;el('netScan').disabled=false;el('radioSave').disabled=false;showSelected();}
}el('radioSave').onclick=async()=>{if(!confirm('Guardar radio y reiniciar? La conexión Wi-Fi se interrumpirá.'))return;try{const r=await fetch('/api/network/radio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ap_channel:Number(el('radioChannel').value),tx_limit:Number(el('radioPower').value),ap_only:el('radioOnly').checked})});if(!r.ok)throw Error(await r.text());el('radioResult').textContent='Guardado. Reconectar al AP después del reinicio.';}catch(err){el('radioResult').textContent=String(err);}};el('netLoad').onclick=()=>netLoad();el('netSave').onclick=()=>netSave(false);el('netForget').onclick=()=>netSave(true);nav.addEventListener('click',()=>{netPanel.hidden=current!=='NETWORK';if(current==='NETWORK')netLoad();});

const camPanel=document.createElement('section');camPanel.className='card';camPanel.hidden=true;camPanel.innerHTML='<h3>Controles OV5640</h3><p>VGA 640 × 480. Los cambios son temporales hasta reiniciar.</p><button id="camLoad">Leer sensor</button><p id="camResult"></p>';document.querySelector('article').append(camPanel);
const camFields=[['quality','Calidad JPEG (menor = mejor)',10,40],['brightness','Brillo',-2,2],['contrast','Contraste',-2,2],['saturation','Saturación',-2,2],['auto_exposure','Exposición automática',0,1],['exposure','Exposición manual',0,1200],['hmirror','Espejo horizontal',0,1],['vflip','Volteo vertical',0,1]];
let camBusy=false;
function camRender(data){for(const [key] of camFields){const input=document.getElementById('cam_'+key);input.value=data[key];input.disabled=false;document.getElementById('camval_'+key).textContent=data[key];}document.getElementById('cam_exposure').disabled=!!data.auto_exposure;}
async function camRequest(change){if(camBusy)return;camBusy=true;for(const [key] of camFields)document.getElementById('cam_'+key).disabled=true;try{const r=await fetch('/api/camera',change?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(change)}:{cache:'no-store'});if(!r.ok)throw Error(await r.text());camRender(await r.json());document.getElementById('camResult').textContent='Sensor actualizado';}catch(e){document.getElementById('camResult').textContent='Error: '+e.message+' — pulsá Leer sensor';}finally{camBusy=false;}}
for(const [key,label,min,max] of camFields){const row=document.createElement('p'),lab=document.createElement('label'),input=document.createElement('input'),val=document.createElement('span');lab.textContent=label+' ';input.type='range';input.id='cam_'+key;input.min=min;input.max=max;input.step=1;input.disabled=true;val.id='camval_'+key;input.oninput=()=>val.textContent=input.value;input.onchange=()=>camRequest({key,value:Number(input.value)});lab.append(input,val);row.append(lab);camPanel.append(row);}
document.getElementById('camLoad').onclick=()=>camRequest();nav.addEventListener('click',()=>{camPanel.hidden=current!=='CAMERA';});

const diagPanel=document.createElement('section');diagPanel.className='card';diagPanel.hidden=true;diagPanel.innerHTML='<h3>Diagnóstico del firmware</h3><button id="diagRefresh">Leer diagnóstico</button> <button id="diagDownload" disabled>Descargar JSON</button><pre id="diagText" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre>';document.querySelector('article').append(diagPanel);
let diagData=null;async function diagLoad(){try{const r=await fetch('/api/diagnostics',{cache:'no-store'});if(!r.ok)throw Error(r.status);diagData=await r.json();document.getElementById('diagText').textContent=JSON.stringify(diagData,null,2);document.getElementById('diagDownload').disabled=false;}catch(e){document.getElementById('diagText').textContent='Error: '+e.message;}}
document.getElementById('diagRefresh').onclick=diagLoad;document.getElementById('diagDownload').onclick=()=>{if(!diagData)return;const u=URL.createObjectURL(new Blob([JSON.stringify(diagData,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='prisma-diagnostics.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};nav.addEventListener('click',()=>{diagPanel.hidden=current!=='SYSTEM';});



const assessmentPanel=document.createElement('section');assessmentPanel.className='card';assessmentPanel.hidden=true;
assessmentPanel.innerHTML='<h3>NETWORK ASSESSMENT</h3><p>Cerrar PSYCHO CAM antes del test. El sensor queda inicializado como en 004B; no se inicia streaming ni GPU. Sin consultas periódicas.</p><p><button id="assessNet">INICIAR ASSESSMENT</button> <button id="cancelNet" disabled>DETENER</button></p><p><label><input id="netDebug" type="checkbox" checked> Debug activo</label> <label><input id="netConsole" type="checkbox" checked> Mostrar consola</label></p><pre id="netSummary" style="white-space:pre-wrap;overflow-wrap:anywhere">Esperando prueba.</pre><textarea id="netLog" readonly style="width:100%;min-height:180px;box-sizing:border-box"></textarea><p><button id="copyNet">COPIAR LOG</button> <button id="downloadNet">EXPORTAR TXT</button></p>';
netPanel.after(assessmentPanel);let netAbort=null,netLines=[];
function netLog(msg,obj){if(!el('netDebug').checked)return;netLines.push(new Date().toISOString()+' '+msg+(obj===undefined?'':' '+JSON.stringify(obj)));if(netLines.length>180)netLines.shift();if(el('netConsole').checked)el('netLog').value=netLines.join('\n');}
el('netConsole').onchange=()=>{el('netLog').hidden=!el('netConsole').checked;if(el('netConsole').checked)el('netLog').value=netLines.join('\n');};
async function netFetch(path,signal){const r=await fetch(path,{cache:'no-store',signal});if(!r.ok)throw Error('HTTP '+r.status+' '+await r.text());return r;}
async function netDiag(signal){return (await netFetch('/api/diagnostics',signal)).json();}
function netRadio(d){return {mode:d.wifi_mode,channel:d.wifi_channel,txDbm:d.wifi_tx_read_ok?d.wifi_tx_effective_qdbm/4:null,rssi:d.wifi_mode==='STA'?d.wifi_sta_rssi:d.wifi_peer_rssi,staRssi:d.wifi_sta_rssi,wifiPs:d.wifi_ps,apDisconnects:d.wifi_ap_disconnects,staDisconnects:d.wifi_sta_disconnects,heap:d.internal_free,camera:d.camera_ready,streamClients:d.stream_clients,bootNvsMs:d.boot_nvs_ms,wifiInitMs:d.boot_wifi_init_ms,wifiStartMs:d.boot_wifi_start_ms,apEventMs:d.boot_ap_event_ms,webMs:d.boot_web_ms,associationMs:d.last_association_ms,dhcpMs:d.last_dhcp_ms,associationToDhcpMs:d.last_dhcp_ms>=d.last_association_ms&&d.last_dhcp_ms>0?d.last_dhcp_ms-d.last_association_ms:null};}
el('assessNet').onclick=async()=>{if(netAbort)return;const ctl=new AbortController();netAbort=ctl;const signal=ctl.signal;const timeout=setTimeout(()=>ctl.abort(),90000);el('assessNet').disabled=true;el('cancelNet').disabled=false;let results=[];
 try{const before=await netDiag(signal);netLog('START',netRadio(before));if(before.stream_clients)throw Error('Video activo. Cerrá PSYCHO CAM y repetí.');results.push('Sensor inicializado: '+(before.camera_ready?'Sí (no es una prueba con cámara apagada)':'No'));
 const latency=[];for(let i=0;i<5;i++){const t=performance.now();await (await netFetch('/api/network/ping',signal)).text();latency.push(Math.round(performance.now()-t));}
 netLog('LATENCY',latency);results.push('HTTP RTT (5): '+latency.join(' / ')+' ms');
 let last=before.bandwidth_session;
 for(const [path,expected] of [['/api/network/bandwidth-small?tiny=1',2048],['/api/network/bandwidth-small',262144],['/api/network/bandwidth',1048576]]){let bytes=0,t=performance.now(),err=null;
 try{const r=await netFetch(path,signal);netLog('TCP HEADERS',{path,ms:Math.round(performance.now()-t)});const reader=r.body.getReader();for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;}}catch(e){err=String(e);}
 const ms=Math.round(performance.now()-t),mbps=+(bytes*8/Math.max(ms,1)/1000).toFixed(2);const result={bytes,expected,ms,mbps,error:err};netLog(bytes===expected&&!err?'TCP PASS':'TCP FAIL',result);results.push(expected/1024+' KiB: '+(bytes===expected&&!err?mbps+' Mbps':'incompleto '+bytes+' bytes'));
 const d=await netDiag(signal);netLog('ESP TCP',{fresh:d.bandwidth_session!==last,session:d.bandwidth_session,bytes:d.bandwidth_bytes,ms:d.bandwidth_ms,result:d.bandwidth_result});last=d.bandwidth_session;}
 const after=await netDiag(signal);netLog('END',netRadio(after));results.push('AP evento: '+after.boot_ap_event_ms+' ms desde inicio ESP (no incluye bootloader)','Web lista: '+after.boot_web_ms+' ms','RSSI: '+(after.wifi_mode==='STA'?after.wifi_sta_rssi:after.wifi_peer_rssi.join(', '))+' dBm','Desconexiones AP durante prueba: '+(after.wifi_ap_disconnects-before.wifi_ap_disconnects));
 el('netSummary').textContent=results.join('\n');
 }catch(e){netLog('ERROR',String(e));el('netSummary').textContent=results.concat(String(e)).join('\n');}finally{clearTimeout(timeout);netAbort=null;el('assessNet').disabled=false;el('cancelNet').disabled=true;}};
el('cancelNet').onclick=()=>netAbort?.abort();
el('copyNet').onclick=async()=>{try{await navigator.clipboard.writeText(netLines.join('\n'));}catch{el('netLog').hidden=false;el('netLog').value=netLines.join('\n');el('netLog').select();}};
el('downloadNet').onclick=()=>{const a=document.createElement('a'),u=URL.createObjectURL(new Blob([netLines.join('\n')],{type:'text/plain'}));a.href=u;a.download='prisma-network.txt';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
nav.addEventListener('click',()=>{assessmentPanel.hidden=current!=='NETWORK';if(assessmentPanel.hidden)netAbort?.abort();});
window.addEventListener('pagehide',()=>netAbort?.abort());

// Scan only on explicit request; leave existing video APIs and transports untouched.
el('netNetworks').onchange=()=>{if(el('netNetworks').value){selectedSsid=el('netNetworks').value;selectionDirty=true;showSelected();el('netPass').focus();}};showSelected();
el('netScan').onclick=async()=>{
 const button=el('netScan'), status=el('scanState'), select=el('netNetworks');if(netSaving)return;button.disabled=true;el('netSave').disabled=true;status.textContent='Buscando redes de 2.4 GHz…';
 try{
  const start=await fetch('/api/network/scan',{method:'POST',cache:'no-store'});if(!start.ok)throw Error(await start.text());
  let result=null;
  for(let i=0;i<30;i++){await new Promise(resolve=>setTimeout(resolve,700));try{const r=await fetch('/api/network/scan',{cache:'no-store',signal:AbortSignal.timeout(3000)});if(r.ok){result=await r.json();if(result.state>=2)break;}}catch(e){/* AP may briefly switch channels during scan. */}}
  if(!result||result.state!==2)throw Error(result?.error||'No terminó el escaneo');
  select.replaceChildren(new Option('Seleccionar red',''));
  for(const n of result.networks)select.append(new Option(n.ssid+' · '+n.rssi+' dBm · '+(n.open?'Abierta':'Clave'),n.ssid));
  if(selectedSsid&&Array.from(select.options).some(o=>o.value===selectedSsid))select.value=selectedSsid;
  status.textContent=result.networks.length+' redes. Seleccioná una e ingresá solo la clave.';showSelected();
 }catch(e){status.textContent='Escaneo: '+e.message;}finally{button.disabled=false;showSelected();}
};
