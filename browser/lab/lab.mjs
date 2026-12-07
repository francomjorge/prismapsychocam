import {registry} from '../engines/index.mjs';
import {createSupervisor} from '../core/supervisor.mjs';
import {readMjpeg} from '../sources/mjpeg.mjs';
const el=id=>document.getElementById(id),stage=el('stage'),out=el('output'),ctx=out.getContext('2d',{alpha:false});
let invalidFrames=0,decodeErrors=0,lastArrival=0,gapMs=0,maxGapMs=0,lastUi=0,decodeMs=0,processMs=0,drawMs=0,rxBytes=0,rxKbps=0,frameBytes=0,deviceDiag=null,diagBusy=false,backend='PENDING',engineNote='',transport='MJPEG',pending=null,busy=false,sequence=0,selected='pareidolia',values={},dirty=true,compare=false,controller=null,epoch=0,hideTimer,received=0,dropped=0,rendered=0,last=performance.now(),fps=0,sourceFps=0,error='',connected=false;
const supervisor=createSupervisor(registry,{},e=>{error=e.error?.message||'Motor no disponible';selected='original';el('engine').value=selected;controls();engineNote=error;});
for(const d of registry.list()){const o=document.createElement('option');o.value=d.id;o.textContent=d.label;el('engine').append(o);}el('engine').value=selected;
function controls(){values={};el('engineTitle').textContent=registry.get(selected).label.toUpperCase();el('controls').replaceChildren();for(const p of registry.get(selected).parameters){values[p.id]=p.default;const label=document.createElement('label'),v=document.createElement('span'),input=document.createElement('input');label.append(p.label||p.id,v,input);v.textContent=p.default;input.type='range';input.min=p.min;input.max=p.max;input.step=p.step||.01;input.value=p.default;input.oninput=()=>{values[p.id]=Number(input.value);v.textContent=input.value;dirty=true;};el('controls').append(label);}dirty=true;}
controls();
el('engine').onchange=()=>{selected=el('engine').value;error='';engineNote='';compare=false;syncCompare();controls();};
let resetPending=false;el('reset').onclick=()=>{controls();error='';resetPending=true;};
function syncCompare(){el('compare').setAttribute('aria-pressed',String(compare));el('compare').textContent=compare?'A/B · ORIGINAL':'A/B · EFFECT';}
el('compare').onclick=()=>{compare=!compare;syncCompare();};syncCompare();
function reveal(){stage.classList.add('visible');clearTimeout(hideTimer);hideTimer=setTimeout(()=>{if(el('panel').hidden){stage.classList.remove('visible');if(document.activeElement instanceof HTMLElement)document.activeElement.blur();}},2800);}
stage.addEventListener('pointermove',reveal);stage.addEventListener('pointerdown',reveal);stage.addEventListener('keydown',reveal);
el('settings').onclick=()=>{el('panel').hidden=!el('panel').hidden;reveal();};el('close').onclick=()=>{el('panel').hidden=true;reveal();};
el('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(stage.requestFullscreen)await stage.requestFullscreen();else throw Error('Fullscreen no disponible');}catch{stage.classList.toggle('immersive');el('full').textContent=stage.classList.contains('immersive')?'EXIT':'⛶ FULL';}reveal();};
document.addEventListener('fullscreenchange',()=>{el('full').textContent=document.fullscreenElement?'EXIT':'⛶ FULL';reveal();});
function status(){const now=performance.now();if(now-lastUi<250)return;lastUi=now;const dt=now-last;if(dt>=1000){fps=rendered*1000/dt;sourceFps=received*1000/dt;rxKbps=rxBytes*8/dt;rxBytes=0;rendered=received=0;last=now;}el('status').textContent=(connected?'LIVE '+transport:'OFFLINE')+' · '+sourceFps.toFixed(1)+' RX / '+fps.toFixed(1)+' FPS · '+dropped+' DROP · '+invalidFrames+' BAD · '+(compare?'BYPASS':backend)+(engineNote?' · '+engineNote:'')+(error?' · '+error:'');el('perf').textContent='Fuente: '+out.width+' × '+out.height+'\nRX '+sourceFps.toFixed(1)+' fps / salida '+fps.toFixed(1)+' fps\n'+transport+' · '+rxKbps.toFixed(0)+' kbps · '+(frameBytes/1024).toFixed(1)+' KiB/frame\nGap '+gapMs.toFixed(0)+' ms · peak '+maxGapMs.toFixed(0)+' ms · bad '+invalidFrames+' · decode errors '+decodeErrors+'\nDecode '+decodeMs.toFixed(1)+' ms · motor/submit '+processMs.toFixed(1)+' ms · draw '+drawMs.toFixed(1)+' ms\n'+(deviceDiag?('ESP captura '+(transport==='JPEG'?deviceDiag.snapshot_capture_ms:deviceDiag.capture_wait_ms)+' ms · envío '+(transport==='JPEG'?deviceDiag.snapshot_send_ms:deviceDiag.stream_send_ms)+' ms\nLCD preview '+deviceDiag.preview_fps+' fps · Q '+deviceDiag.jpeg_quality):'ESP: sin muestra');}
async function pump(){if(busy)return;busy=true;try{while(pending){const item=pending;pending=null;let bitmap;try{const decodeStart=performance.now();bitmap=await createImageBitmap(new Blob([item.bytes],{type:'image/jpeg'}));decodeMs=performance.now()-decodeStart;if(item.epoch!==epoch)continue;
 if(supervisor.id!==selected){try{await supervisor.select(selected,values);}catch(e){error=e.message;selected='original';el('engine').value=selected;controls();await supervisor.select('original');}dirty=false;}
 if(dirty){supervisor.setParameters(values);dirty=false;}if(resetPending){await supervisor.reset();resetPending=false;}
 const frame={sequence:++sequence,receivedAt:item.time,width:bitmap.width,height:bitmap.height,payload:bitmap};
 const processStart=performance.now();const result=compare?frame:await supervisor.process(frame);processMs=performance.now()-processStart;if(item.epoch!==epoch)continue;backend=result.backend||(selected==='original'?'ORIGINAL':'BYPASS');engineNote=result.engineNote||'';
 if(out.width!==frame.width||out.height!==frame.height){out.width=frame.width;out.height=frame.height;}
 const drawStart=performance.now();ctx.drawImage(result.payload,0,0,out.width,out.height);drawMs=performance.now()-drawStart;rendered++;const label=compare?'ORIGINAL / BYPASS':backend+' · '+selected;if(el('engineState').textContent!==label)el('engineState').textContent=label;if(!el('hint').hidden)el('hint').hidden=true;
 }catch(e){if(!bitmap)decodeErrors++;error=e.message;if(!rendered&&sequence===0){el('hint').hidden=false;el('hint').textContent='Error de imagen: '+error;}}finally{bitmap?.close();status();}
 }}finally{busy=false;}}
function accept(bytes,id){if(id!==epoch)return;const now=performance.now();if(lastArrival){gapMs=now-lastArrival;maxGapMs=Math.max(maxGapMs,gapMs);}lastArrival=now;connected=true;received++;rxBytes+=bytes.byteLength;frameBytes=bytes.byteLength;if(pending)dropped++;pending={bytes,epoch:id,time:now};void pump();}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function snapshots(id,signal){
 transport='JPEG';while(id===epoch&&!signal.aborted){try{const r=await fetch('/api/frame.jpg',{cache:'no-store',signal});if(!r.ok)throw Error('JPEG HTTP '+r.status);const bytes=new Uint8Array(await r.arrayBuffer());let end=bytes.length-1;while(end>1&&!(bytes[end]===217&&bytes[end-1]===255))end--;if(bytes[0]===255&&bytes[1]===216&&end>1)accept(bytes.subarray(0,end+1),id);else invalidFrames++;await delay(0);}catch(e){if(signal.aborted||id!==epoch)return;connected=false;error=e.message;el('hint').hidden=false;el('hint').textContent='Sin video · '+error+' · reintentando';await delay(700);}status();}
}
async function connect(){
 controller?.abort();const id=++epoch;controller=new AbortController();const signal=controller.signal;pending=null;lastArrival=0;maxGapMs=0;connected=false;transport='MJPEG';error='';el('hint').hidden=false;el('hint').textContent='Conectando cámara…';
 const url=new URL(location.href);url.port='81';url.pathname='/stream';url.search='';url.hash='';
 if(el('transport').value==='jpeg'){await snapshots(id,signal);return;}
 const streamController=new AbortController();signal.addEventListener('abort',()=>streamController.abort(),{once:true});let watchdog;
 const arm=()=>{clearTimeout(watchdog);watchdog=setTimeout(()=>streamController.abort(),3500);};arm();
 try{await readMjpeg(url,streamController.signal,bytes=>{arm();accept(bytes,id);},()=>{invalidFrames++;});}catch(e){if(id!==epoch||signal.aborted)return;error='MJPEG: '+e.message+' · fallback JPEG';el('hint').textContent='Conectando por JPEG…';}finally{clearTimeout(watchdog);}
 if(id===epoch&&!signal.aborted){if(el('transport').value==='mjpeg'){connected=false;el('hint').hidden=false;el('hint').textContent='MJPEG sin video · RECONECTAR o elegir Auto';}else await snapshots(id,signal);}
}
el('reconnect').onclick=connect;window.addEventListener('pagehide',()=>controller?.abort());setInterval(status,1000);reveal();connect();

async function readPerf(){if(diagBusy)return;diagBusy=true;try{const r=await fetch('/api/diagnostics',{cache:'no-store',signal:AbortSignal.timeout(2500)});if(r.ok){deviceDiag=await r.json();const q=el('quality');if(![...q.options].some(o=>Number(o.value)===deviceDiag.jpeg_quality)){const o=document.createElement('option');o.value=deviceDiag.jpeg_quality;o.textContent=deviceDiag.jpeg_quality+' · actual';q.append(o);}if(!q.disabled)q.value=String(deviceDiag.jpeg_quality);}}catch{}finally{diagBusy=false;}}
el('quality').onchange=async()=>{const q=el('quality');q.disabled=true;try{const r=await fetch('/api/camera',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'quality',value:Number(q.value)})});if(!r.ok)throw Error(await r.text());}catch(e){error='Calidad: '+e.message;}finally{q.disabled=false;await readPerf();}};
el('transport').onchange=connect;
el('perfSave').onclick=async()=>{await readPerf();const report={time:new Date().toISOString(),source:{width:out.width,height:out.height,transport,rxFps:sourceFps,rxKbps,frameBytes,gapMs,maxGapMs,invalidFrames},browser:{outputFps:fps,decodeMs,processSubmitMs:processMs,drawMs,dropped,decodeErrors,backend,engine:selected,bypass:compare,engineNote,error},device:deviceDiag};const u=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='prisma-performance.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
setInterval(()=>{if(!el('panel').hidden)readPerf();},3000);el('settings').addEventListener('click',()=>{if(!el('panel').hidden)readPerf();});

el('motionProfile').onclick=()=>{const q=el('quality');q.value='18';q.dispatchEvent(new Event('change'));if(selected==='waking-dream'){const input=el('controls').querySelectorAll('input')[1];if(input){input.value='2';input.dispatchEvent(new Event('input'));}}};
