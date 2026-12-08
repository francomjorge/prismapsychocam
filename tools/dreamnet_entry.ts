// PRISMA transport/UI adapter. The neural engine and all GPU kernels are original upstream code.
import {Engine, DEFAULT_CONFIG} from '../.upstream/waking-dream/src/pipeline/engine';
import type {FrameSource} from '../.upstream/waking-dream/src/pipeline/sources';
import {readMjpeg} from '../browser/sources/mjpeg.mjs';
import {nextSize} from '../browser/core/adaptive.mjs';
import {createBootLog} from '../browser/core/boot-log.mjs';
import {percentile,assess,recommend} from '../browser/core/assessment.mjs';
const e=(id:string)=>document.getElementById(id) as HTMLElement;
const canvas=e('dreamCanvas') as HTMLCanvasElement, modelSelect=e('model') as HTMLSelectElement,stage=e('stage');
const MODEL_ROOT='/lab/models/bbc1049/';
const MODEL_BYTES:Record<string,number>={pandas:314808,four:5198668,eyeballs:4840672};
const fences:WebGLSync[]=[];const fenceTimes=new Map<WebGLSync,{submitted:number,arrival:number}>();
let completedWindow=0,pendingArrival=0,frameArrival=0;
let assessmentRows:any[]=[],assessmentChoice:any=null,assessmentSample:any=null,assessmentCeiling=384,assessmentActive=false,totalReceived=0,totalBytes=0,totalDecoded=0;
const journal=createBootLog();let completed=0,bootGeneration=0,bootStarted=0,bootFirstFrame=false,bootLoaded=false,bootWarmed=false,bootLastLog=0,bootRenderBaseline=0,bootCompletedBaseline=0,bootLastProgress=0,bootModelProgress=-1,logLastSample=0;
const bootPhase=()=>journal.phase;
const bootSelect=e('bootModel') as HTMLSelectElement,bootInit=e('bootInit') as HTMLButtonElement,bootStart=e('bootStart') as HTMLButtonElement;
const logText=e('logText') as HTMLTextAreaElement,runtimeText=e('runtimeText') as HTMLTextAreaElement;
function syncLog(){const text=journal.text();for(const area of [logText,runtimeText]){if((area===runtimeText&&e('runtimeLog').hidden)||(area===logText&&e('boot').hidden))continue;const nearEnd=area.scrollHeight-area.scrollTop-area.clientHeight<35;area.value=text;if(nearEnd)area.scrollTop=area.scrollHeight;}}
function log(level:string,message:string,detail?:any){if(journal.write(level,message,detail))syncLog();}
function progress(p:number,label:string){bootLastProgress=Math.max(bootLastProgress,Math.min(100,Math.round(p)));(e('bootProgress') as HTMLProgressElement).value=bootLastProgress;e('bootPercent').textContent=bootLastProgress+'%';e('bootStep').textContent=label;}
function phase(p:string){journal.setPhase(p);e('boot').dataset.phase=p;}
function bootError(msg:string){if(bootPhase()!=='initializing')return;phase('failed');bootGeneration++;stopCamera();engine?.stop();bootInit.disabled=false;bootInit.textContent='REINTENTAR';bootStart.disabled=true;bootSelect.disabled=false;(e('bootTransport') as HTMLSelectElement).disabled=false;e('bootMsg').textContent=msg;e('bootStep').textContent='Inicialización interrumpida';log('ERROR',msg);}
async function copyLog(area:HTMLTextAreaElement){const value=journal.text();area.value=value;try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(value);return;}}catch{}area.focus();area.select();try{if(document.execCommand('copy'))return;}catch{}area.setSelectionRange(0,value.length);}
function exportLog(){const u=URL.createObjectURL(new Blob([journal.text()],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');a.href=u;a.download='prisma-debug.txt';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}

function gpuReady(){const gl=engine?.ctx.gl;if(!gl||gl.isContextLost())return true;while(fences.length){const state=gl.clientWaitSync(fences[0],0,0);if(state===gl.TIMEOUT_EXPIRED)break;const fence=fences.shift()!,submitted=fenceTimes.get(fence);fenceTimes.delete(fence);gl.deleteSync(fence);if(state===gl.WAIT_FAILED){fail('GPU fence WAIT_FAILED');break;}completed++;if(assessmentSample&&submitted&&(assessmentSample.isolated||submitted.arrival>=assessmentSample.start)){const now=performance.now();assessmentSample.completions.push(now);assessmentSample.latencies.push(now-submitted.submitted);}}return fences.length<2;}
function markGpu(){const gl=engine?.ctx.gl;if(!gl||gl.isContextLost())return;const f=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);if(f){fences.push(f);fenceTimes.set(f,{submitted:performance.now(),arrival:frameArrival});gl.flush();}}
function clearFences(){const gl=engine?.ctx.gl;if(gl)for(const f of fences)gl.deleteSync(f);fences.length=0;fenceTimes.clear();}
let engine:Engine|null=null,controller:AbortController|null=null,epoch=0,pending:Uint8Array|null=null,decoding=false,received=0,rxBytes=0,dropped=0,invalid=0,lastRx=performance.now(),rxFps=0,rxKbps=0,lastUi=0,transport='MJPEG',sourceMode='camera',error='',hintError='',loadedModel='',ab=false,ready=false,measuring=false,loading=false,rendered=0,outputFps=0,lastFrameAt=0,lastGoodAt=0,displayed=0,benchRows:any[]=[];
let startedAt=0,autoRetryAt=0,lastModelError='',modelKey='',disposed=false,suspended=false;
let autoPerf=true,stableWindows=0,lastAdapt=0,adaptReason='inicial',lastAdaptSize=128,modelControls:any[]=[];
let deviceDiag:any=null,qualityBusy=false,diagBusy=false;
let localUrl:string|null=null,localVideo:HTMLVideoElement|null=null,localRaf=0;
class LatestSource implements FrameSource {
 readonly kind='camera' as const;readonly label='PRISMA OV5640';readonly defaultMirror=false;
 current:ImageBitmap|HTMLVideoElement|null=null;arrival=0;fresh=false;hold=false;measure=false;replay=false;
 get width(){const c=this.current;return c instanceof HTMLVideoElement?c.videoWidth:c?.width||640;}
 get height(){const c=this.current;return c instanceof HTMLVideoElement?c.videoHeight:c?.height||480;}
 get frame(){if(!this.measure&&(loading||suspended||bootPhase()==='ready'||bootPhase()==='failed'||(!this.fresh&&!this.replay)||!gpuReady()))return null;this.fresh=false;frameArrival=this.arrival;return this.current;}
 update(next:ImageBitmap|HTMLVideoElement,arrival=performance.now()){if(this.hold){if(next instanceof ImageBitmap)next.close();dropped++;return;}if(this.current!==next&&this.current instanceof ImageBitmap){if(this.fresh)dropped++;this.current.close();}this.current=next;this.arrival=arrival;this.fresh=true;}
 clear(){if(this.current instanceof ImageBitmap)this.current.close();this.current=null;this.fresh=false;}
 dispose(){this.clear();}
}
const source=new LatestSource();
const fail=(message:string)=>{error=message;hintError=message;e('hint').textContent=message;e('hint').hidden=false;log('ERROR',message);if(bootPhase()==='initializing')bootError(message);};
const report=()=>({upstream:'bbc104957c522c4db95a94eb4b1ea86f5fa4d834',model:loadedModel,source:sourceMode,transport,rxFps,outputFps,displayed,rxKbps,dropped,invalid,sourceResolution:[source.width,source.height],gpuQueued:fences.length,adaptive:{enabled:autoPerf,reason:adaptReason,size:lastAdaptSize},device:deviceDiag,config:engine?.getConfig(),engine:engine?.status(),benchmark:benchRows,assessment:{rows:assessmentRows,recommended:assessmentChoice},boot:{phase:bootPhase(),completedFrames:completed},error,lastModelError});
function adapt(now:number){if(bootPhase()!=='running'||!engine||!ready||!autoPerf||loading||measuring||ab||suspended||sourceMode!=='camera'||rxFps<2||outputFps<=0||now-lastAdapt<3500)return;const s=engine.status(),size=engine.getConfig().captureSize;if(rxFps<10){e('adaptiveState').textContent='Auto · fuente lenta · '+size+' px';return;}const gpuMs=s.timing.gpuMs;stableWindows=outputFps>=Math.min(20,rxFps)*.85?stableWindows+1:0;const next=nextSize({size,gpuMs,rxFps,outFps:outputFps,ceiling:Math.min(assessmentCeiling,modelKey==='pandas'?256:192),stable:stableWindows});lastAdapt=now;if(next!==size){engine.setConfig({captureSize:next});engine.discardFeedback();lastAdaptSize=next;stableWindows=0;adaptReason=next<size?'GPU saturada':'margen disponible';log('ADAPT',size+' → '+next+' px',{reason:adaptReason,gpuMs,rxFps,outputFps});const r=e('advanced').querySelector('input') as HTMLInputElement|null;if(r){r.value=String(next);const value=r.parentElement?.querySelector('span');if(value)value.textContent=String(next);}}e('adaptiveState').textContent='Auto · '+engine.getConfig().captureSize+' px · '+adaptReason;}
function update(){if(engine&&!suspended&&!disposed)gpuReady();const now=performance.now(),dt=now-lastRx;if(dt>=1000){rxFps=received*1000/dt;rxKbps=rxBytes*8/dt;outputFps=(completed-completedWindow)*1000/dt;completedWindow=completed;received=rxBytes=rendered=0;lastRx=now;adapt(now);if(bootPhase()==='running'&&journal.live&&now-logLastSample>=2500){logLastSample=now;const st=engine?.status();log('PERF','RX / OUT',{rx:Math.round(rxFps*10)/10,out:Math.round(outputFps*10)/10,gpuMs:st?.timing.gpuMs??null,submitMs:st?.timing.cpuMs??null,drop:dropped,bad:invalid,queue:fences.length,size:engine?.getConfig().captureSize,transport});}}if(now-lastUi<250)return;lastUi=now;const s=engine?.status();e('status').textContent=(loadedModel||'NO MODEL')+' · '+transport+' · RX '+rxFps.toFixed(1)+' / OUT '+outputFps.toFixed(1)+' FPS · '+(s?.timing.gpuMs==null?'CPU submit '+(s?.timing.cpuMs.toFixed(1)||'0'):s.timing.gpuMs.toFixed(1)+' GPU')+' ms';e('readout').textContent='Fuente '+source.width+'×'+source.height+' · inferencia '+(s?.captureWidth||0)+'×'+(s?.captureHeight||0)+'\n'+rxKbps.toFixed(0)+' kbps · drops '+dropped+' · invalid '+invalid+'\n'+(s?.renderer||'')+'\nPool '+(s?.poolMegabytes.toFixed(1)||'0')+' MiB · GPU queue '+fences.length+'\n'+(error||s?.error||'')+(lastModelError?'\nModelo: '+lastModelError:'')+(benchRows.length?'\n'+benchRows.map(r=>r.width+'×'+r.height+' · '+r.msPerFrame.toFixed(1)+' ms · '+r.fps.toFixed(1)+' fps').join('\n'):'');}
function stopLocal(){cancelAnimationFrame(localRaf);if(localVideo){localVideo.pause();localVideo.removeAttribute('src');localVideo.load();localVideo=null;}if(localUrl)URL.revokeObjectURL(localUrl);localUrl=null;}
function stopCamera(){controller?.abort();controller=null;epoch++;pending=null;}
function showFrame(){if(!hintError&&displayed>0&&!loading){e('hint').hidden=true;}}
async function pump(){if(decoding)return;decoding=true;try{while(pending){const bytes=pending,arrival=pendingArrival;pending=null;const token=epoch;const decodeStarted=performance.now();let bitmap:ImageBitmap|null=null;try{bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));if(token!==epoch||sourceMode!=='camera'){bitmap.close();continue;}totalDecoded++;if(assessmentSample&&arrival>=assessmentSample.start)assessmentSample.decode.push(performance.now()-decodeStarted);source.update(bitmap,arrival);lastGoodAt=performance.now();if(bootPhase()==='initializing'&&!bootFirstFrame){bootFirstFrame=true;progress(78,'Primer JPEG decodificado');log('OK','Primer JPEG decodificado',{width:bitmap.width,height:bitmap.height,bytes:bytes.length,transport});e('bootMsg').textContent='Compilando shaders y probando inferencia real…';}}catch(err){bitmap?.close();invalid++;error=String(err);if(invalid<=3||invalid%20===0)log('WARN','JPEG decode',error);}}}finally{decoding=false;}}
function accept(bytes:Uint8Array,id:number){if(id!==epoch)return;received++;rxBytes+=bytes.length;totalReceived++;totalBytes+=bytes.length;if(assessmentSample)assessmentSample.arrivals.push(performance.now());if(pending)dropped++;pending=bytes;pendingArrival=performance.now();void pump();}
async function connect(){if(!ready||measuring||loading||suspended||disposed||bootPhase()==='failed')return;stopCamera();stopLocal();source.clear();engine?.discardFeedback();sourceMode='camera';transport='MJPEG';lastGoodAt=0;startedAt=performance.now();engine?.start();error='';hintError='';e('hint').hidden=false;e('hint').textContent='Conectando cámara…';log('INFO','Conectando cámara',{mode:(e('transport') as HTMLSelectElement).value});const id=epoch;controller=new AbortController();const signal=controller.signal,streamCtl=new AbortController();signal.addEventListener('abort',()=>streamCtl.abort(),{once:true});let timer:number;const arm=()=>{clearTimeout(timer);timer=window.setTimeout(()=>streamCtl.abort(),3500);};const url=new URL(location.href);url.port='81';url.pathname=(e('transport') as HTMLSelectElement).value==='reference'?'/stream-reference':'/stream';url.search='';url.hash='';if((e('transport') as HTMLSelectElement).value!=='jpeg'){arm();
try{await readMjpeg(url,streamCtl.signal,(bytes:Uint8Array)=>{arm();accept(bytes,id);},()=>invalid++);}catch(err){if(signal.aborted||id!==epoch)return;error='MJPEG: '+String(err)+' · fallback JPEG';log('WARN',error);}finally{clearTimeout(timer!);}
if(signal.aborted||id!==epoch)return;if(['mjpeg','reference'].includes((e('transport') as HTMLSelectElement).value)){fail('MJPEG interrumpido · revisar diagnóstico y RECONECTAR');return;}}
if(signal.aborted||id!==epoch)return;transport='JPEG';log('INFO','Transporte JPEG directo');autoRetryAt=performance.now()+5000;while(!signal.aborted&&id===epoch){if((e('transport') as HTMLSelectElement).value==='auto'&&performance.now()>=autoRetryAt&&!loading&&!measuring&&!suspended&&!assessmentActive&&bootPhase()==='running'){void connect();return;}try{const ctl=new AbortController(),abort=()=>ctl.abort();signal.addEventListener('abort',abort,{once:true});const timeout=window.setTimeout(abort,4500);let data:Uint8Array;try{const r=await fetch('/api/frame.jpg',{cache:'no-store',signal:ctl.signal});if(!r.ok)throw Error('JPEG HTTP '+r.status);data=new Uint8Array(await r.arrayBuffer());}finally{clearTimeout(timeout);signal.removeEventListener('abort',abort);}let end=data.length-1;while(end>1&&!(data[end]===217&&data[end-1]===255))end--;if(data[0]!==255||data[1]!==216||end<=1){invalid++;await new Promise(r=>setTimeout(r,50));continue;}accept(data.subarray(0,end+1),id);await new Promise(r=>setTimeout(r,0));}catch(err){if(signal.aborted||id!==epoch)return;error=String(err);await new Promise(r=>setTimeout(r,500));}}}
async function devicePerf(){
 if(diagBusy||loading||suspended||disposed||sourceMode!=='camera')return;diagBusy=true;
 const ctl=new AbortController(),timeout=window.setTimeout(()=>ctl.abort(),3000);
 try{const r=await fetch('/api/diagnostics',{cache:'no-store',signal:ctl.signal});if(!r.ok)throw Error('HTTP '+r.status);deviceDiag=await r.json();if(bootPhase()==='initializing')log('INFO','Diagnóstico ESP',deviceDiag);const q=e('quality') as HTMLSelectElement;
 if(!qualityBusy&&Number.isFinite(deviceDiag.jpeg_quality)){const v=String(deviceDiag.jpeg_quality);if(![...q.options].some(o=>o.value===v)){const o=document.createElement('option');o.value=v;o.textContent=v+' · actual';q.append(o);}q.value=v;q.disabled=false;}
 e('deviceReadout').textContent='ESP captura '+(transport==='JPEG'?deviceDiag.snapshot_capture_ms:deviceDiag.capture_wait_ms)+' ms · envío '+(transport==='JPEG'?deviceDiag.snapshot_send_ms:deviceDiag.stream_send_ms)+' ms · LCD '+deviceDiag.preview_fps+' FPS';
 }catch(err){e('deviceReadout').textContent='Diagnóstico ESP no disponible: '+String(err);if(bootPhase()==='initializing')log('WARN','Diagnóstico ESP no disponible',String(err));}finally{clearTimeout(timeout);diagBusy=false;}
}
(e('transport') as HTMLSelectElement).onchange=()=>{if(sourceMode==='camera')void connect();};
(e('quality') as HTMLSelectElement).onchange=async()=>{if(qualityBusy||sourceMode!=='camera')return;const q=e('quality') as HTMLSelectElement;qualityBusy=true;q.disabled=true;
 const ctl=new AbortController(),timer=window.setTimeout(()=>ctl.abort(),4500);
 try{const r=await fetch('/api/camera',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'quality',value:Number(q.value)}),signal:ctl.signal});if(!r.ok)throw Error('HTTP '+r.status);}
 catch(err){error='Calidad JPEG: '+String(err);}finally{clearTimeout(timer);qualityBusy=false;q.disabled=false;void devicePerf();}
};
setInterval(()=>{if(!e('panel').hidden)void devicePerf();},3500);
function slider(parent:HTMLElement,label:string,min:number,max:number,step:number,value:number,onChange:(v:number)=>void){const row=document.createElement('label'),v=document.createElement('span'),r=document.createElement('input');row.append(label,v,r);r.type='range';r.min=String(min);r.max=String(max);r.step=String(step);r.value=String(value);v.textContent=r.value;r.oninput=()=>{v.textContent=r.value;onChange(Number(r.value));};parent.append(row);}
function settings(){if(!engine)return;const c=engine.getConfig(),a=e('advanced');a.replaceChildren();slider(a,'Inferencia (px)',64,384,8,c.captureSize,v=>{autoPerf=false;(e('autoPerf') as HTMLSelectElement).value='manual';e('adaptiveState').textContent='Manual · '+v+' px';engine!.setConfig({captureSize:v});});slider(a,'Octavas',1,3,1,c.modelOctaves,v=>{autoPerf=false;(e('autoPerf') as HTMLSelectElement).value='manual';e('adaptiveState').textContent='Manual · multiescala';engine!.setConfig({modelOctaves:v});});slider(a,'Mezcla',0,1,.01,c.display.mix,v=>engine!.setConfig({display:{...engine!.getConfig().display,mix:v}}));slider(a,'Color original',0,1,.01,c.colorPreservation,v=>engine!.setConfig({colorPreservation:v}));slider(a,'Feedback',0,.75,.01,c.feedback.previous,v=>engine!.setConfig({feedback:{...engine!.getConfig().feedback,previous:v,source:1-v,enabled:!ab&&v>0}}));slider(a,'Zoom',.98,1.04,.001,c.feedback.zoom,v=>engine!.setConfig({feedback:{...engine!.getConfig().feedback,zoom:v}}));slider(a,'Rotación',-1,1,.01,c.feedback.rotate,v=>engine!.setConfig({feedback:{...engine!.getConfig().feedback,rotate:v}}));slider(a,'Fade',.7,1,.01,c.feedback.fade,v=>engine!.setConfig({feedback:{...engine!.getConfig().feedback,fade:v}}));}
async function fetchModel(name:string){
 const downloadStarted=performance.now();bootModelProgress=-1;log('INFO','Carga modelo '+name,{bytes:MODEL_BYTES[name]});
 const size=MODEL_BYTES[name],data=new Uint8Array(size),ctl=new AbortController();let timer=0,offset=0;
 const arm=()=>{clearTimeout(timer);timer=window.setTimeout(()=>ctl.abort(),15000);};arm();
 try{const r=await fetch(MODEL_ROOT+name+'.dnw',{signal:ctl.signal});if(!r.ok||!r.body)throw Error('HTTP '+r.status);
  const reader=r.body.getReader();try{while(true){const part=await reader.read();if(part.done)break;arm();if(offset+part.value.length>size)throw Error('Modelo mayor al esperado');data.set(part.value,offset);offset+=part.value.length;const pct=Math.floor(offset*100/size);e('hint').textContent='Cargando '+name+' · '+pct+'%';if(bootPhase()==='initializing'){progress(20+pct*.42,'Modelo '+name+' · '+pct+'%');const bucket=Math.floor(pct/25);if(bucket>bootModelProgress){bootModelProgress=bucket;log('INFO','Modelo descargado '+pct+'%',{bytes:offset});}}}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  if(offset!==size||String.fromCharCode(...data.subarray(0,4))!=='DNW1')throw Error('Modelo incompleto o formato incorrecto');
  log('OK','DNW validado',{name,bytes:size,ms:Math.round(performance.now()-downloadStarted)});return data.buffer;
 }finally{clearTimeout(timer);}
}
async function loadModel(name:string){
 if(!engine||measuring||loading||!['pandas','four','eyeballs'].includes(name))return;
 loading=true;modelSelect.disabled=true;const previous=modelKey;lastModelError='';if(sourceMode==='camera')stopCamera();
 e('hint').textContent='Cargando '+name+'…';e('hint').hidden=false;
 try{
  const buffer=await fetchModel(name);if(disposed||bootPhase()==='failed')return;if(bootPhase()==='initializing')progress(65,'Subiendo pesos a GPU');const gpuStart=performance.now();const model=engine.loadModelFromBuffer(buffer);log('OK','Modelo en GPU',{name:model.name,params:model.parameterCount,ms:Math.round(performance.now()-gpuStart)});if(bootPhase()==='initializing'){bootLoaded=true;progress(70,'Conectando OV5640');}loadedModel=model.name;modelKey=name;if(bootPhase()==='running'&&previous!==name)assessmentCeiling=384;
  error='';hintError='';ab=false;engine.setConfig({processor:'model',feedback:{...engine.getConfig().feedback,enabled:engine.getConfig().feedback.previous>0}});
  e('ab').textContent='A/B · EFFECT';e('ab').setAttribute('aria-pressed','false');const p=e('modelControls');p.replaceChildren();
  modelControls=[...model.controls];const preset=e('stylePreset') as HTMLSelectElement;preset.replaceChildren(new Option('Original del modelo','default'),...model.controls.map((c,i)=>new Option(c.label+' · intenso',String(i))));preset.onchange=()=>{const index=preset.value==='default'?-1:Number(preset.value);const values=modelControls.map((c,i)=>index<0?c.default:i===index?c.max:c.min);engine!.setConfig({modelControls:values});engine!.discardFeedback();p.querySelectorAll('input').forEach((r,i)=>{r.value=String(values[i]);const v=r.parentElement?.querySelector('span');if(v)v.textContent=r.value;});source.fresh=true;};
  model.controls.forEach((c,i)=>slider(p,c.label,c.min,c.max,.01,c.default,v=>{const values=[...engine!.getConfig().modelControls];values[i]=v;engine!.setConfig({modelControls:values});preset.value='';source.fresh=true;}));
  if(autoPerf){const initial=name==='pandas'?128:96;engine.setConfig({captureSize:initial,modelOctaves:1});lastAdapt=performance.now();lastAdaptSize=initial;stableWindows=0;adaptReason='inicio de modelo';settings();e('adaptiveState').textContent='Auto · '+initial+' px';}
  if(name==='four'||name==='eyeballs'){preset.value='0';preset.dispatchEvent(new Event('change'));}
  source.fresh=true;ready=true;if(!suspended)engine.start();
 }catch(err){lastModelError='Carga de '+name+': '+String(err);log('ERROR',lastModelError);if(previous){modelSelect.value=previous;error=lastModelError;hintError='';}else fail('DreamNet: '+String(err));}
 finally{loading=false;modelSelect.disabled=false;}
 if(ready&&!controller&&sourceMode==='camera'&&!suspended&&!disposed&&bootPhase()!=='failed')void connect();
}
async function localFile(file:File){if(!ready||measuring||loading||suspended||disposed)return;stopCamera();stopLocal();source.clear();engine?.discardFeedback();hintError='';error='';transport='LOCAL';sourceMode=file.type.startsWith('video/')?'video':'image';try{if(sourceMode==='image'){source.update(await createImageBitmap(file));const tick=()=>{source.fresh=true;localRaf=requestAnimationFrame(tick);};localRaf=requestAnimationFrame(tick);}else{localUrl=URL.createObjectURL(file);const v=document.createElement('video');v.src=localUrl;v.muted=true;v.playsInline=true;v.loop=true;localVideo=v;await v.play();let last=-1;const tick=()=>{if(v.readyState>=2&&v.currentTime!==last){last=v.currentTime;source.update(v);}localRaf=requestAnimationFrame(tick);};localRaf=requestAnimationFrame(tick);}showFrame();}catch(err){fail(String(err));}}
async function benchmark(){if(!engine||!source.current||measuring||loading||ab||suspended||disposed)return;measuring=true;source.hold=true;source.measure=true;(e('bench') as HTMLButtonElement).disabled=true;modelSelect.disabled=true;try{benchRows=await engine.benchmark([96,128,160,192,256],4);}catch(err){error=String(err);}finally{clearFences();source.hold=false;source.measure=false;source.fresh=true;measuring=false;(e('bench') as HTMLButtonElement).disabled=false;modelSelect.disabled=false;update();}}
function reveal(){stage.classList.add('visible');clearTimeout(hide);hide=window.setTimeout(()=>{if(e('panel').hidden)stage.classList.remove('visible');},2800);}let hide=0;stage.addEventListener('pointermove',reveal);stage.addEventListener('pointerdown',reveal);
(e('autoPerf') as HTMLSelectElement).onchange=()=>{autoPerf=(e('autoPerf') as HTMLSelectElement).value==='auto';lastAdapt=performance.now();stableWindows=0;if(autoPerf&&engine)engine.setConfig({modelOctaves:1});e('adaptiveState').textContent=autoPerf?'Auto · calibrando':'Manual';};
e('settings').onclick=()=>{e('panel').hidden=!e('panel').hidden;if(!e('panel').hidden)void devicePerf();reveal();};e('close').onclick=()=>{e('panel').hidden=true;reveal();};e('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await stage.requestFullscreen();}catch{stage.classList.toggle('immersive');}reveal();};
e('ab').onclick=()=>{if(!engine||!ready||loading||measuring)return;ab=!ab;engine.setConfig({processor:ab?'off':'model',feedback:{...engine.getConfig().feedback,enabled:!ab&&engine.getConfig().feedback.previous>0}});engine.discardFeedback();e('ab').textContent=ab?'A/B · ORIGINAL':'A/B · EFFECT';e('ab').setAttribute('aria-pressed',String(ab));source.fresh=true;};e('reset').onclick=()=>engine?.discardFeedback();e('reconnect').onclick=()=>void connect();e('camera').onclick=()=>void connect();e('bench').onclick=()=>void benchmark();modelSelect.onchange=()=>void loadModel(modelSelect.value);(e('sourceFile') as HTMLInputElement).onchange=ev=>{const f=(ev.target as HTMLInputElement).files?.[0];if(f)void localFile(f);};e('save').onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify(report(),null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download='prisma-dreamnet.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
function suspend(){if(suspended||disposed)return;log('INFO','Navegador suspendido');suspended=true;stopCamera();engine?.stop();if(localVideo)localVideo.pause();}
function resume(){if(!suspended||disposed)return;suspended=false;log('INFO','Navegador reanudado');if(!ready)return;if(sourceMode==='camera')void connect();else{if(localVideo)void localVideo.play().catch(err=>fail(String(err)));source.fresh=true;engine?.start();}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();else resume();});
window.addEventListener('pagehide',event=>{if(event.persisted){suspend();return;}disposed=true;stopCamera();stopLocal();clearFences();engine?.dispose();});
window.addEventListener('pageshow',event=>{if(event.persisted)resume();});
setInterval(()=>{if(disposed||suspended)return;update();if(ready&&sourceMode==='camera'&&startedAt&&performance.now()-(lastGoodAt||startedAt)>4500&&!loading&&!measuring){e('hint').textContent='Video sin frames recientes · RECONECTAR';e('hint').hidden=false;}},500);reveal();
// Explicit startup: no camera or GPU work before INICIALIZAR.
bootSelect.value=Math.min(window.innerWidth,window.innerHeight)<600?'pandas':'four';
log('INFO','PRISMA PC004B1B / inicialización disponible',{browser:navigator.userAgent,screen:[innerWidth,innerHeight],dpr:devicePixelRatio,hardwareConcurrency:navigator.hardwareConcurrency});
const navTiming=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
if(navTiming)log('PERF','Carga de página',{htmlMs:Math.round(navTiming.responseEnd),ttfbMs:Math.round(navTiming.responseStart-navTiming.requestStart),uiReadyMs:Math.round(performance.now()),bytes:navTiming.transferSize,resources:performance.getEntriesByType('resource').map(x=>{const r=x as PerformanceResourceTiming;return {path:new URL(r.name).pathname,ms:Math.round(r.duration),bytes:r.transferSize};})});
bootInit.onclick=()=>void initialize();e('bootReassess').onclick=()=>void initialize();(e('bootTransport') as HTMLSelectElement).onchange=()=>{if(bootPhase()==='ready'){bootStart.disabled=(e('bootTransport') as HTMLSelectElement).value!==(e('transport') as HTMLSelectElement).value||bootSelect.value!==modelKey;e('bootMsg').textContent=bootStart.disabled?'Transporte cambiado: RECALIBRAR.':'Configuración calibrada.';}};bootSelect.onchange=()=>{if(bootPhase()==='ready'){bootStart.disabled=bootSelect.value!==modelKey||(e('bootTransport') as HTMLSelectElement).value!==(e('transport') as HTMLSelectElement).value;e('bootMsg').textContent=bootStart.disabled?'Modelo cambiado: RECALIBRAR antes de iniciar.':'Configuración calibrada. Listo para iniciar.';}};
bootStart.onclick=()=>{
 if(bootPhase()!=='ready'||!engine||bootSelect.value!==modelKey||(e('bootTransport') as HTMLSelectElement).value!==(e('transport') as HTMLSelectElement).value)return;if(engine.ctx.gl.isContextLost()){phase('initializing');bootError('Contexto GPU perdido. Reintentá la inicialización.');return;}
 const keep=(e('bootDebug') as HTMLInputElement).checked;
 log('OK','INICIAR PSYCHO',{runtimeDebug:keep});
 journal.setLive(keep);phase('running');(e('liveDebug') as HTMLInputElement).checked=keep;
 e('boot').hidden=true;e('runtimeLog').hidden=!keep;syncLog();
 source.fresh=true;engine.discardFeedback();engine.start();void connect();lastAdapt=performance.now();reveal();
};
e('bootCopy').onclick=()=>void copyLog(logText);e('bootDownload').onclick=exportLog;
e('runtimeCopy').onclick=()=>void copyLog(runtimeText);e('logClose').onclick=()=>{e('runtimeLog').hidden=true;};
e('logToggle').onclick=()=>{e('runtimeLog').hidden=!e('runtimeLog').hidden;syncLog();reveal();};
(e('liveDebug') as HTMLInputElement).onchange=ev=>{const enabled=(ev.target as HTMLInputElement).checked;journal.setLive(enabled);if(enabled)log('INFO','Debug de ejecución activado');syncLog();};
window.addEventListener('error',ev=>log('ERROR','window.error',ev.message));
window.addEventListener('unhandledrejection',ev=>log('ERROR','unhandled rejection',String(ev.reason)));
async function initialize(){
 if(bootPhase()==='initializing'||bootPhase()==='running'||loading)return;
 if(engine?.ctx.gl.isContextLost()){location.reload();return;}
 (e('transport') as HTMLSelectElement).value=(e('bootTransport') as HTMLSelectElement).value;const token=++bootGeneration;phase('initializing');bootInit.disabled=true;bootStart.disabled=true;bootSelect.disabled=true;(e('bootTransport') as HTMLSelectElement).disabled=true;
 bootStarted=performance.now();bootLastProgress=0;assessmentRows=[];assessmentChoice=null;assessmentCeiling=384;assessmentActive=false;assessmentSample=null;e('assessment').hidden=true;e('bootReassess').hidden=true;e('assessmentRows').replaceChildren();bootFirstFrame=bootLoaded=bootWarmed=false;bootRenderBaseline=displayed;bootCompletedBaseline=completed;bootLastLog=0;ready=false;error='';hintError='';stopCamera();source.clear();clearFences();
 progress(5,'Preparando WebGL2');e('bootMsg').textContent='Verificando GPU y recursos…';log('INFO','INICIALIZAR',{model:bootSelect.value});
 try{
  if(!engine){engine=new Engine(canvas);engine.setSource(source);}
  engine.stop();engine.setConfig({...DEFAULT_CONFIG,processor:'off',captureSize:128,modelOctaves:1,mirror:false,feedback:{...DEFAULT_CONFIG.feedback,previous:.24,source:.76}});
  const caps=engine.ctx.caps;log('OK','WebGL2 disponible',{renderer:caps.rendererName,maxTextureSize:caps.maxTextureSize,maxArrayLayers:caps.maxArrayLayers,maxDrawBuffers:caps.maxDrawBuffers,gpuTimer:!!caps.timerQuery});progress(15,'GPU detectada');
  engine.onStatus=s=>{if(s.error){fail(s.error);}else if(!measuring){rendered++;displayed++;markGpu();lastFrameAt=performance.now();if(!loading)showFrame();}update();};
  settings();modelSelect.value=bootSelect.value;
  // Let the browser paint the loading window before shader or model work.
  await new Promise(r=>setTimeout(r,40));if(token!==bootGeneration)return;
  await devicePerf();if(token!==bootGeneration)return;
  await loadModel(modelSelect.value);
  if(token!==bootGeneration||!bootLoaded||!ready){if(bootPhase()==='initializing')bootError(lastModelError||'No se pudo cargar el modelo');return;}
  const deadline=performance.now()+45000;
  while(token===bootGeneration&&bootPhase()==='initializing'){
   if(!suspended){gpuReady();const done=completed-bootCompletedBaseline;
    if(bootFirstFrame&&done>=3&&displayed-bootRenderBaseline>=3){
     const gl=engine.ctx.gl;if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('GPU no completó correctamente el warm-up');
     bootWarmed=true;log('OK','Warm-up GPU completado',{frames:done,elapsedMs:Math.round(performance.now()-bootStarted),capture:engine.getConfig().captureSize,gpuMs:engine.status().timing.gpuMs,submitMs:engine.status().timing.cpuMs});
     await runAssessment(token);if(token!==bootGeneration||bootPhase()!=='initializing')return;
     engine.stop();stopCamera();await wait(1200);if(token!==bootGeneration||bootPhase()!=='initializing')return;progress(100,'Inicialización y assessment completos');phase('ready');bootStart.disabled=false;bootInit.disabled=true;bootSelect.disabled=false;(e('bootTransport') as HTMLSelectElement).disabled=false;e('bootReassess').hidden=false;e('bootMsg').textContent='Assessment completo. Revisá los valores recomendados o recalibrá otro modelo antes de INICIAR PSYCHO.';return;
    }
    if(bootFirstFrame){progress(78+Math.min(3,done)*2,'Prueba GPU · '+Math.min(3,done)+'/3');}
    if(performance.now()-bootLastLog>3000){bootLastLog=performance.now();log('INFO','Warm-up',{jpeg:bootFirstFrame,submitted:displayed-bootRenderBaseline,completed:done,transport,invalid,error});}
    if(performance.now()>deadline)throw Error('Tiempo agotado esperando JPEG / inferencia GPU. Revisá el log y reintentá.');
   }
   await new Promise(r=>setTimeout(r,100));
  }
 }catch(err){if(token===bootGeneration)bootError(String(err));}
}

const wait=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const round=(n:number|null|undefined,d=1)=>n==null||!Number.isFinite(n)?null:Number(n.toFixed(d));
function renderAssessment(){
 const tbody=e('assessmentRows');tbody.replaceChildren();
 const label:Record<string,string>={green:'BUENO',yellow:'MEDIO',red:'BAJO',unknown:'SIN DATO'};
 for(const r of assessmentRows){const tr=document.createElement('tr');const vals=[[''+(r.processor==='off'?'Original · Q'+(r.jpegQuality??'?'):(r.isolated?'GPU local ':'En vivo ')+r.width+'×'+r.height+' / '+r.octaves+' oct.'),''],[r.isolated?'—':r.rxFps.toFixed(1),r.levels.rx],[r.outFps.toFixed(1),r.levels.out],[r.utilization==null?'—':(r.utilization*100).toFixed(0),r.levels.utilization],[r.gapP95==null?'—':r.gapP95.toFixed(0),r.levels.gap],[r.gpuMs==null?'—':r.gpuMs.toFixed(1),r.levels.gpu],[r.completionP95==null?'—':r.completionP95.toFixed(0),r.levels.completion],[r.decodeP95==null?'—':r.decodeP95.toFixed(1),r.levels.decode],[r.badRate==null?'—':(r.badRate*100).toFixed(1),r.levels.invalid],[r.poolMiB==null?'—':r.poolMiB.toFixed(1),''],[label[r.status],r.status]];for(const [value,level] of vals){const td=document.createElement('td');td.textContent=value;td.className=level?'perf-'+level:'';tr.append(td);}tbody.append(tr);}
}
function assertAssessment(token:number){if(token!==bootGeneration||bootPhase()!=='initializing'||disposed||suspended||engine?.ctx.gl.isContextLost())throw Error('Assessment interrumpido; reintentá con la pestaña visible');}
async function drainAssessment(token:number){
 engine!.stop();const until=performance.now()+5000;while(fences.length){assertAssessment(token);gpuReady();if(performance.now()>until)throw Error('GPU no vació su cola');await wait(16);}
}
async function measureCandidate(token:number,processor:'off'|'model',size:number,octaves:number,feedback:any,isolated=false){
 assertAssessment(token);await drainAssessment(token);assertAssessment(token);
 engine!.setConfig({processor,captureSize:size,modelOctaves:octaves,feedback:{...feedback,enabled:processor==='model'&&feedback.enabled}});engine!.discardFeedback();source.fresh=true;engine!.start();
 const warm=performance.now(),base=completed;
 while(performance.now()-warm<650||completed-base<2){assertAssessment(token);gpuReady();if(performance.now()-warm>10000)throw Error('Sin frames de warm-up en '+size+' px');await wait(16);}
 await drainAssessment(token);assertAssessment(token);
 const start=performance.now(),rx=totalReceived,bytes=totalBytes,decoded=totalDecoded,drop=dropped,bad=invalid,done=completed,mode=transport;
 assessmentSample={start,isolated,completions:[],latencies:[],decode:[],arrivals:[]};const sample=assessmentSample;
 source.fresh=false;engine!.start();
 const windowMs=2600;
 try{while(performance.now()-start<windowMs){assertAssessment(token);gpuReady();await wait(16);}
  const duration=performance.now()-start,n=sample.completions.length,rxCount=totalReceived-rx,st=engine!.status();
  const gaps=sample.completions.slice(1).map((t:number,i:number)=>t-sample.completions[i]);
  const rxGaps=sample.arrivals.slice(1).map((t:number,i:number)=>t-sample.arrivals[i]);
  const row=assess({processor,model:modelKey,size,octaves,width:st.captureWidth,height:st.captureHeight,sourceWidth:source.width,sourceHeight:source.height,transport:isolated?'GPU LOCAL':mode,transportChanged:!isolated&&mode!==transport,isolated,jpegQuality:deviceDiag?.jpeg_quality??null,durationMs:round(duration),received:rxCount,decoded:isolated?0:sample.decode.length,completed:n,rxFps:rxCount*1000/duration,outFps:n*1000/duration,invalid:invalid-bad,dropped:dropped-drop,rxKbps:round((totalBytes-bytes)*8/duration),jpegMeanBytes:rxCount?round((totalBytes-bytes)/rxCount):null,gapP95:percentile(gaps,.95),rxGapP95:percentile(rxGaps,.95),completionP50:percentile(sample.latencies,.5),completionP95:percentile(sample.latencies,.95),decodeP50:percentile(sample.decode,.5),decodeP95:percentile(sample.decode,.95),gpuMs:st.timing.gpuMs!=null&&st.timing.gpuMs>0?round(st.timing.gpuMs):null,cpuSubmitMs:round(st.timing.cpuMs),poolMiB:round(st.poolMegabytes)});
  if(isolated){row.levels.rx='unknown';row.levels.utilization='unknown';row.levels.invalid='unknown';row.utilization=null;row.badRate=null;row.status=row.outFps>=18&&row.gapP95!=null&&row.gapP95<=80?'green':row.outFps>=10&&row.gapP95!=null&&row.gapP95<=150?'yellow':'red';}else if(row.transportChanged||rxCount<3){row.status='unknown';log('WARN','Muestra de fuente insuficiente o transporte cambió; no evaluar GPU por esta fila');}
  assessmentRows.push(row);renderAssessment();log('ASSESS',processor+' '+size+' px / '+octaves+' oct.',row);return row;
 }finally{assessmentSample=null;await drainAssessment(token);if(!isolated)await devicePerf();}
}
async function setAssessmentQuality(token:number,value:number){
 assertAssessment(token);await drainAssessment(token);const ctl=new AbortController(),timer=window.setTimeout(()=>ctl.abort(),4500);
 try{const r=await fetch('/api/camera',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'quality',value}),signal:ctl.signal});if(!r.ok)throw Error('HTTP '+r.status);const result=await r.json();if(result.quality!==value)throw Error('El sensor no confirmó JPEG '+value);deviceDiag={...deviceDiag,jpeg_quality:result.quality};log('ASSESS','Calidad JPEG confirmada',value);await wait(350);}
 finally{clearTimeout(timer);}
}
async function runAssessment(token:number){
 assessmentActive=true;e('assessment').hidden=false;e('assessmentSummary').textContent='Midiendo fuente original y modelo seleccionado. Mantené la cámara en una escena representativa.';e('bootMsg').textContent='Assessment en curso · no cierres esta pestaña';
 const original=engine!.getConfig(),feedback={...original.feedback};const sizes=modelKey==='pandas'?[64,96,128,160,192,256]:[64,80,96,128,160,192];
 try{
  progress(85,'Assessment · video original');let baseline=await measureCandidate(token,'off',128,1,feedback);
  const initialQuality=baseline.jpegQuality;
  if(Number.isInteger(initialQuality)&&initialQuality>=10&&initialQuality<=40&&(baseline.rxFps<18||baseline.rxGapP95>150)){
   for(const quality of [18,24].filter(q=>q!==initialQuality)){
    assertAssessment(token);progress(85,'Assessment · JPEG '+quality);
    try{await setAssessmentQuality(token,quality);}catch(err){log('WARN','No se pudo ajustar JPEG',String(err));await devicePerf();break;}
    const candidate=await measureCandidate(token,'off',128,1,feedback);
    if(!candidate.transportChanged&&candidate.transport===baseline.transport&&candidate.received>=3&&candidate.rxFps>=baseline.rxFps*1.15&&candidate.rxFps>=baseline.rxFps+.5&&candidate.badRate<=Math.max(baseline.badRate??0,.01))baseline=candidate;
   }
   if(deviceDiag?.jpeg_quality!==baseline.jpegQuality)await setAssessmentQuality(token,baseline.jpegQuality);
   await devicePerf();log('ASSESS','JPEG recomendado por comparación',{initial:initialQuality,recommended:baseline.jpegQuality,rxFps:baseline.rxFps});
  }
  await drainAssessment(token);assertAssessment(token);
  if(!source.current)throw Error('No hay frame válido para la prueba GPU independiente');
  stopCamera();source.hold=true;source.replay=true;
  log('ASSESS','GPU independiente: mismo frame local, streaming detenido');
  try{for(let i=0;i<sizes.length;i++){
   progress(86+Math.floor(i*10/sizes.length),'Assessment GPU local · '+sizes[i]+' px');
   const row=await measureCandidate(token,'model',sizes[i],1,feedback,true);
   const tested=assessmentRows.filter(r=>r.isolated);
   if(tested.length>=2&&tested.slice(-2).every(r=>r.outFps<8)){log('WARN','Resoluciones superiores omitidas por GPU lenta');break;}
  }}finally{source.hold=false;source.replay=false;}
  const gpuChoice=recommend(assessmentRows.filter(r=>r.isolated));
  if(!gpuChoice)throw Error('No hubo suficientes frames GPU para recomendar');
  // Reopen the camera and test the chosen GPU configuration in the actual live pipeline.
  progress(97,'Verificación en vivo · '+gpuChoice.size+' px');void connect();
  let live:any;try{live=await measureCandidate(token,'model',gpuChoice.size,1,feedback);}catch(err){assertAssessment(token);log('WARN','Verificación en vivo no disponible; GPU sí evaluada',String(err));live={rxFps:0,outFps:0,transport,jpegQuality:deviceDiag?.jpeg_quality??null,status:'unknown',unavailable:true};}
  const choice={...gpuChoice,live,rxFps:live.rxFps,outFps:live.outFps,transport:live.transport,jpegQuality:live.jpegQuality,status:live.status,localGpuFps:gpuChoice.outFps,localGpuMs:gpuChoice.gpuMs};
  assessmentChoice=choice;assessmentCeiling=choice.size;lastAdaptSize=choice.size;const q=e('quality') as HTMLSelectElement;if(choice.jpegQuality!=null)q.value=String(choice.jpegQuality);
  engine!.setConfig({...original,processor:'model',captureSize:choice.size,modelOctaves:choice.octaves,feedback});engine!.discardFeedback();settings();e('adaptiveState').textContent='Auto · calibrado '+choice.size+' px';adaptReason='assessment';
  const verdict=choice.status==='green'?'BUENO':choice.status==='yellow'?'MEDIO':choice.status==='red'?'BAJO':'SIN DATO';
  const limit=(baseline.rxFps<10||choice.rxFps<10||choice.status==='unknown')?'Fuente inestable: recomendación de resolución basada en GPU local, no en la caída de red.':choice.outFps<baseline.outFps*.75?'GPU limita el procesamiento. '+(modelKey==='pandas'?'Ya estás usando el modelo liviano.':'Si necesitás más fluidez, recalibrá Pandas Lite.')+'':'Fuente y GPU razonablemente equilibradas.';
  e('assessmentSummary').className='perf-'+choice.status;e('assessmentSummary').textContent='RECOMENDADO · '+verdict+'\n'+modelKey+' · '+choice.width+'×'+choice.height+' px · '+choice.octaves+' octava\n'+choice.localGpuFps.toFixed(1)+' FPS GPU local · '+(choice.live.unavailable?'video en vivo no evaluado':choice.outFps.toFixed(1)+' FPS completos en vivo / '+choice.rxFps.toFixed(1)+' FPS recibidos')+'\nCaptura '+choice.sourceWidth+'×'+choice.sourceHeight+' · '+choice.transport+' · JPEG '+(choice.jpegQuality??'sin dato')+'\nGPU '+(choice.gpuMs??'sin dato')+' ms · finalización P95 '+(round(choice.completionP95)??'—')+' ms · decode P95 '+(round(choice.decodeP95)??'—')+' ms\nMezcla '+Math.round(original.display.mix*100)+'% · feedback '+Math.round(feedback.previous*100)+'% · color original '+Math.round(original.colorPreservation*100)+'% (valores del preset, no optimización estética)\n'+limit;
  log('ASSESS','Configuración recomendada',{model:modelKey,size:choice.size,width:choice.width,height:choice.height,octaves:choice.octaves,jpegQuality:choice.jpegQuality,transport:choice.transport,status:choice.status,outFps:choice.outFps,rxFps:choice.rxFps,feedback:feedback.previous,mix:original.display.mix,colorPreservation:original.colorPreservation,reason:limit,localGpuFps:choice.localGpuFps,localGpuMs:choice.localGpuMs});
 }finally{assessmentSample=null;assessmentActive=false;engine?.stop();}
}
