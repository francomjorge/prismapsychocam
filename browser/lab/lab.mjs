import {registry} from '../engines/index.mjs';
import {createSupervisor} from '../core/supervisor.mjs';
import {readMjpeg} from '../sources/mjpeg.mjs';
const el=id=>document.getElementById(id),stage=el('stage'),out=el('output'),ctx=out.getContext('2d',{alpha:false});
let backend='PENDING',engineNote='',transport='MJPEG',pending=null,busy=false,sequence=0,selected='waking-dream',values={},dirty=true,compare=false,controller=null,epoch=0,hideTimer,received=0,dropped=0,rendered=0,last=performance.now(),fps=0,sourceFps=0,error='',connected=false;
const supervisor=createSupervisor(registry,{},e=>{error=e.error?.message||'Motor no disponible';selected='original';el('engine').value=selected;controls();engineNote=error;});
for(const d of registry.list()){const o=document.createElement('option');o.value=d.id;o.textContent=d.label;el('engine').append(o);}el('engine').value=selected;
function controls(){values={};el('controls').replaceChildren();for(const p of registry.get(selected).parameters){values[p.id]=p.default;const label=document.createElement('label'),v=document.createElement('span'),input=document.createElement('input');label.append(p.label||p.id,v,input);v.textContent=p.default;input.type='range';input.min=p.min;input.max=p.max;input.step=p.step||.01;input.value=p.default;input.oninput=()=>{values[p.id]=Number(input.value);v.textContent=input.value;dirty=true;};el('controls').append(label);}dirty=true;}
controls();
el('engine').onchange=()=>{selected=el('engine').value;error='';engineNote='';compare=false;syncCompare();controls();};
el('reset').onclick=()=>{controls();error='';};
function syncCompare(){el('compare').setAttribute('aria-pressed',String(compare));el('compare').textContent=compare?'A/B · ORIGINAL':'A/B · EFFECT';}
el('compare').onclick=()=>{compare=!compare;syncCompare();};syncCompare();
function reveal(){stage.classList.add('visible');clearTimeout(hideTimer);hideTimer=setTimeout(()=>{if(el('panel').hidden){stage.classList.remove('visible');if(document.activeElement instanceof HTMLElement)document.activeElement.blur();}},2800);}
stage.addEventListener('pointermove',reveal);stage.addEventListener('pointerdown',reveal);stage.addEventListener('keydown',reveal);
el('settings').onclick=()=>{el('panel').hidden=!el('panel').hidden;reveal();};el('close').onclick=()=>{el('panel').hidden=true;reveal();};
el('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(stage.requestFullscreen)await stage.requestFullscreen();else throw Error('Fullscreen no disponible');}catch{stage.classList.toggle('immersive');el('full').textContent=stage.classList.contains('immersive')?'EXIT':'⛶ FULL';}reveal();};
document.addEventListener('fullscreenchange',()=>{el('full').textContent=document.fullscreenElement?'EXIT':'⛶ FULL';reveal();});
function status(){const now=performance.now(),dt=now-last;if(dt>=1000){fps=rendered*1000/dt;sourceFps=received*1000/dt;rendered=received=0;last=now;}el('status').textContent=(connected?'LIVE '+transport:'OFFLINE')+' · '+sourceFps.toFixed(1)+' RX / '+fps.toFixed(1)+' FPS · '+dropped+' DROP · '+(compare?'BYPASS':backend)+(engineNote?' · '+engineNote:'')+(error?' · '+error:'');}
async function pump(){if(busy)return;busy=true;try{while(pending){const item=pending;pending=null;let bitmap;try{bitmap=await createImageBitmap(new Blob([item.bytes],{type:'image/jpeg'}));if(item.epoch!==epoch)continue;
 if(supervisor.id!==selected){try{await supervisor.select(selected,values);}catch(e){error=e.message;selected='original';el('engine').value=selected;controls();await supervisor.select('original');}dirty=false;}
 if(dirty){supervisor.setParameters(values);dirty=false;}
 const frame={sequence:++sequence,receivedAt:item.time,width:bitmap.width,height:bitmap.height,payload:bitmap};
 const result=compare?frame:await supervisor.process(frame);if(item.epoch!==epoch)continue;backend=result.backend||(selected==='original'?'ORIGINAL':'BYPASS');if(result.engineNote)engineNote=result.engineNote;
 if(out.width!==frame.width||out.height!==frame.height){out.width=frame.width;out.height=frame.height;}
 ctx.drawImage(result.payload,0,0,out.width,out.height);rendered++;el('engineState').textContent=compare?'ORIGINAL / BYPASS':backend+' · '+selected;el('hint').hidden=true;
 }catch(e){error=e.message;el('hint').hidden=false;el('hint').textContent='Error de imagen: '+error;}finally{bitmap?.close();status();}
 }}finally{busy=false;}}
function accept(bytes,id){if(id!==epoch)return;connected=true;received++;if(pending)dropped++;pending={bytes,epoch:id,time:performance.now()};void pump();}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function snapshots(id,signal){
 transport='JPEG';while(id===epoch&&!signal.aborted){try{const r=await fetch('/api/frame.jpg',{cache:'no-store',signal});if(!r.ok)throw Error('JPEG HTTP '+r.status);accept(new Uint8Array(await r.arrayBuffer()),id);await delay(40);}catch(e){if(signal.aborted||id!==epoch)return;connected=false;error=e.message;el('hint').hidden=false;el('hint').textContent='Sin video · '+error+' · reintentando';await delay(700);}status();}
}
async function connect(){
 controller?.abort();const id=++epoch;controller=new AbortController();const signal=controller.signal;pending=null;connected=false;transport='MJPEG';error='';el('hint').hidden=false;el('hint').textContent='Conectando cámara…';
 const url=new URL(location.href);url.port='81';url.pathname='/stream';url.search='';url.hash='';
 const streamController=new AbortController();signal.addEventListener('abort',()=>streamController.abort(),{once:true});let watchdog;
 const arm=()=>{clearTimeout(watchdog);watchdog=setTimeout(()=>streamController.abort(),3500);};arm();
 try{await readMjpeg(url,streamController.signal,bytes=>{arm();accept(bytes,id);});}catch(e){if(id!==epoch||signal.aborted)return;error='MJPEG: '+e.message+' · fallback JPEG';el('hint').textContent='Conectando por JPEG…';}finally{clearTimeout(watchdog);}
 if(id===epoch&&!signal.aborted)await snapshots(id,signal);
}
el('reconnect').onclick=connect;window.addEventListener('pagehide',()=>controller?.abort());setInterval(status,1000);reveal();connect();
