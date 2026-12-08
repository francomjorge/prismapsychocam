// Bounded browser diagnostic buffer; initial logging is mandatory, live logging opt-in.
export function createBootLog({limit=240,clock=()=>performance.now()}={}){
 const started=clock(),startup=[],runtime=[];let phase='idle',live=false;
 return {get phase(){return phase},get live(){return live},
 setPhase(value){phase=value},setLive(value){live=!!value},
 write(level,message,details){
  if(phase==='running'&&!live)return false;
  const extra=details===undefined?'':' '+(typeof details==='string'?details:JSON.stringify(details));
  const line='+'+((clock()-started)/1000).toFixed(3)+'s ['+level+'] '+String(message)+extra;
  const lines=phase==='running'?runtime:startup;lines.push(line.slice(0,1800));if(lines.length>limit)lines.splice(0,lines.length-limit);return true;
 },text(){return [...startup,...runtime].join('\n')},get count(){return startup.length+runtime.length}};
}
