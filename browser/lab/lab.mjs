import {registry} from '../engines/index.mjs';
import {createSupervisor} from '../core/supervisor.mjs';
import {readMjpeg} from '../sources/mjpeg.mjs';
const el=id=>document.getElementById(id),stage=el('stage'),out=el('output'),ctx=out.getContext('2d',{alpha:false});
let pending=null,busy=false,sequence=0,selected='waking-dream',values={},dirty=true,compare=false,controller=null,epoch=0,hideTimer,received=0,dropped=0,rendered=0,last=performance.now(),fps=0,sourceFps=0,error='',connected=false;
const supervisor=createSupervisor(registry,{},e=>{error=e.error?.message||'Motor no disponible';selected='original';el('engine').value=selected;controls();});
for(const d of registry.list()){const o=document.createElement('option');o.value=d.id;o.textContent=d.label;el('engine').append(o);}el('engine').value=selected;
function controls(){values={};el('controls').replaceChildren();for(const p of registry.get(selected).parameters){values[p.id]=p.default;const label=document.createElement('label'),v=document.createElement('span'),input=document.createElement('input');label.append(p.label||p.id,v,input);v.textContent=p.default;input.type='range';input.min=p.min;input.max=p.max;input.step=p.step||.01;input.value=p.default;input.oninput=()=>{values[p.id]=Number(input.value);v.textContent=input.value;dirty=true;};el('controls').append(label);}dirty=true;}
controls();
el('engine').onchange=()=>{selected=el('engine').value;error='';controls();};
el('reset').onclick=()=>{controls();error='';};
el('compare').onclick=()=>{compare=!compare;el('compare').setAttribute('aria-pressed',String(compare));};
function reveal(){stage.classList.add('visible');clearTimeout(hideTimer);hideTimer=setTimeout(()=>{if(el('panel').hidden){stage.classList.remove('visible');if(document.activeElement instanceof HTMLElement)document.activeElement.blur();}},2800);}
stage.addEventListener('pointermove',reveal);stage.addEventListener('pointerdown',reveal);stage.addEventListener('keydown',reveal);
el('settings').onclick=()=>{el('panel').hidden=!el('panel').hidden;reveal();};el('close').onclick=()=>{el('panel').hidden=true;reveal();};
el('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(stage.requestFullscreen)await stage.requestFullscreen();else throw Error('Fullscreen no disponible');}catch{stage.classList.toggle('immersive');el('full').textContent=stage.classList.contains('immersive')?'EXIT':'⛶ FULL';}reveal();};
document.addEventListener('fullscreenchange',()=>{el('full').textContent=document.fullscreenElement?'EXIT':'⛶ FULL';reveal();});
function status(){const now=performance.now(),dt=now-last;if(dt>=1000){fps=rendered*1000/dt;sourceFps=received*1000/dt;rendered=received=0;last=now;}el('status').textContent=(connected?'LIVE':'OFFLINE')+' · '+sourceFps.toFixed(1)+' RX / '+fps.toFixed(1)+' FPS · '+dropped+' DROP'+(error?' · '+error:'');}
async function pump(){if(busy)return;busy=true;try{while(pending){const item=pending;pending=null;let bitmap;try{bitmap=await createImageBitmap(new Blob([item.bytes],{type:'image/jpeg'}));if(item.epoch!==epoch)continue;
 if(supervisor.id!==selected){try{await supervisor.select(selected,values);}catch(e){error=e.message;selected='original';el('engine').value=selected;controls();await supervisor.select('original');}dirty=false;}
 if(dirty){supervisor.setParameters(values);dirty=false;}
 const frame={sequence:++sequence,receivedAt:item.time,width:bitmap.width,height:bitmap.height,payload:bitmap};
 const result=compare?frame:await supervisor.process(frame);if(item.epoch!==epoch)continue;
 if(out.width!==frame.width||out.height!==frame.height){out.width=frame.width;out.height=frame.height;}
 ctx.drawImage(result.payload,0,0,out.width,out.height);rendered++;el('hint').hidden=true;
 }catch(e){error=e.message;}finally{bitmap?.close();status();}
 }}finally{busy=false;}}
async function connect(){controller?.abort();const id=++epoch;controller=new AbortController();const signal=controller.signal;pending=null;connected=false;error='';el('hint').hidden=false;el('hint').textContent='Conectando cámara…';const url=new URL(location.href);url.port='81';url.pathname='/stream';url.search='';url.hash='';
 try{await readMjpeg(url,signal,bytes=>{if(id!==epoch)return;connected=true;received++;if(pending)dropped++;pending={bytes,epoch:id,time:performance.now()};void pump();});}catch(e){if(id!==epoch||signal.aborted)return;connected=false;error=e.message;el('hint').hidden=false;el('hint').textContent='Sin video · '+e.message+' · pulsá RECONECTAR';status();}}
el('reconnect').onclick=connect;window.addEventListener('pagehide',()=>controller?.abort());setInterval(status,1000);reveal();connect();
