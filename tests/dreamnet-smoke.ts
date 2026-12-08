import {Engine,DEFAULT_CONFIG} from '../.upstream/waking-dream/src/pipeline/engine';
const box=document.createElement('div');box.style.cssText='width:64px;height:64px';document.body.append(box);const output=document.createElement('canvas');box.append(output);
const input=document.createElement('canvas');input.width=input.height=64;const ctx=input.getContext('2d')!;const data=ctx.createImageData(64,64);for(let y=0;y<64;y++)for(let x=0;x<64;x++){const i=(y*64+x)*4;data.data[i]=(x*7+y*3)%256;data.data[i+1]=(x*2+y*9)%256;data.data[i+2]=(x*5+y*4)%256;data.data[i+3]=255;}ctx.putImageData(data,0,0);
const copy=()=>{const c=document.createElement('canvas');c.width=output.width;c.height=output.height;const a=c.getContext('2d')!;a.drawImage(output,0,0);return a.getImageData(0,0,c.width,c.height).data;};
const diff=(a:Uint8ClampedArray,b:Uint8ClampedArray)=>a.reduce((sum,v,i)=>sum+Math.abs(v-b[i]),0)/a.length;
async function main(){
const engine=new Engine(output);try{
engine.setSource({kind:'image',label:'test',width:64,height:64,frame:input,defaultMirror:false,dispose(){}});
engine.setConfig({...DEFAULT_CONFIG,captureSize:64,mirror:false,processor:'off',feedback:{...DEFAULT_CONFIG.feedback,enabled:false},modelOctaves:1});
engine.measure(1);const original=copy();
for(const name of ['pandas','four','eyeballs']){
 const m=await engine.loadModel('../main/web/'+name+'.dnw');
 engine.setConfig({processor:'model',modelControls:m.controls.map((c,i)=>i===0?c.max:c.min)});
 const ms=engine.measure(1),pixels=copy(),delta=diff(original,pixels);
 if(!Number.isFinite(ms)||delta<1)throw Error(name+' actual neural output unchanged: '+delta);
 if(name==='four'){engine.setConfig({modelControls:m.controls.map((c,i)=>i===1?c.max:c.min)});engine.measure(1);if(diff(pixels,copy())<.5)throw Error('Four controls did not alter output');}
 document.body.append(document.createTextNode(' '+name+' PASS delta='+delta.toFixed(1)+' software GPU ms='+ms.toFixed(1)));
}
document.body.setAttribute('data-result','NEURAL_PASS');
}finally{engine.dispose();}
}
main().catch(err=>{document.body.textContent='NEURAL_FAIL '+String(err);document.body.setAttribute('data-result','NEURAL_FAIL');});