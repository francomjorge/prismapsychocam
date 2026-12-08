// Incremental multipart decoder: one allocation per JPEG, no repeated copies of a growing buffer.
const decoder=new TextDecoder(),MAX_FRAME=384*1024,MAX_HEADER=2048;
export function createMjpegParser(onFrame,onInvalid=()=>{}){
 const header=new Uint8Array(MAX_HEADER);
 let used=0,frame=null,offset=0;
 function push(chunk){
  let i=0;
  while(i<chunk.length){
   if(!frame){
    const byte=chunk[i++];
    if(used===MAX_HEADER)throw Error('Invalid MJPEG header');
    header[used++]=byte;
    if(used<4||header[used-4]!==13||header[used-3]!==10||header[used-2]!==13||byte!==10)continue;
    const h=decoder.decode(header.subarray(0,used)),m=h.match(/Content-Length:\s*(\d+)/i),n=m?Number(m[1]):0;
    if(!h.includes('--prismapcamera')||n<4||n>MAX_FRAME)throw Error('Invalid MJPEG frame length');
    frame=new Uint8Array(n);offset=0;used=0;
   }else{
    const n=Math.min(frame.length-offset,chunk.length-i);
    frame.set(chunk.subarray(i,i+n),offset);i+=n;offset+=n;
    if(offset===frame.length){
     const complete=frame;frame=null;offset=0;
     let end=complete.length-1;
     while(end>1&&!(complete[end]===217&&complete[end-1]===255))end--;
     if(complete[0]===255&&complete[1]===216&&end>1)onFrame(complete.subarray(0,end+1));
     else onInvalid('JPEG incompleto');
    }
   }
  }
 }
 return {push};
}
export async function readMjpeg(url,signal,onFrame,onInvalid,onHeaders=()=>{}){
 const r=await fetch(url,{cache:'no-store',signal});
 if(!r.ok){const message=await r.text().catch(()=> '');throw Error('Stream HTTP '+r.status+' '+message.slice(0,180));}if(!r.body)throw Error('Stream sin cuerpo');
 onHeaders(r);
 const reader=r.body.getReader(),parser=createMjpegParser(onFrame,onInvalid);
 try{while(true){const {value,done}=await reader.read();if(done)throw Error('Stream cerrado');parser.push(value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
