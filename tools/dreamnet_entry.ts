// PRISMA transport/UI adapter. The neural engine and all GPU kernels are original upstream code.
import {Engine, DEFAULT_CONFIG} from '../.upstream/waking-dream/src/pipeline/engine';
import type {FrameSource} from '../.upstream/waking-dream/src/pipeline/sources';
import {readMjpeg} from '../browser/sources/mjpeg.mjs';
const e=(id:string)=>document.getElementById(id) as HTMLElement;
const canvas=e('dreamCanvas') as HTMLCanvasElement, modelSelect=e('model') as HTMLSelectElement,stage=e('stage');
const MODEL_ROOT='/lab/models/bbc1049/';
const MODEL_BYTES:Record<string,number>={pandas:314808,four:5198668,eyeballs:4840672};
const fences:{sync:WebGLSync,at:number,neural:boolean}[]=[];
let completed=0,completedNeural=0,completedFps=0,neuralFps=0,completionMs=0,completedStart=0,lastNeuralCount=0;
let lastCompleted=0,lastCompletedNeural=0,lastCompletionAt=performance.now();
let lastStaticPresent=0;let videoEnabled=false,psychoEnabled=false,videoAt=0,psychoAt=0,firstPsycho=false,firstVideo=false;const lines:string[]=[];
const debug=()=> (e(psychoEnabled?'runtimeDebug':'bootDebug') as HTMLInputElement).checked;
function event(label:string,detail?:any){if(!debug())return;lines.push('+'+(performance.now()/1000).toFixed(3)+'s '+label+(detail===undefined?'':' '+JSON.stringify(detail)));if(lines.length>200)lines.shift();for(const id of ['bootLog','runtimeLog']){const box=e(id) as HTMLTextAreaElement;if(!box.hidden)box.value=lines.join('\n');}}

function gpuReady(){const gl=engine?.ctx.gl;if(!gl||gl.isContextLost())return true;while(fences.length){const f=fences[0],state=gl.clientWaitSync(f.sync,0,0);if(state===gl.TIMEOUT_EXPIRED)break;gl.deleteSync(fences.shift()!.sync);if(state===gl.ALREADY_SIGNALED||state===gl.CONDITION_SATISFIED){completed++;if(f.neural)completedNeural++;if(debug()){const ms=performance.now()-f.at;completionMs=completionMs?completionMs*.9+ms*.1:ms;}}}return fences.length<(engine?.prismaStatic?1:2);}
function markGpu(){const gl=engine?.ctx.gl;if(!gl||gl.isContextLost())return;const f=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);if(f){const n=engine?.prismaStats.inferences??0;const neural=engine?.prismaStatic?n>lastNeuralCount:engine?.getConfig().processor==="model";lastNeuralCount=n;fences.push({sync:f,at:performance.now(),neural});gl.flush();}}
function clearFences(){const gl=engine?.ctx.gl;if(gl)for(const f of fences)gl.deleteSync(f.sync);fences.length=0;}
let engine:Engine|null=null,controller:AbortController|null=null,epoch=0,pending:Uint8Array|null=null,decoding=false,received=0,rxBytes=0,dropped=0,invalid=0,lastRx=performance.now(),rxFps=0,rxKbps=0,lastUi=0,transport='MJPEG',sourceMode='camera',error='',hintError='',loadedModel='',ab=false,ready=false,measuring=false,loading=false,rendered=0,outputFps=0,lastFrameAt=0,lastGoodAt=0,displayed=0,benchRows:any[]=[];
let startedAt=0,autoRetryAt=0,lastModelError='',modelKey='',disposed=false,suspended=false;
let deviceDiag:any=null,qualityBusy=false,diagBusy=false;
let localUrl:string|null=null,localVideo:HTMLVideoElement|null=null,localRaf=0;
class LatestSource implements FrameSource {
 readonly kind='camera' as const;readonly label='PRISMA OV5640';readonly defaultMirror=false;
 current:ImageBitmap|HTMLVideoElement|null=null;fresh=false;hold=false;measure=false;
 get width(){const c=this.current;return c instanceof HTMLVideoElement?c.videoWidth:c?.width||640;}
 get height(){const c=this.current;return c instanceof HTMLVideoElement?c.videoHeight:c?.height||480;}
 get frame(){if(!this.measure&&(loading||suspended||(!this.fresh&&!(psychoEnabled&&engine?.prismaStatic&&engine.prismaStage>=5&&engine.getConfig().processor==="model"&&this.current))||!gpuReady()))return null;if(!this.measure&&engine?.prismaStatic&&engine.prismaStage>=5&&performance.now()-lastStaticPresent<32)return null;lastStaticPresent=performance.now();this.fresh=false;return this.current;}
 update(next:ImageBitmap|HTMLVideoElement){if(this.hold){if(next instanceof ImageBitmap)next.close();dropped++;return;}if(this.current!==next&&this.current instanceof ImageBitmap){if(this.fresh)dropped++;this.current.close();}this.current=next;this.fresh=true;}
 clear(){if(this.current instanceof ImageBitmap)this.current.close();this.current=null;this.fresh=false;}
 dispose(){this.clear();}
}
const source=new LatestSource();
const fail=(message:string)=>{event('ERROR',message);if(!psychoEnabled){e('bootMsg').textContent=message;(e('bootVideo') as HTMLButtonElement).disabled=!ready;}error=message;hintError=message;e('hint').textContent=message;e('hint').hidden=false;};
const report=()=>({upstream:'bbc104957c522c4db95a94eb4b1ea86f5fa4d834',model:loadedModel,source:sourceMode,transport,rxFps,outputFps,displayed,rxKbps,dropped,invalid,sourceResolution:[source.width,source.height],gpuQueued:fences.length,completedFps,neuralFps,completionMs,staticStage:engine?.prismaStage,staticSettings:engine?.prismaSettings,staticStats:engine?.prismaStats,device:deviceDiag,config:engine?.getConfig(),engine:engine?.status(),benchmark:benchRows,error,lastModelError});
function update(){if(!debug())return;const now=performance.now(),dt=now-lastRx;if(dt>=1000){rxFps=received*1000/dt;rxKbps=rxBytes*8/dt;outputFps=rendered*1000/dt;received=rxBytes=rendered=0;lastRx=now;}if(now-lastCompletionAt>=1000){const elapsed=now-lastCompletionAt;completedFps=(completed-lastCompleted)*1000/elapsed;neuralFps=(completedNeural-lastCompletedNeural)*1000/elapsed;lastCompleted=completed;lastCompletedNeural=completedNeural;lastCompletionAt=now;}if(now-lastUi<500)return;lastUi=now;const s=engine?.status();e('status').textContent=(loadedModel||'NO MODEL')+' · '+transport+' · RX '+rxFps.toFixed(1)+' / OUT '+outputFps.toFixed(1)+' FPS · '+(s?.timing.gpuMs==null?'CPU submit '+(s?.timing.cpuMs.toFixed(1)||'0'):s.timing.gpuMs.toFixed(1)+' GPU')+' ms';e('readout').textContent=(engine?.prismaStatic?'STATIC'+engine.prismaStage+' · GPU completados '+completedFps.toFixed(1)+' · DNET '+neuralFps.toFixed(1)+' FPS · fence '+completionMs.toFixed(1)+' ms\n'+JSON.stringify(engine.prismaStats)+'\n':'')+'Fuente '+source.width+'×'+source.height+' · inferencia '+(s?.captureWidth||0)+'×'+(s?.captureHeight||0)+'\n'+rxKbps.toFixed(0)+' kbps · drops '+dropped+' · invalid '+invalid+'\n'+(s?.renderer||'')+'\nPool '+(s?.poolMegabytes.toFixed(1)||'0')+' MiB · GPU queue '+fences.length+'\n'+(error||s?.error||'')+(lastModelError?'\nModelo: '+lastModelError:'')+(benchRows.length?'\n'+benchRows.map(r=>r.width+'×'+r.height+' · '+r.msPerFrame.toFixed(1)+' ms · '+r.fps.toFixed(1)+' fps').join('\n'):'');}
function stopLocal(){cancelAnimationFrame(localRaf);if(localVideo){localVideo.pause();localVideo.removeAttribute('src');localVideo.load();localVideo=null;}if(localUrl)URL.revokeObjectURL(localUrl);localUrl=null;}
function stopCamera(){controller?.abort();controller=null;epoch++;pending=null;}
function showFrame(){if(!hintError&&displayed>0&&!loading){e('hint').hidden=true;}}
async function pump(){if(decoding)return;decoding=true;try{while(pending){const bytes=pending;pending=null;const token=epoch;let bitmap:ImageBitmap|null=null;try{bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));if(token!==epoch||sourceMode!=='camera'){bitmap.close();continue;}source.update(bitmap);lastGoodAt=performance.now();}catch(err){bitmap?.close();invalid++;error=String(err);}}}finally{decoding=false;}}
function accept(bytes:Uint8Array,id:number){if(id!==epoch)return;received++;rxBytes+=bytes.length;if(pending)dropped++;pending=bytes;void pump();}
async function connect(){
 if(!videoEnabled||!ready||measuring||loading||suspended||disposed)return;
 stopCamera();stopLocal();source.clear();engine?.discardFeedback();sourceMode='camera';transport='MJPEG';lastGoodAt=0;startedAt=performance.now();engine?.start();error='';hintError='';e('hint').hidden=false;e('hint').textContent='Conectando cámara…';
 const id=epoch;controller=new AbortController();const signal=controller.signal;let timedOut=false;
 const url=new URL(location.href);url.port='81';url.pathname='/stream';url.search='';url.hash='';
 const timer=window.setTimeout(()=>{timedOut=true;if(id===epoch)controller?.abort();},15000);
 try{await readMjpeg(url,signal,(bytes:Uint8Array)=>{clearTimeout(timer);accept(bytes,id);},()=>invalid++);}
 catch(err){if((!signal.aborted||timedOut)&&id===epoch){controller=null;fail('MJPEG '+(timedOut?'timeout primer JPEG':String(err))+' · RECONECTAR');}}
 finally{clearTimeout(timer);}
}
async function devicePerf(){
 if(diagBusy||loading||suspended||disposed||sourceMode!=='camera')return;diagBusy=true;
 const ctl=new AbortController(),timeout=window.setTimeout(()=>ctl.abort(),3000);
 try{const r=await fetch('/api/diagnostics',{cache:'no-store',signal:ctl.signal});if(!r.ok)throw Error('HTTP '+r.status);deviceDiag=await r.json();const q=e('quality') as HTMLSelectElement;
 if(!qualityBusy&&Number.isFinite(deviceDiag.jpeg_quality)){const v=String(deviceDiag.jpeg_quality);if(![...q.options].some(o=>o.value===v)){const o=document.createElement('option');o.value=v;o.textContent=v+' · actual';q.append(o);}q.value=v;q.disabled=false;}
 e('deviceReadout').textContent='ESP captura '+(transport==='JPEG'?deviceDiag.snapshot_capture_ms:deviceDiag.capture_wait_ms)+' ms · envío '+(transport==='JPEG'?deviceDiag.snapshot_send_ms:deviceDiag.stream_send_ms)+' ms · LCD '+deviceDiag.preview_fps+' FPS';
 }catch(err){e('deviceReadout').textContent='Diagnóstico ESP no disponible: '+String(err);}finally{clearTimeout(timeout);diagBusy=false;}
}

(e('quality') as HTMLSelectElement).onchange=async()=>{if(qualityBusy||sourceMode!=='camera')return;const q=e('quality') as HTMLSelectElement;qualityBusy=true;q.disabled=true;
 const ctl=new AbortController(),timer=window.setTimeout(()=>ctl.abort(),4500);
 try{const r=await fetch('/api/camera',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'quality',value:Number(q.value)}),signal:ctl.signal});if(!r.ok)throw Error('HTTP '+r.status);}
 catch(err){error='Calidad JPEG: '+String(err);}finally{clearTimeout(timer);qualityBusy=false;q.disabled=false;void devicePerf();}
};

function slider(parent:HTMLElement,label:string,min:number,max:number,step:number,value:number,onChange:(v:number)=>void){const row=document.createElement('label'),v=document.createElement('span'),r=document.createElement('input');row.append(label,v,r);r.type='range';r.min=String(min);r.max=String(max);r.step=String(step);r.value=String(value);v.textContent=r.value;r.oninput=()=>{v.textContent=r.value;onChange(Number(r.value));};parent.append(row);}
function staticControls(){if(!engine)return;const a=e('staticControls');a.replaceChildren();a.hidden=!engine.prismaStatic;const v=engine.prismaSettings;slider(a,'Inferencias máx./s',1,10,1,v.maxFps,x=>engine!.setPrismaOptions({maxFps:x}));if(engine.prismaStage>=2)slider(a,'Sensibilidad',0,1,.05,v.sensitivity,x=>engine!.setPrismaOptions({sensitivity:x}));if(engine.prismaStage>=3)slider(a,'Persistencia',0,1,.05,v.persistence,x=>engine!.setPrismaOptions({persistence:x}));if(engine.prismaStage>=4){const l=document.createElement('label'),s=document.createElement('select');l.textContent='Destinos GPU (MRT)';for(const n of [1,2,4,8])if(n<=engine.ctx.caps.maxDrawBuffers){const o=document.createElement('option');o.value=String(n);o.textContent=String(n);s.append(o);}s.value=String(Math.min(v.targets,engine.ctx.caps.maxDrawBuffers));s.onchange=()=>engine!.setPrismaOptions({targets:Number(s.value)});l.append(s);a.append(l);}if(engine.prismaStage>=5){slider(a,'Animación',0,1,.05,v.animation,x=>engine!.setPrismaOptions({animation:x}));slider(a,'Relieve aparente',0,1,.05,v.depth,x=>engine!.setPrismaOptions({depth:x}));}const button=document.createElement('button');button.textContent='RECALCULAR ESCENA';button.onclick=()=>{engine?.discardFeedback();source.fresh=true;};a.append(button);}
function settings(){if(!engine)return;const c=engine.getConfig(),a=e('advanced');a.replaceChildren();slider(a,'Inferencia (px)',64,384,8,c.captureSize,v=>engine!.setConfig({captureSize:v}));slider(a,'Octavas',1,3,1,c.modelOctaves,v=>engine!.setConfig({modelOctaves:v}));slider(a,'Mezcla',0,1,.01,c.display.mix,v=>engine!.setConfig({display:{...engine!.getConfig().display,mix:v}}));slider(a,'Color original',0,1,.01,c.colorPreservation,v=>engine!.setConfig({colorPreservation:v}));slider(a,'Feedback',0,.75,.01,c.feedback.previous,v=>engine!.setConfig({feedback:{...engine!.getConfig().feedback,previous:v,source:1-v,enabled:!ab&&v>0}}));slider(a,'Zoom',.98,1.04,.001,c.feedback.zoom,v=>engine!.setConfig({feedback:{...engine!.getConfig().feedback,zoom:v}}));slider(a,'Rotación',-1,1,.01,c.feedback.rotate,v=>engine!.setConfig({feedback:{...engine!.getConfig().feedback,rotate:v}}));slider(a,'Fade',.7,1,.01,c.feedback.fade,v=>engine!.setConfig({feedback:{...engine!.getConfig().feedback,fade:v}}));}
async function fetchModel(name:string){
 const size=MODEL_BYTES[name],data=new Uint8Array(size),ctl=new AbortController();let timer=0,offset=0;
 const arm=()=>{clearTimeout(timer);timer=window.setTimeout(()=>ctl.abort(),15000);};arm();
 try{const r=await fetch(MODEL_ROOT+name+'.dnw',{signal:ctl.signal});if(!r.ok||!r.body)throw Error('HTTP '+r.status);
  const reader=r.body.getReader();try{while(true){const part=await reader.read();if(part.done)break;arm();if(offset+part.value.length>size)throw Error('Modelo mayor al esperado');data.set(part.value,offset);offset+=part.value.length;e('hint').textContent='Cargando '+name+' · '+Math.floor(offset*100/size)+'%';}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  if(offset!==size||String.fromCharCode(...data.subarray(0,4))!=='DNW1')throw Error('Modelo incompleto o formato incorrecto');
  return data.buffer;
 }finally{clearTimeout(timer);}
}
async function loadModel(name:string){
 if(!engine||measuring||loading||!['pandas','four','eyeballs'].includes(name))return;
 loading=true;modelSelect.disabled=true;const previous=modelKey;lastModelError='';if(sourceMode==='camera'&&!engine.prismaStatic)stopCamera();
 e('hint').textContent='Cargando '+name+'…';e('hint').hidden=false;
 try{
  const buffer=await fetchModel(name);if(disposed)return;const model=engine.loadModelFromBuffer(buffer);loadedModel=model.name;modelKey=name;
  error='';hintError='';ab=false;engine.setConfig({processor:'model',feedback:{...engine.getConfig().feedback,enabled:engine.getConfig().feedback.previous>0}});
  e('ab').textContent='A/B · EFFECT';e('ab').setAttribute('aria-pressed','false');const p=e('modelControls');p.replaceChildren();
  model.controls.forEach((c,i)=>slider(p,c.label,c.min,c.max,.01,c.default,v=>{const values=[...engine!.getConfig().modelControls];values[i]=v;engine!.setConfig({modelControls:values});source.fresh=true;}));
  source.fresh=true;ready=true;if(videoEnabled&&!suspended)engine.start();
 }catch(err){lastModelError='Carga de '+name+': '+String(err);if(previous){modelSelect.value=previous;error=lastModelError;hintError='';}else fail('DreamNet: '+String(err));}
 finally{loading=false;modelSelect.disabled=false;}
 if(videoEnabled&&ready&&!controller&&sourceMode==='camera'&&!suspended&&!disposed)void connect();
}
async function localFile(file:File){if(!ready||measuring||loading||suspended||disposed)return;stopCamera();stopLocal();source.clear();engine?.discardFeedback();hintError='';error='';transport='LOCAL';sourceMode=file.type.startsWith('video/')?'video':'image';try{if(sourceMode==='image'){source.update(await createImageBitmap(file));const tick=()=>{source.fresh=true;localRaf=requestAnimationFrame(tick);};localRaf=requestAnimationFrame(tick);}else{localUrl=URL.createObjectURL(file);const v=document.createElement('video');v.src=localUrl;v.muted=true;v.playsInline=true;v.loop=true;localVideo=v;await v.play();let last=-1;const tick=()=>{if(v.readyState>=2&&v.currentTime!==last){last=v.currentTime;source.update(v);}localRaf=requestAnimationFrame(tick);};localRaf=requestAnimationFrame(tick);}showFrame();}catch(err){fail(String(err));}}
async function benchmark(){if(!engine||!source.current||measuring||loading||ab||suspended||disposed)return;measuring=true;source.hold=true;source.measure=true;(e('bench') as HTMLButtonElement).disabled=true;modelSelect.disabled=true;const wasStatic=engine.prismaStatic;engine.setPrismaStatic(false);try{benchRows=await engine.benchmark([96,128,160,192,256],4);}catch(err){error=String(err);}finally{engine.setPrismaStatic(wasStatic);clearFences();source.hold=false;source.measure=false;source.fresh=true;measuring=false;(e('bench') as HTMLButtonElement).disabled=false;modelSelect.disabled=false;update();}}
function reveal(){stage.classList.add('visible');clearTimeout(hide);hide=window.setTimeout(()=>{if(e('panel').hidden)stage.classList.remove('visible');},2800);}let hide=0;stage.addEventListener('pointermove',reveal);stage.addEventListener('pointerdown',reveal);
e('settings').onclick=()=>{e('panel').hidden=!e('panel').hidden;if(!e('panel').hidden)void devicePerf();reveal();};e('close').onclick=()=>{e('panel').hidden=true;reveal();};e('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await stage.requestFullscreen();}catch{stage.classList.toggle('immersive');}reveal();};
e('ab').onclick=()=>{if(!engine||!ready||loading||measuring)return;ab=!ab;engine.setConfig({processor:ab?'off':'model',feedback:{...engine.getConfig().feedback,enabled:!ab&&engine.getConfig().feedback.previous>0}});engine.discardFeedback();e('ab').textContent=ab?'A/B · ORIGINAL':'A/B · EFFECT';e('ab').setAttribute('aria-pressed',String(ab));source.fresh=true;};e('reset').onclick=()=>engine?.discardFeedback();e('reconnect').onclick=()=>void connect();e('camera').onclick=()=>void connect();e('bench').onclick=()=>void benchmark();modelSelect.onchange=()=>void loadModel(modelSelect.value);(e('sourceFile') as HTMLInputElement).onchange=ev=>{const f=(ev.target as HTMLInputElement).files?.[0];if(f)void localFile(f);};e('save').onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify(report(),null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download='prisma-dreamnet.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
function suspend(){if(suspended||disposed)return;suspended=true;stopCamera();engine?.stop();if(localVideo)localVideo.pause();}
function resume(){if(!suspended||disposed)return;suspended=false;if(!ready)return;if(sourceMode==='camera'){e('hint').hidden=false;e('hint').textContent='Video detenido · RECONECTAR manualmente';}else{if(localVideo)void localVideo.play().catch(err=>fail(String(err)));source.fresh=true;engine?.start();}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();else resume();});
window.addEventListener('pagehide',event=>{if(event.persisted){suspend();return;}disposed=true;stopCamera();stopLocal();clearFences();engine?.dispose();});
window.addEventListener('pageshow',event=>{if(event.persisted)resume();});
reveal();
e('showLog').onclick=()=>{e('runtimeLog').hidden=!e('runtimeLog').hidden;(e('runtimeLog') as HTMLTextAreaElement).value=lines.join('\n');};
e('copyLog').onclick=async()=>{const t=e('bootLog') as HTMLTextAreaElement;try{await navigator.clipboard.writeText(t.value);}catch{t.select();document.execCommand('copy');}};
e('bootVideo').onclick=()=>{if(!ready)return;videoEnabled=true;firstVideo=false;videoAt=performance.now();(e('bootVideo') as HTMLButtonElement).disabled=true;engine?.setConfig({processor:'off',feedback:{...engine.getConfig().feedback,enabled:false}});event('INICIAR VIDEO');void connect();};
(e('visualMode') as HTMLSelectElement).onchange=()=>{if(!engine)return;engine.setPrismaStatic((e('visualMode') as HTMLSelectElement).value==='static');staticControls();source.fresh=true;};
e('bootPsycho').onclick=()=>{if(!firstVideo||!engine)return;const mode=(e('bootMode') as HTMLSelectElement).value;(e('visualMode') as HTMLSelectElement).value=mode;engine.setPrismaStatic(mode==='static');staticControls();const enabled=debug();(e('runtimeDebug') as HTMLInputElement).checked=enabled;psychoEnabled=true;psychoAt=performance.now();firstPsycho=false;engine.setConfig({processor:'model',feedback:{...engine.getConfig().feedback,enabled:engine.getConfig().feedback.previous>0}});engine.discardFeedback();source.fresh=true;e('boot').hidden=true;event('INICIAR PSYCHO');};
(window as any).prismaLoad=async(clicked:number)=>{
 try{engine=new Engine(canvas);e('bootMsg').textContent='STATIC'+engine.prismaStage+' · WebGL2';engine.setConfig({...DEFAULT_CONFIG,processor:'off',captureSize:Math.min(window.innerWidth,window.innerHeight)<600?128:192,modelOctaves:1,mirror:false,feedback:{...DEFAULT_CONFIG.feedback,previous:.24,source:.76}});engine.setSource(source);engine.onStatus=s=>{if(s.error){fail(s.error);}else if(!measuring){rendered++;displayed++;markGpu();lastFrameAt=performance.now();if(!loading)showFrame();if(videoEnabled&&!psychoEnabled&&!firstVideo&&source.current&&lastGoodAt){firstVideo=true;e('boot').dataset.video='true';(e('bootPsycho') as HTMLButtonElement).disabled=false;e('bootMsg').textContent='Video original listo · '+Math.round(performance.now()-videoAt)+' ms';event('VIDEO LISTO',{elapsedMs:Math.round(performance.now()-videoAt)});}if(psychoEnabled&&!firstPsycho&&source.current){firstPsycho=true;event('PRIMER FRAME PSYCHO',{elapsedMs:Math.round(performance.now()-psychoAt)});}}update();};settings();modelSelect.value=(e('bootModel') as HTMLSelectElement).value;event('INICIAR CARGA');await loadModel(modelSelect.value);if(ready){engine.stop();engine.setConfig({processor:'off',feedback:{...engine.getConfig().feedback,enabled:false}});(e('bootVideo') as HTMLButtonElement).disabled=false;(e('bootModel') as HTMLSelectElement).disabled=true;e('bootMsg').textContent='Carga lista · '+Math.round(performance.now()-clicked)+' ms';event('CARGA LISTA',{elapsedMs:Math.round(performance.now()-clicked)});}else (e('bootLoad') as HTMLButtonElement).disabled=false;}catch(err){fail('WebGL2 DreamNet: '+String(err));(e('bootLoad') as HTMLButtonElement).disabled=false;}
};
