// PRISMA transport/UI adapter. The neural engine and all GPU kernels are original upstream code.
import {Engine, DEFAULT_CONFIG} from '../.upstream/waking-dream/src/pipeline/engine';
import type {FrameSource} from '../.upstream/waking-dream/src/pipeline/sources';
import {readMjpeg} from '../browser/sources/mjpeg.mjs';
import {nextSize} from '../browser/core/adaptive.mjs';
import {createBootLog} from '../browser/core/boot-log.mjs';
// No automatic assessment: network tests live in Admin.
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
function debugEnabled(){return (e(bootPhase()==='running'?'liveDebug':'bootDebug') as HTMLInputElement).checked;}
function log(level:string,message:string,detail?:any){if(!debugEnabled())return;if(journal.write(level,message,detail))syncLog();}
function progress(p:number,label:string){bootLastProgress=Math.max(bootLastProgress,Math.min(100,Math.round(p)));(e('bootProgress') as HTMLProgressElement).value=bootLastProgress;e('bootPercent').textContent=bootLastProgress+'%';e('bootStep').textContent=label;}
function phase(p:string){journal.setPhase(p);e('boot').dataset.phase=p;}
function bootError(msg:string){if(bootPhase()!=='initializing')return;phase('failed');bootGeneration++;stopCamera();engine?.stop();bootInit.disabled=false;bootInit.textContent='REINTENTAR';bootStart.disabled=true;bootSelect.disabled=false;(e('bootVideo') as HTMLButtonElement).disabled=true;e('bootMsg').textContent=msg;e('bootStep').textContent='Inicialización interrumpida';log('ERROR',msg);}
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
 get frame(){if(!this.measure&&(loading||suspended||bootPhase()==='loaded'||bootPhase()==='failed'||(!this.fresh&&!this.replay)||!gpuReady()))return null;this.fresh=false;frameArrival=this.arrival;return this.current;}
 update(next:ImageBitmap|HTMLVideoElement,arrival=performance.now()){if(this.hold){if(next instanceof ImageBitmap)next.close();dropped++;return;}if(this.current!==next&&this.current instanceof ImageBitmap){if(this.fresh)dropped++;this.current.close();}this.current=next;this.arrival=arrival;this.fresh=true;}
 clear(){if(this.current instanceof ImageBitmap)this.current.close();this.current=null;this.fresh=false;}
 dispose(){this.clear();}
}
const source=new LatestSource();
const fail=(message:string)=>{error=message;hintError=message;e('hint').textContent=message;e('hint').hidden=false;log('ERROR',message);if(bootPhase()==='initializing')bootError(message);else if(bootPhase()==='video-starting'||bootPhase()==='video-ready'){engine?.stop();stopCamera();phase('loaded');(e('bootVideo') as HTMLButtonElement).disabled=false;bootStart.disabled=true;e('bootMsg').textContent=message;}};
const report=()=>({upstream:'bbc104957c522c4db95a94eb4b1ea86f5fa4d834',model:loadedModel,source:sourceMode,transport,rxFps,outputFps,displayed,rxKbps,dropped,invalid,sourceResolution:[source.width,source.height],gpuQueued:fences.length,adaptive:{enabled:autoPerf,reason:adaptReason,size:lastAdaptSize},device:deviceDiag,config:engine?.getConfig(),engine:engine?.status(),benchmark:benchRows,assessment:{rows:assessmentRows,recommended:assessmentChoice},boot:{phase:bootPhase(),completedFrames:completed},error,lastModelError});
function adapt(now:number){if(bootPhase()!=='running'||!engine||!ready||!autoPerf||loading||measuring||ab||suspended||sourceMode!=='camera'||rxFps<2||outputFps<=0||now-lastAdapt<3500)return;const s=engine.status(),size=engine.getConfig().captureSize;if(rxFps<10){e('adaptiveState').textContent='Auto · fuente lenta · '+size+' px';return;}const gpuMs=s.timing.gpuMs;stableWindows=outputFps>=Math.min(20,rxFps)*.85?stableWindows+1:0;const next=nextSize({size,gpuMs,rxFps,outFps:outputFps,ceiling:Math.min(assessmentCeiling,modelKey==='pandas'?256:192),stable:stableWindows});lastAdapt=now;if(next!==size){engine.setConfig({captureSize:next});engine.discardFeedback();lastAdaptSize=next;stableWindows=0;adaptReason=next<size?'GPU saturada':'margen disponible';log('ADAPT',size+' → '+next+' px',{reason:adaptReason,gpuMs,rxFps,outputFps});const r=e('advanced').querySelector('input') as HTMLInputElement|null;if(r){r.value=String(next);const value=r.parentElement?.querySelector('span');if(value)value.textContent=String(next);}}e('adaptiveState').textContent='Auto · '+engine.getConfig().captureSize+' px · '+adaptReason;}
function update(){if(engine&&!suspended&&!disposed)gpuReady();const now=performance.now(),dt=now-lastRx;if(dt>=1000){rxFps=received*1000/dt;rxKbps=rxBytes*8/dt;outputFps=(completed-completedWindow)*1000/dt;completedWindow=completed;received=rxBytes=rendered=0;lastRx=now;adapt(now);if(bootPhase()==='running'&&journal.live&&now-logLastSample>=2500){logLastSample=now;const st=engine?.status();log('PERF','RX / OUT',{rx:Math.round(rxFps*10)/10,out:Math.round(outputFps*10)/10,gpuMs:st?.timing.gpuMs??null,submitMs:st?.timing.cpuMs??null,drop:dropped,bad:invalid,queue:fences.length,size:engine?.getConfig().captureSize,transport});}}if(!debugEnabled()||now-lastUi<1000)return;lastUi=now;const s=engine?.status();e('status').textContent=(loadedModel||'NO MODEL')+' · '+transport+' · RX '+rxFps.toFixed(1)+' / OUT '+outputFps.toFixed(1)+' FPS · '+(s?.timing.gpuMs==null?'CPU submit '+(s?.timing.cpuMs.toFixed(1)||'0'):s.timing.gpuMs.toFixed(1)+' GPU')+' ms';e('readout').textContent='Fuente '+source.width+'×'+source.height+' · inferencia '+(s?.captureWidth||0)+'×'+(s?.captureHeight||0)+'\n'+rxKbps.toFixed(0)+' kbps · drops '+dropped+' · invalid '+invalid+'\n'+(s?.renderer||'')+'\nPool '+(s?.poolMegabytes.toFixed(1)||'0')+' MiB · GPU queue '+fences.length+'\n'+(error||s?.error||'')+(lastModelError?'\nModelo: '+lastModelError:'')+(benchRows.length?'\n'+benchRows.map(r=>r.width+'×'+r.height+' · '+r.msPerFrame.toFixed(1)+' ms · '+r.fps.toFixed(1)+' fps').join('\n'):'');}
function stopLocal(){cancelAnimationFrame(localRaf);if(localVideo){localVideo.pause();localVideo.removeAttribute('src');localVideo.load();localVideo=null;}if(localUrl)URL.revokeObjectURL(localUrl);localUrl=null;}
function stopCamera(){controller?.abort();controller=null;epoch++;pending=null;}
function showFrame(){if(!hintError&&displayed>0&&!loading){e('hint').hidden=true;}}
async function pump(){if(decoding)return;decoding=true;try{while(pending){const bytes=pending,arrival=pendingArrival;pending=null;const token=epoch;const decodeStarted=performance.now();let bitmap:ImageBitmap|null=null;try{bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));if(token!==epoch||sourceMode!=='camera'){bitmap.close();continue;}totalDecoded++;if(assessmentSample&&arrival>=assessmentSample.start)assessmentSample.decode.push(performance.now()-decodeStarted);source.update(bitmap,arrival);lastGoodAt=performance.now();if(bootPhase()==='video-starting'&&!bootFirstFrame){bootFirstFrame=true;log('OK','Primer JPEG decodificado',{width:bitmap.width,height:bitmap.height,bytes:bytes.length,elapsedMs:Math.round(performance.now()-videoStarted)});}}catch(err){bitmap?.close();invalid++;error=String(err);if(invalid<=3||invalid%20===0)log('WARN','JPEG decode',error);}}}finally{decoding=false;}}
function accept(bytes:Uint8Array,id:number){if(id!==epoch)return;received++;rxBytes+=bytes.length;totalReceived++;totalBytes+=bytes.length;if(assessmentSample)assessmentSample.arrivals.push(performance.now());if(pending)dropped++;pending=bytes;pendingArrival=performance.now();void pump();}
async function connect(){
 if(!ready||loading||measuring||disposed||suspended||!['video-starting','video-ready','running'].includes(bootPhase()))return;
 stopCamera();stopLocal();source.clear();engine?.stop();engine?.discardFeedback();sourceMode='camera';transport='MJPEG';lastGoodAt=0;startedAt=performance.now();error='';hintError='';e('hint').hidden=false;e('hint').textContent='Inicializando OV5640…';
 const id=epoch,ctl=new AbortController();controller=ctl;const signal=ctl.signal;let timedOut=false,stageName='CAMERA PREPARE',timer=0;
 const arm=(ms:number)=>{clearTimeout(timer);timer=window.setTimeout(()=>{timedOut=true;ctl.abort();},ms);};
 try{
  log('INFO','CAMERA PREPARE · inicialización y captura local');
  arm(25000);
  const r=await fetch('/api/video/start',{method:'POST',cache:'no-store',signal});
  if(!r.ok)throw Error('HTTP '+r.status+' '+(await r.text()).slice(0,180));
  const prepared=await r.json();clearTimeout(timer);
  if(id!==epoch||signal.aborted)return;
  log(prepared.ready?'OK':'ERROR','CAMERA PREPARE',prepared);
  if(!prepared.ready)throw Error('OV5640 '+prepared.phase+' · init='+prepared.initResult+' capture='+prepared.captureResult);
  const url=new URL('/stream',location.origin);url.port=String(prepared.streamPort);
  stageName='MJPEG';e('hint').textContent='Cámara lista · abriendo MJPEG…';log('INFO','ABRIR MJPEG',{port:prepared.streamPort,bytes:prepared.bytes});engine?.start();
  arm(15000);
  await readMjpeg(url,signal,(bytes:Uint8Array)=>{clearTimeout(timer);accept(bytes,id);},()=>invalid++, (r:Response)=>log('OK','Cabecera MJPEG',{cameraInitMs:r.headers.get('X-Camera-Init-Ms'),elapsedMs:Math.round(performance.now()-startedAt)}));
 }catch(err){
  if((!signal.aborted||timedOut)&&id===epoch){
   controller=null;engine?.stop();fail(stageName+' · '+(timedOut?'timeout '+(stageName==='MJPEG'?'primer JPEG (15 s)':'inicialización/captura local (25 s)'):String(err))+' · RECONECTAR');
   if(debugEnabled()){try{const r=await fetch('/api/diagnostics',{cache:'no-store',signal:AbortSignal.timeout(3000)});if(r.ok){const d=await r.json();log('ERROR','ESP VIDEO',{attempts:d.video_attempts,phase:d.video_phase,initMs:d.camera_init_ms,initResult:d.video_init_result,firstCaptureMs:d.video_first_capture_ms,lastResult:d.video_last_result,server:d.stream_server_ready,clients:d.stream_clients,heap:d.internal_free,largest:d.internal_largest,reset:d.reset_reason});}}catch(e){log('WARN','Diagnóstico tras error',String(e));}}
  }
 }finally{clearTimeout(timer);}
}
async function devicePerf(){
 if(diagBusy||loading||suspended||disposed||sourceMode!=='camera')return;diagBusy=true;
 const ctl=new AbortController(),timeout=window.setTimeout(()=>ctl.abort(),3000);
 try{const r=await fetch('/api/diagnostics',{cache:'no-store',signal:ctl.signal});if(!r.ok)throw Error('HTTP '+r.status);deviceDiag=await r.json();if(bootPhase()==='initializing')log('INFO','Diagnóstico ESP',deviceDiag);const q=e('quality') as HTMLSelectElement;
 if(!qualityBusy&&Number.isFinite(deviceDiag.jpeg_quality)){const v=String(deviceDiag.jpeg_quality);if(![...q.options].some(o=>o.value===v)){const o=document.createElement('option');o.value=v;o.textContent=v+' · actual';q.append(o);}q.value=v;q.disabled=false;}
 e('deviceReadout').textContent='ESP captura '+(transport==='JPEG'?deviceDiag.snapshot_capture_ms:deviceDiag.capture_wait_ms)+' ms · envío '+(transport==='JPEG'?deviceDiag.snapshot_send_ms:deviceDiag.stream_send_ms)+' ms · LCD '+deviceDiag.preview_fps+' FPS';
 }catch(err){e('deviceReadout').textContent='Diagnóstico ESP no disponible: '+String(err);if(bootPhase()==='initializing')log('WARN','Diagnóstico ESP no disponible',String(err));}finally{clearTimeout(timeout);diagBusy=false;}
}

(e('quality') as HTMLSelectElement).onchange=async()=>{if(qualityBusy||sourceMode!=='camera')return;const q=e('quality') as HTMLSelectElement;qualityBusy=true;q.disabled=true;
 const ctl=new AbortController(),timer=window.setTimeout(()=>ctl.abort(),4500);
 try{const r=await fetch('/api/camera',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'quality',value:Number(q.value)}),signal:ctl.signal});if(!r.ok)throw Error('HTTP '+r.status);}
 catch(err){error='Calidad JPEG: '+String(err);}finally{clearTimeout(timer);qualityBusy=false;q.disabled=false;void devicePerf();}
};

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
 loading=true;modelSelect.disabled=true;const previous=modelKey;lastModelError='';
 e('hint').textContent='Cargando '+name+'…';e('hint').hidden=false;
 try{
  const buffer=await fetchModel(name);if(disposed||bootPhase()==='failed')return;if(bootPhase()==='initializing')progress(65,'Subiendo pesos a GPU');const gpuStart=performance.now();const model=engine.loadModelFromBuffer(buffer);log('OK','Modelo en GPU',{name:model.name,params:model.parameterCount,ms:Math.round(performance.now()-gpuStart)});if(bootPhase()==='initializing'){bootLoaded=true;progress(90,'Modelo cargado');}loadedModel=model.name;modelKey=name;if(bootPhase()==='running'&&previous!==name)assessmentCeiling=384;
  error='';hintError='';ab=false;engine.setConfig({processor:'model',feedback:{...engine.getConfig().feedback,enabled:engine.getConfig().feedback.previous>0}});
  e('ab').textContent='A/B · EFFECT';e('ab').setAttribute('aria-pressed','false');const p=e('modelControls');p.replaceChildren();
  modelControls=[...model.controls];const preset=e('stylePreset') as HTMLSelectElement;preset.replaceChildren(new Option('Original del modelo','default'),...model.controls.map((c,i)=>new Option(c.label+' · intenso',String(i))));preset.onchange=()=>{const index=preset.value==='default'?-1:Number(preset.value);const values=modelControls.map((c,i)=>index<0?c.default:i===index?c.max:c.min);engine!.setConfig({modelControls:values});engine!.discardFeedback();p.querySelectorAll('input').forEach((r,i)=>{r.value=String(values[i]);const v=r.parentElement?.querySelector('span');if(v)v.textContent=r.value;});source.fresh=true;};
  model.controls.forEach((c,i)=>slider(p,c.label,c.min,c.max,.01,c.default,v=>{const values=[...engine!.getConfig().modelControls];values[i]=v;engine!.setConfig({modelControls:values});preset.value='';source.fresh=true;}));
  if(autoPerf){const initial=name==='pandas'?128:96;engine.setConfig({captureSize:initial,modelOctaves:1});lastAdapt=performance.now();lastAdaptSize=initial;stableWindows=0;adaptReason='inicio de modelo';settings();e('adaptiveState').textContent='Auto · '+initial+' px';}
  if(name==='four'||name==='eyeballs'){preset.value='0';preset.dispatchEvent(new Event('change'));}
  source.fresh=true;ready=true;if(!suspended&&bootPhase()==='running')engine.start();
 }catch(err){lastModelError='Carga de '+name+': '+String(err);log('ERROR',lastModelError);if(previous){modelSelect.value=previous;error=lastModelError;hintError='';}else fail('DreamNet: '+String(err));}
 finally{loading=false;modelSelect.disabled=false;}
 
}
async function localFile(file:File){if(!ready||measuring||loading||suspended||disposed)return;stopCamera();stopLocal();source.clear();engine?.discardFeedback();hintError='';error='';transport='LOCAL';sourceMode=file.type.startsWith('video/')?'video':'image';try{if(sourceMode==='image'){source.update(await createImageBitmap(file));const tick=()=>{source.fresh=true;localRaf=requestAnimationFrame(tick);};localRaf=requestAnimationFrame(tick);}else{localUrl=URL.createObjectURL(file);const v=document.createElement('video');v.src=localUrl;v.muted=true;v.playsInline=true;v.loop=true;localVideo=v;await v.play();let last=-1;const tick=()=>{if(v.readyState>=2&&v.currentTime!==last){last=v.currentTime;source.update(v);}localRaf=requestAnimationFrame(tick);};localRaf=requestAnimationFrame(tick);}showFrame();}catch(err){fail(String(err));}}
async function benchmark(){if(!engine||!source.current||measuring||loading||ab||suspended||disposed)return;measuring=true;source.hold=true;source.measure=true;(e('bench') as HTMLButtonElement).disabled=true;modelSelect.disabled=true;try{benchRows=await engine.benchmark([96,128,160,192,256],4);}catch(err){error=String(err);}finally{clearFences();source.hold=false;source.measure=false;source.fresh=true;measuring=false;(e('bench') as HTMLButtonElement).disabled=false;modelSelect.disabled=false;update();}}
function reveal(){stage.classList.add('visible');clearTimeout(hide);hide=window.setTimeout(()=>{if(e('panel').hidden)stage.classList.remove('visible');},2800);}let hide=0;stage.addEventListener('pointermove',reveal);stage.addEventListener('pointerdown',reveal);
(e('autoPerf') as HTMLSelectElement).onchange=()=>{autoPerf=(e('autoPerf') as HTMLSelectElement).value==='auto';lastAdapt=performance.now();stableWindows=0;if(autoPerf&&engine)engine.setConfig({modelOctaves:1});e('adaptiveState').textContent=autoPerf?'Auto · calibrando':'Manual';};
e('settings').onclick=()=>{e('panel').hidden=!e('panel').hidden;if(!e('panel').hidden)void devicePerf();reveal();};e('close').onclick=()=>{e('panel').hidden=true;reveal();};e('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await stage.requestFullscreen();}catch{stage.classList.toggle('immersive');}reveal();};
e('ab').onclick=()=>{if(!engine||!ready||loading||measuring)return;ab=!ab;engine.setConfig({processor:ab?'off':'model',feedback:{...engine.getConfig().feedback,enabled:!ab&&engine.getConfig().feedback.previous>0}});engine.discardFeedback();e('ab').textContent=ab?'A/B · ORIGINAL':'A/B · EFFECT';e('ab').setAttribute('aria-pressed',String(ab));source.fresh=true;};e('reset').onclick=()=>engine?.discardFeedback();e('reconnect').onclick=()=>{engine?.start();void connect();};e('camera').onclick=()=>{engine?.start();void connect();};e('bench').onclick=()=>void benchmark();modelSelect.onchange=()=>void loadModel(modelSelect.value);(e('sourceFile') as HTMLInputElement).onchange=ev=>{const f=(ev.target as HTMLInputElement).files?.[0];if(f)void localFile(f);};e('save').onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify(report(),null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download='prisma-dreamnet.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
function suspend(){if(suspended||disposed)return;log('INFO','Navegador suspendido');suspended=true;stopCamera();engine?.stop();if(localVideo)localVideo.pause();}
function resume(){if(!suspended||disposed)return;suspended=false;log('INFO','Navegador reanudado');if(!ready)return;if(sourceMode==='camera'){e('hint').hidden=false;e('hint').textContent='Video detenido · RECONECTAR manualmente';if(bootPhase()==='video-ready'||bootPhase()==='video-starting'){phase('loaded');(e('bootVideo') as HTMLButtonElement).disabled=false;bootStart.disabled=true;}}else{if(localVideo)void localVideo.play().catch(err=>fail(String(err)));source.fresh=true;engine?.start();}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();else resume();});
window.addEventListener('pagehide',event=>{if(event.persisted){suspend();return;}disposed=true;stopCamera();stopLocal();clearFences();engine?.dispose();});
window.addEventListener('pageshow',event=>{if(event.persisted)resume();});
// Explicit module gates, no HTTP polling or automatic video reconnect.
let videoStarted=0,psychoStarted=0,firstPsycho=false;
const bootVideo=e('bootVideo') as HTMLButtonElement;

bootInit.onclick=()=>void initialize(performance.now());
(window as any).prismaStartLoad=(t:number)=>void initialize(t);
bootVideo.onclick=()=>{
 if(bootPhase()!=='loaded'||!engine)return;
 videoStarted=performance.now();bootFirstFrame=false;phase('video-starting');bootVideo.disabled=true;bootStart.disabled=true;
 engine.setConfig({processor:'off',feedback:{...engine.getConfig().feedback,enabled:false}});engine.discardFeedback();
 e('bootMsg').textContent='Iniciando OV5640 y video original…';log('INFO','INICIAR VIDEO');void connect();
};
bootStart.onclick=()=>{
 if(bootPhase()!=='video-ready'||!engine||!controller)return;
 const keep=(e('bootDebug') as HTMLInputElement).checked;psychoStarted=performance.now();firstPsycho=false;
 log('OK','INICIAR PSYCHO',{runtimeDebug:keep});journal.setLive(keep);phase('running');(e('liveDebug') as HTMLInputElement).checked=keep;
 engine.setConfig({processor:'model',feedback:{...engine.getConfig().feedback,enabled:engine.getConfig().feedback.previous>0}});engine.discardFeedback();
 e('boot').hidden=true;e('runtimeLog').hidden=!keep;syncLog();source.fresh=true;lastAdapt=performance.now();reveal();
};
e('bootCopy').onclick=()=>void copyLog(logText);e('bootDownload').onclick=exportLog;
e('runtimeCopy').onclick=()=>void copyLog(runtimeText);e('logClose').onclick=()=>{e('runtimeLog').hidden=true;};
e('logToggle').onclick=()=>{e('runtimeLog').hidden=!e('runtimeLog').hidden;syncLog();reveal();};
(e('liveDebug') as HTMLInputElement).onchange=ev=>{const enabled=(ev.target as HTMLInputElement).checked;journal.setLive(enabled);if(enabled)log('INFO','Debug de ejecución activado');syncLog();};
window.addEventListener('error',ev=>log('ERROR','window.error',ev.message));
window.addEventListener('unhandledrejection',ev=>log('ERROR','unhandled rejection',String(ev.reason)));
async function initialize(clicked:number){
 if(bootPhase()==='initializing'||bootPhase()==='running'||loading)return;
 if(engine?.ctx.gl.isContextLost()){location.reload();return;}
 const token=++bootGeneration;phase('initializing');bootInit.disabled=true;bootStart.disabled=true;bootVideo.disabled=true;bootSelect.disabled=true;
 bootStarted=clicked;bootLastProgress=0;bootFirstFrame=bootLoaded=false;ready=false;error='';hintError='';stopCamera();source.clear();clearFences();
 progress(5,'Preparando WebGL2');log('INFO','INICIAR CARGA',{model:bootSelect.value,jsImportMs:Math.round(performance.now()-clicked)});
 try{
  if(!engine){engine=new Engine(canvas);engine.setSource(source);}
  engine.stop();engine.setConfig({...DEFAULT_CONFIG,processor:'off',captureSize:128,modelOctaves:1,mirror:false,feedback:{...DEFAULT_CONFIG.feedback,previous:.24,source:.76}});
  const caps=engine.ctx.caps;log('OK','WebGL2 disponible',{renderer:caps.rendererName,gpuTimer:!!caps.timerQuery});progress(15,'GPU detectada');
  engine.onStatus=s=>{if(s.error){fail(s.error);return;}if(!measuring){rendered++;displayed++;markGpu();lastFrameAt=performance.now();if(!loading)showFrame();}
   if(bootPhase()==='video-starting'&&bootFirstFrame){phase('video-ready');bootStart.disabled=false;progress(100,'Video original activo');const ms=Math.round(performance.now()-videoStarted);e('bootMsg').textContent='Video original · '+ms+' ms. Iniciá PSYCHO cuando quieras.';log('OK','VIDEO LISTO',{elapsedMs:ms});}
   if(bootPhase()==='running'&&!firstPsycho){firstPsycho=true;log('OK','Primer frame PSYCHO enviado a GPU',{elapsedMs:Math.round(performance.now()-psychoStarted)});}
   update();
  };
  settings();modelSelect.value=bootSelect.value;await loadModel(modelSelect.value);
  if(token!==bootGeneration||!bootLoaded||!ready){if(bootPhase()==='initializing')bootError(lastModelError||'No se pudo cargar el modelo');return;}
  engine.stop();engine.setConfig({processor:'off',feedback:{...engine.getConfig().feedback,enabled:false}});
  progress(100,'Carga completa');phase('loaded');bootVideo.disabled=false;const ms=Math.round(performance.now()-clicked);e('bootMsg').textContent='Carga lista · '+ms+' ms. Cámara detenida.';log('OK','CARGA LISTA',{elapsedMs:ms});
 }catch(err){if(token===bootGeneration)bootError(String(err));}
}
