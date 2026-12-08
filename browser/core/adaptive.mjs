// Adaptive inference size, never changes source resolution or the selected model.
export const SIZES=[64,80,96,112,128,144,160,192,224,256,320,384];
export function nextSize({size,gpuMs,rxFps,outFps,target=20,ceiling=384,stable=0}){
 const goal=Math.min(target,rxFps>3?rxFps:target),budget=1000/goal;
 const usable=SIZES.filter(n=>n<=ceiling);
 if(!usable.length)return 64;
 const current=usable.reduce((a,b)=>Math.abs(b-size)<Math.abs(a-size)?b:a);
 if(Number.isFinite(gpuMs)&&gpuMs>budget*1.2){
  const desired=current*Math.sqrt(budget*.85/gpuMs);
  return usable.filter(n=>n<=desired).at(-1)||usable[0];
 }
 if(outFps>0&&outFps<goal*.72&&rxFps>goal*.85)return usable.filter(n=>n<current).at(-1)||current;
 if(stable>=3&&Number.isFinite(gpuMs)&&gpuMs<budget*.65&&outFps>=goal*.85)return usable.find(n=>n>current)||current;
 return current;
}
