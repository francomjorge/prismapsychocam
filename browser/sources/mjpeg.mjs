// ESP32 sends a Content-Length on every multipart JPEG. Keep only the newest complete frame.
const decoder=new TextDecoder();
export function createMjpegParser(onFrame){
 let buffer=new Uint8Array(0),length=0;
 const max=384*1024, marker='--prismapcamera';
 function push(chunk){
  const next=new Uint8Array(buffer.length+chunk.length);next.set(buffer);next.set(chunk,buffer.length);buffer=next;
  while(buffer.length){
   if(!length){let end=-1;for(let i=0;i+3<Math.min(buffer.length,2048);i++)if(buffer[i]===13&&buffer[i+1]===10&&buffer[i+2]===13&&buffer[i+3]===10){end=i;break;}
    if(end<0){if(buffer.length>2048)throw Error('Invalid MJPEG header');return;}
    const header=decoder.decode(buffer.subarray(0,end));const m=header.match(/Content-Length:\s*(\d+)/i);
    if(!header.includes(marker)||!m||Number(m[1])<4||Number(m[1])>max)throw Error('Invalid MJPEG frame length');
    length=Number(m[1]);buffer=buffer.slice(end+4);
   }
   if(buffer.length<length)return;
   const frame=buffer.slice(0,length);buffer=buffer.slice(length);length=0;
   if(frame[0]===255&&frame[1]===216){let end=frame.length-1;while(end>1&&!(frame[end]===217&&frame[end-1]===255))end--;if(end>1)onFrame(frame.subarray(0,end+1));}
  }
 }
 return {push};
}
export async function readMjpeg(url,signal,onFrame){
 const r=await fetch(url,{cache:'no-store',signal});
 if(!r.ok||!r.body)throw Error('Stream HTTP '+r.status);
 const reader=r.body.getReader(),parser=createMjpegParser(onFrame);
 try{while(true){const {value,done}=await reader.read();if(done)throw Error('Stream cerrado');parser.push(value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
