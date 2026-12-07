// Browser-only compatibility backend. No camera or network dependencies.
export function createCpuDream(reason='CPU selected'){
 const canvas=document.createElement('canvas'),work=document.createElement('canvas');
 const ctx=canvas.getContext('2d',{alpha:false}),src=work.getContext('2d',{willReadFrequently:true,alpha:false});
 if(!ctx||!src)throw Error('Canvas 2D unavailable');
 let result=null,luma=null;
 return {backend:'CPU',reason,process(frame,v){
  const ratio=Math.min(1,320/frame.width,240/frame.height),w=Math.max(1,Math.round(frame.width*ratio)),h=Math.max(1,Math.round(frame.height*ratio));
  if(work.width!==w||work.height!==h){work.width=w;work.height=h;result=null;luma=null;}
  if(canvas.width!==frame.width||canvas.height!==frame.height){canvas.width=frame.width;canvas.height=frame.height;}
  if(v.mix===0||v.intensity===0){ctx.drawImage(frame.payload,0,0,canvas.width,canvas.height);return {...frame,payload:canvas,backend:'CPU',engine:'waking-dream',engineNote:reason};}
  src.drawImage(frame.payload,0,0,w,h);const original=src.getImageData(0,0,w,h),data=original.data;
  if(!result){result=src.createImageData(w,h);luma=new Float32Array(w*h);}
  const out=result.data;
  for(let i=0;i<luma.length;i++)luma[i]=(data[i*4]*.299+data[i*4+1]*.587+data[i*4+2]*.114)/255;
  const strength=v.intensity,mix=v.mix,step=Math.max(1,Math.round(v.scale*ratio*2)),gain=.8+v.iterations*.38;
  const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
  const a=strength*(.25+.75*v.detail),frequency=(6+v.detail*14)*Math.PI,tintGain=255*v.color*.48*strength,sat=v.color*strength;
  for(let y=0;y<h;y++){const row=y*w,above=Math.max(0,y-step)*w,below=Math.min(h-1,y+step)*w;for(let x=0;x<w;x++){
   const i=row+x,j=i*4,l=luma[i],r=luma[row+Math.min(w-1,x+step)],left=luma[row+Math.max(0,x-step)],up=luma[above+x],down=luma[below+x],gx=r-left,gy=down-up;
   const edge=Math.sqrt(gx*gx+gy*gy),lap=l-(r+left+up+down)*.25;
   const band=Math.sin((l+lap*gain)*frequency+edge*8);
   const d=255*(lap*gain+band*(.12+.20*strength))*a;
   for(let k=0;k<3;k++){
    const base=data[j+k],tint=Math.cos(l*6.283+k*2.094+band)*tintGain;
    const target=base+d+tint+(base-l*255)*sat;
    out[j+k]=base+(clamp(target,0,255)-base)*mix;
   }out[j+3]=255;
  }}
  src.putImageData(result,0,0);ctx.drawImage(work,0,0,canvas.width,canvas.height);
  return {...frame,payload:canvas,backend:'CPU',engine:'waking-dream',engineNote:reason};
 },reset(){},dispose(){canvas.width=work.width=1;canvas.height=work.height=1;}};
}
