// Assessment measures completed frames, not GPU submissions. Thresholds are product targets.
export const percentile=(xs,p)=>{const a=xs.filter(Number.isFinite).sort((a,b)=>a-b);return a.length?a[Math.max(0,Math.ceil(a.length*p)-1)]:null;};
export function band(value,green,yellow,lower=false){if(value===null||!Number.isFinite(value))return 'unknown';return lower?(value<=green?'green':value<=yellow?'yellow':'red'):(value>=green?'green':value>=yellow?'yellow':'red');}
export function assess(row){
 const utilization=row.rxFps>0?Math.min(1,row.outFps/row.rxFps):null;
 const badRate=row.received+row.invalid>0?row.invalid/(row.received+row.invalid):null;
 const levels={rx:band(row.rxFps,18,10),out:band(row.outFps,18,10),utilization:band(utilization,.85,.6),gap:band(row.gapP95,80,150,true),invalid:band(badRate,0,.01,true)};
 const values=Object.values(levels);
 const status=values.includes('red')?'red':values.includes('unknown')?'unknown':values.includes('yellow')?'yellow':'green';
 return {...row,utilization,badRate,levels:{...levels,gpu:band(row.gpuMs,55.6,100,true),completion:band(row.completionP95,80,150,true),decode:band(row.decodeP95,15,35,true)},status};
}
export function recommend(rows){
 const usable=rows.filter(r=>r.processor==='model'&&r.completed>=3&&r.outFps>0);
 if(!usable.length)return null;
 const green=usable.filter(r=>r.status==='green');
 if(green.length)return [...green].sort((a,b)=>b.size-a.size||a.octaves-b.octaves)[0];
 const yellow=usable.filter(r=>r.status==='yellow');
 const pool=yellow.length?yellow:usable;
 const fastest=Math.max(...pool.map(r=>r.outFps));
 return pool.filter(r=>r.outFps>=fastest*.90).sort((a,b)=>b.size-a.size||a.octaves-b.octaves)[0];
}
