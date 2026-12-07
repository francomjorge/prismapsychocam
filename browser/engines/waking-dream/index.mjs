import {vertex,ascent,composite} from './shader.mjs';
import {createCpuDream} from './cpu.mjs';
const p=(id,label,min,max,def,step)=>({id,label,type:'number',min,max,default:def,step});
const descriptor=Object.freeze({
 id:'waking-dream',label:'Waking Dream',apiVersion:1,
 parameters:[p('intensity','Intensity',0,1,.85,.01),p('iterations','Iterations',1,8,4,1),p('scale','Scale',1,8,2,1),p('detail','Detail',0,1,.65,.01),p('color','Color',0,1,.65,.01),p('mix','Mix',0,1,1,.01)],
 create(){
  const canvas=document.createElement('canvas');
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:true});
  if(!gl)throw Error('WebGL2 no disponible');
  const programs=[],textures=[],buffers=[],shaders=[];let vao,w=0,h=0,dead=false,sourceW=0,sourceH=0;
  function shader(kind,src){const s=gl.createShader(kind);shaders.push(s);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
  function program(src){const a=shader(gl.VERTEX_SHADER,vertex),b=shader(gl.FRAGMENT_SHADER,src),p=gl.createProgram();programs.push(p);gl.attachShader(p,a);gl.attachShader(p,b);gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p;}
  function tex(){const t=gl.createTexture();textures.push(t);gl.bindTexture(gl.TEXTURE_2D,t);for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);return t;}
  function dispose(){if(dead)return;dead=true;for(const p of programs)gl.deleteProgram(p);for(const s of shaders)gl.deleteShader(s);for(const t of textures)gl.deleteTexture(t);for(const f of buffers)gl.deleteFramebuffer(f);if(vao)gl.deleteVertexArray(vao);gl.getExtension('WEBGL_lose_context')?.loseContext();}
  let a,b,source,ping;
  try{a=program(ascent);b=program(composite);vao=gl.createVertexArray();gl.bindVertexArray(vao);source=tex();ping=[0,1].map(()=>{const t=tex(),f=gl.createFramebuffer();buffers.push(f);return {t,f};});}catch(e){dispose();throw e;}
  function size(width,height){if(w===width&&h===height)return;w=width;h=height;canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h);
   for(const {t,f} of ping){gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('GPU framebuffer incompleto');}
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);}
  const uniformCache=new Map();const u=(p,k)=>{if(!uniformCache.has(p))uniformCache.set(p,new Map());const m=uniformCache.get(p);if(!m.has(k))m.set(k,gl.getUniformLocation(p,k));return m.get(k);};
  function bind(p,key,t,unit){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);gl.uniform1i(u(p,key),unit);}
  return {backend:'WebGL2',process(frame,v){
   if(dead||gl.isContextLost())throw Error('Contexto GPU perdido');size(frame.width,frame.height);gl.bindVertexArray(vao);
   gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,source);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
   if(sourceW!==frame.width||sourceH!==frame.height){gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,frame.payload);sourceW=frame.width;sourceH=frame.height;}else gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,frame.payload);
   gl.useProgram(a);gl.uniform2f(u(a,'pixel'),1/w,1/h);gl.uniform1f(u(a,'scale'),v.scale);gl.uniform1f(u(a,'intensity'),v.intensity);gl.uniform1f(u(a,'detail'),v.detail);
   let current=source;
   for(let i=0;i<Math.round(v.iterations);i++){const dest=ping[i%2];gl.bindFramebuffer(gl.FRAMEBUFFER,dest.f);bind(a,'image',current,0);gl.drawArrays(gl.TRIANGLES,0,3);current=dest.t;}
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.useProgram(b);bind(b,'image',current,0);bind(b,'original',source,1);gl.uniform1f(u(b,'mixAmount'),v.mix);gl.uniform1f(u(b,'color'),v.color);gl.uniform1f(u(b,'strength'),v.intensity);gl.uniform1f(u(b,'detail'),v.detail);gl.uniform1f(u(b,'scale'),v.scale);gl.uniform1f(u(b,'iterations'),v.iterations);gl.uniform2f(u(b,'pixel'),1/w,1/h);gl.drawArrays(gl.TRIANGLES,0,3);
   const err=gl.getError();if(err!==gl.NO_ERROR)throw Error('WebGL error '+err);
   return {...frame,payload:canvas,backend:'WebGL2',engine:'waking-dream'};
  },reset(){},dispose};
 }
});

export default Object.freeze({...descriptor,create(context={}){
 let active;
 try{active=context.forceCpu?createCpuDream('CPU selected'):descriptor.create();}catch(e){active=createCpuDream(e.message);}
 return {process(frame,v){try{return active.process(frame,v);}catch(e){if(active.backend==='CPU')throw e;active.dispose();active=createCpuDream(e.message);return active.process(frame,v);}},reset(){active.reset();},dispose(){active.dispose();}};
}});
