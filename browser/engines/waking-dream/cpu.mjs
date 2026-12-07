// Browser-only compatibility backend. No camera or network dependencies.
export function createCpuDream(reason='CPU selected'){
 const canvas=document.createElement('canvas'),work=document.createElement('canvas');
 const ctx=canvas.getContext('2d',{alpha:false}),src=work.getContext('2d',{willReadFrequently:true,alpha:false});
 if(!ctx||!src)throw Error('Canvas 2D unavailable');
 return {backend:'CPU',reason,process(frame,v){
  const ratio=Math.min(1,320/frame.width,240/frame.height),w=Math.max(1,Math.round(frame.width*ratio)),h=Math.max(1,Math.round(frame.height*ratio));
  if(work.width!==w||work.height!==h){work.width=w;work.height=h;}
  if(canvas.width!==frame.width||canvas.height!==frame.height){canvas.width=frame.width;canvas.height=frame.height;}
  if(v.mix===0||v.intensity===0){ctx.drawImage(frame.payload,0,0,canvas.width,canvas.height);return {...frame,payload:canvas,backend:'CPU',engine:'waking-dream',engineNote:reason};}
  src.drawImage(frame.payload,0,0,w,h);const original=src.getImageData(0,0,w,h),data=original.data;
  const result=src.createImageData(w,h),out=result.data,luma=new Float32Array(w*h);
  for(let i=0;i<luma.length;i++)luma[i]=(data[i*4]*.299+data[i*4+1]*.587+data[i*4+2]*.114)/255;
  const strength=v.intensity,mix=v.mix,step=Math.max(1,Math.round(v.scale*ratio*2)),gain=.8+v.iterations*.38;
  const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n)),at=(x,y)=>luma[clamp(y,0,h-1)*w+clamp(x,0,w-1)];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=y*w+x,j=i*4,l=luma[i],gx=at(x+step,y)-at(x-step,y),gy=at(x,y+step)-at(x,y-step);
   const edge=Math.hypot(gx,gy),lap=l-(at(x+step,y)+at(x-step,y)+at(x,y+step)+at(x,y-step))*.25;
   const band=Math.sin((l+lap*gain)*(6+v.detail*14)*Math.PI+edge*8);
   const a=strength*(.25+.75*v.detail),d=255*(lap*gain+band*(.12+.20*strength))*a;
   for(let k=0;k<3;k++){
    const base=data[j+k],tint=Math.cos(l*6.283+k*2.094+band)*255*v.color*.48*strength;
    const target=base+d+tint+(base-l*255)*v.color*strength;
    out[j+k]=base+(clamp(target,0,255)-base)*mix;
   }out[j+3]=255;
  }
  src.putImageData(result,0,0);ctx.drawImage(work,0,0,canvas.width,canvas.height);
  return {...frame,payload:canvas,backend:'CPU',engine:'waking-dream',engineNote:reason};
 },reset(){},dispose(){canvas.width=work.width=1;canvas.height=work.height=1;}};
}
