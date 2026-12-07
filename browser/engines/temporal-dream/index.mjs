import dream from '../waking-dream/index.mjs';
const p=(id,label,min,max,def,step)=>({id,label,type:'number',min,max,default:def,step});
export default Object.freeze({id:'temporal-dream',apiVersion:1,label:'Temporal Dream',
 parameters:[...dream.parameters,p('motion','Motion',0,1,.55,.01),p('speed','Speed',0,2,.65,.01),p('feedback','Feedback',0,.9,.38,.01)],
 create(context={}){
  const inner=dream.create(context),canvas=document.createElement('canvas'),history=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{alpha:false}),prev=history.getContext('2d',{alpha:false});
  if(!ctx||!prev){inner.dispose();throw Error('Canvas temporal no disponible');}
  let valid=false,last=0,phase=0;
  function reset(){valid=false;last=0;phase=0;inner.reset();}
  return {process(frame,v){
   const w=frame.width,h=frame.height;
   if(canvas.width!==w||canvas.height!==h){canvas.width=history.width=w;canvas.height=history.height=h;reset();}
   const now=frame.receivedAt,dt=last?Math.max(0,Math.min(150,now-last)):0;last=now;phase=(phase+dt*.002*v.speed)%(Math.PI*2);
   if(!v.mix||!v.intensity){ctx.drawImage(frame.payload,0,0,w,h);valid=false;return {...frame,payload:canvas,backend:'2D bypass',engine:'temporal-dream'};}
   const motion=v.motion*v.intensity*v.mix;
   const scale=Math.max(1,Math.min(8,v.scale*(1+Math.sin(phase)*motion*.45)));
   const color=Math.max(0,Math.min(1,v.color+Math.sin(phase*.7)*motion*.25));
   const result=inner.process(frame,{...v,scale,color});
   ctx.globalAlpha=1;ctx.drawImage(result.payload,0,0,w,h);
   if(valid&&v.feedback>0){
    const a=Math.pow(v.feedback,Math.max(1,dt)/66.7)*v.mix;
    const zoom=1+motion*(.025+.012*Math.sin(phase)),angle=motion*.012*Math.sin(phase);
    ctx.save();ctx.globalAlpha=Math.min(.9,a);ctx.translate(w/2,h/2);ctx.rotate(angle);ctx.scale(zoom,zoom);
    ctx.translate(Math.sin(phase)*motion*w*.012,Math.cos(phase)*motion*h*.012);
    ctx.drawImage(history,-w/2,-h/2,w,h);ctx.restore();
   }
   prev.drawImage(canvas,0,0,w,h);valid=true;
   return {...frame,payload:canvas,backend:result.backend+' + Temporal',engine:'temporal-dream',engineNote:result.engineNote};
  },reset,dispose(){inner.dispose();canvas.width=canvas.height=history.width=history.height=1;valid=false;}};
 }});
