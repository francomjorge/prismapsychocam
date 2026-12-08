import {analyze,track} from './detect.mjs';
import {luminance,estimateMotion,moveTracks} from './motion.mjs';
const p=(id,label,min,max,def,step)=>({id,label,type:'number',min,max,default:def,step});
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export default Object.freeze({
 id:'pareidolia',label:'Pareidolia / Living Eyes',apiVersion:1,
 parameters:[p('sensitivity','Sensitivity',0,1,.68,.01),p('scale','Scale',0,1,.55,.01),p('density','Density',0,1,.6,.01),p('intensity','Intensity',0,1,.85,.01),p('faces','Faces',0,1,.8,.01),p('iris','Iris detail',0,1,.7,.01),p('motion','Motion',0,1,.4,.01),p('persistence','Persistence',0,1,.65,.01),p('mix','Mix',0,1,.85,.01)],
 create(){
  const scan=document.createElement('canvas'),output=document.createElement('canvas'),patch=document.createElement('canvas');
  const read=scan.getContext('2d',{willReadFrequently:true,alpha:false}),ctx=output.getContext('2d',{alpha:false}),pen=patch.getContext('2d');
  if(!read||!ctx||!pen)throw Error('Canvas 2D unavailable');
  patch.width=128;patch.height=96;
  let tracks=[],last=-Infinity,lastKey='',pixels=null,previous=null,current=null,analysisMs=0,scanInterval=125,motionState={dx:0,dy:0,confidence:0,cut:false};
  function tone(x,y){if(!pixels)return [100,100,100];const i=(clamp(Math.round(y),0,scan.height-1)*scan.width+clamp(Math.round(x),0,scan.width-1))*4;return [pixels[i],pixels[i+1],pixels[i+2]];}
  const rgb=(c,k,add=0)=>'rgb('+c.map(v=>Math.round(clamp(v*k+add,0,255))).join(',')+')';
  function eye(x,y,r,angle,strength,v,phase){
   const c=tone(x,y),w=128,h=96;pen.clearRect(0,0,w,h);pen.save();pen.translate(64,48);
   const open=1-v.motion*.18*(.5+.5*Math.sin(phase*.9+x*.2)),ry=22*open;
   // Feathered local shadow and orbital ridges, colored from the actual scene.
   let g=pen.createRadialGradient(0,0,5,0,0,60);
   g.addColorStop(0,rgb(c,.55));g.addColorStop(.55,rgb(c,.7));g.addColorStop(1,'transparent');pen.fillStyle=g;pen.fillRect(-64,-48,128,96);
   pen.beginPath();pen.moveTo(-48,0);pen.bezierCurveTo(-25,-ry*1.65,25,-ry*1.65,48,0);pen.bezierCurveTo(25,ry*1.35,-25,ry*1.35,-48,0);pen.closePath();
   pen.fillStyle=rgb(c,.55,95);pen.fill();pen.save();pen.clip();
   g=pen.createLinearGradient(0,-ry,0,ry);g.addColorStop(0,rgb(c,.55));g.addColorStop(.5,rgb(c,.7,110));g.addColorStop(1,rgb(c,.7,35));pen.fillStyle=g;pen.fillRect(-50,-ry*2,100,ry*4);
   const ix=Math.sin(phase+x*.11)*6*v.motion,iy=Math.cos(phase*.7+y*.2)*3*v.motion,ir=ry*.94;
   g=pen.createRadialGradient(ix,iy,1,ix,iy,ir);g.addColorStop(0,rgb(c,.22));g.addColorStop(.32,rgb(c,.65,12));g.addColorStop(.64,rgb(c,1.1,42));g.addColorStop(.83,rgb(c,.75,25));g.addColorStop(1,rgb(c,.25));
   pen.fillStyle=g;pen.beginPath();pen.arc(ix,iy,ir,0,Math.PI*2);pen.fill();
   if(v.iris>.02){const n=Math.round(12+v.iris*34);pen.lineWidth=.8;for(let j=0;j<n;j++){const a=j*6.283/n;pen.strokeStyle=j%3===0?rgb(c,.42):rgb(c,1.2,44);pen.globalAlpha=v.iris*.65;pen.beginPath();pen.moveTo(ix+Math.cos(a)*ir*.42,iy+Math.sin(a)*ir*.42);pen.lineTo(ix+Math.cos(a+.07*Math.sin(j))*ir*.93,iy+Math.sin(a+.07*Math.sin(j))*ir*.93);pen.stroke();}pen.globalAlpha=1;}
   pen.fillStyle=rgb(c,.12);pen.beginPath();pen.arc(ix,iy,ir*(.36+.08*Math.sin(phase*.6)*v.motion),0,Math.PI*2);pen.fill();pen.fillStyle='rgba(255,255,255,.75)';pen.beginPath();pen.ellipse(ix-ir*.28,iy-ir*.28,ir*.16,ir*.11,-.5,0,Math.PI*2);pen.fill();pen.restore();
   pen.strokeStyle=rgb(c,.36);pen.lineWidth=3;pen.stroke();pen.restore();
   // Fade outer patch into the original surface, without a rectangular sticker border.
   pen.save();pen.globalCompositeOperation='destination-in';g=pen.createRadialGradient(64,48,25,64,48,62);g.addColorStop(0,'#fff');g.addColorStop(.68,'rgba(255,255,255,.9)');g.addColorStop(1,'transparent');pen.fillStyle=g;pen.fillRect(0,0,w,h);pen.restore();
   ctx.save();ctx.translate(x*output.width/scan.width,y*output.height/scan.height);ctx.rotate(angle);ctx.globalAlpha=clamp(strength,0,1);const rw=r*output.width/scan.width*1.95,rh=r*output.height/scan.height*1.45;ctx.drawImage(patch,-rw,-rh,rw*2,rh*2);ctx.restore();
  }
  function face(t,strength,v,phase){
   const a=Math.atan2(t.dy,t.dx),dx=t.dx/2,dy=t.dy/2;
   eye(t.x-dx,t.y-dy,t.r,a,strength,v,phase);eye(t.x+dx,t.y+dy,t.r,a,strength,v,phase);
   if(v.faces<.05)return;
   const sx=output.width/scan.width,sy=output.height/scan.height,c=tone(t.x,t.y+t.dx*.6);
   ctx.save();ctx.translate(t.x*sx,t.y*sy);ctx.rotate(a);ctx.globalAlpha=strength*v.faces*.65;ctx.lineCap='round';
   // Mouth follows a detected face hypothesis; use locally colored contours.
   const d=t.dx*sx,r=t.r*sx;ctx.strokeStyle=rgb(c,.42);ctx.lineWidth=Math.max(1,r*.15);
   ctx.beginPath();ctx.moveTo(-d*.25,d*.60);ctx.quadraticCurveTo(0,d*(.65+.04*Math.sin(phase)*v.motion),d*.25,d*.60);ctx.stroke();
   ctx.strokeStyle=rgb(c,1.15,15);ctx.lineWidth=Math.max(1,r*.08);ctx.beginPath();ctx.moveTo(-d*.18,d*.69);ctx.quadraticCurveTo(0,d*.75,d*.18,d*.69);ctx.stroke();ctx.restore();
  }
  return {process(frame,v){
   const w=frame.width,h=frame.height,ratio=Math.min(1,160/w,120/h),sw=Math.max(1,Math.round(w*ratio)),sh=Math.max(1,Math.round(h*ratio));
   if(output.width!==w||output.height!==h){output.width=w;output.height=h;tracks=[];last=-Infinity;}
   if(scan.width!==sw||scan.height!==sh){scan.width=sw;scan.height=sh;tracks=[];last=-Infinity;previous=null;current=new Uint8Array(sw*sh);}
   ctx.globalAlpha=1;ctx.drawImage(frame.payload,0,0,w,h);
   if(v.mix===0||v.intensity===0){tracks=[];last=-Infinity;return {...frame,payload:output,backend:'Pareidolia / bypass',engine:'pareidolia'};}
   const now=frame.receivedAt,key=[v.sensitivity,v.scale,v.density,v.faces].join(',');
   if(now-last>=scanInterval||key!==lastKey){
    const started=performance.now();
    read.drawImage(frame.payload,0,0,sw,sh);pixels=read.getImageData(0,0,sw,sh).data;
    if(!current||current.length!==sw*sh)current=new Uint8Array(sw*sh);luminance(pixels,current);motionState=estimateMotion(previous,current,sw,sh);tracks=moveTracks(tracks,motionState,sw,sh);if(!previous)previous=new Uint8Array(sw*sh);const tmp=previous;previous=current;current=tmp;
    const d=analyze(pixels,sw,sh,v),faces=v.faces>.04?d.faces.map(f=>({...f,kind:'face'})):[],singles=v.faces>.04?d.eyes:[...d.eyes,...d.faces.flatMap(f=>[f.a,f.b])];
    const items=[...faces,...singles.slice(0,Math.round(1+v.density*8)).map(e=>({...e,kind:'eye'}))];
    tracks=track(tracks,items,motionState.cut?0:v.persistence);last=now;lastKey=key;analysisMs=performance.now()-started;scanInterval=Math.max(125,Math.min(350,analysisMs*5));
   }
   const phase=now*.0025;
   for(const t of tracks){const s=t.life*v.intensity*v.mix*clamp(.55+t.score*2,.55,1);if(t.kind==='face')face(t,s,v,phase);else eye(t.x,t.y,t.r,0,s,v,phase);}
   return {...frame,payload:output,backend:'2D / CV',engine:'pareidolia',engineNote:tracks.filter(t=>t.kind==='face').length+' faces · '+tracks.filter(t=>t.kind==='eye').length+' eyes · CV '+analysisMs.toFixed(1)+' ms · '+Math.round(1000/scanInterval)+' Hz'};
  },reset(){tracks=[];last=-Infinity;lastKey='';previous=null;},dispose(){scan.width=output.width=patch.width=1;tracks=[];pixels=null;}};
 }
});
