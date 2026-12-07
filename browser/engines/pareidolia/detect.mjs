// Multiscale dark-center / bright-surround detector and bilateral face hypothesis.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function analyze(rgba,w,h,{sensitivity=.65,scale=.5,density=.6}={}){
 const stride=w+1,ii=new Float32Array(stride*(h+1)),sq=new Float32Array(ii.length);
 for(let y=0;y<h;y++){let row=0,rowSq=0;for(let x=0;x<w;x++){const i=(y*w+x)*4,l=(rgba[i]*.299+rgba[i+1]*.587+rgba[i+2]*.114)/255;row+=l;rowSq+=l*l;const k=(y+1)*stride+x+1;ii[k]=ii[k-stride]+row;sq[k]=sq[k-stride]+rowSq;}}
 function mean(x,y,rx,ry,table=ii){const a=clamp(Math.round(x-rx),0,w),b=clamp(Math.round(x+rx+1),0,w),c=clamp(Math.round(y-ry),0,h),d=clamp(Math.round(y+ry+1),0,h);return (table[d*stride+b]-table[c*stride+b]-table[d*stride+a]+table[c*stride+a])/Math.max(1,(b-a)*(d-c));}
 const points=[],threshold=.075-.045*sensitivity;
 for(const r0 of [3,5,8,12]){
  const r=Math.max(2,Math.round(r0*(.65+.85*scale))),step=Math.max(2,Math.round(r/2));
  for(let y=r*2;y<h-r*2;y+=step)for(let x=r*2;x<w-r*2;x+=step){
   const center=mean(x,y,r*.48,r*.34),outer=mean(x,y,r*1.45,r),left=mean(x-r,y,r*.38,r*.5),right=mean(x+r,y,r*.38,r*.5),top=mean(x,y-r*.8,r*.65,r*.25),bottom=mean(x,y+r*.8,r*.65,r*.25);
   const variance=Math.max(0,mean(x,y,r*1.45,r,sq)-outer*outer);
   const contrast=outer-center,score=contrast*.55+Math.min(left-center,right-center)*.25+Math.min(top-center,bottom-center)*.2+Math.sqrt(variance)*.10-Math.abs(left-right)*.1;
   if(contrast>threshold*.55&&variance>.0008&&score>threshold)points.push({x,y,r,score,tone:center});
  }
 }
 points.sort((a,b)=>b.score-a.score);
 const eyes=[];
 for(const p of points){if(eyes.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<Math.max(q.r,p.r)*1.25))continue;eyes.push(p);if(eyes.length>=40)break;}
 const pairs=[];
 for(let i=0;i<eyes.length;i++)for(let j=i+1;j<eyes.length;j++){
  let a=eyes[i],b=eyes[j];if(a.x>b.x)[a,b]=[b,a];const dx=b.x-a.x,dy=b.y-a.y,r=(a.r+b.r)/2,dist=Math.hypot(dx,dy);
  if(dx<r*2.7||dx>r*7.5||Math.abs(dy)>dx*.32||Math.min(a.r,b.r)/Math.max(a.r,b.r)<.6)continue;
  const mx=(a.x+b.x)/2,my=(a.y+b.y)/2+dx*.64;if(my+r>=h)continue;
  const mouth=mean(mx,my,dx*.24,r*.35),surround=mean(mx,my,dx*.3,r*1.3),mouthScore=Math.max(0,surround-mouth);
  const score=(a.score+b.score)*.5+mouthScore*.3-Math.abs(a.tone-b.tone)*.12-Math.abs(dy)/dist*.07;
  pairs.push({x:(a.x+b.x)/2,y:(a.y+b.y)/2,r,dx,dy,score,a,b,mouthScore});
 }
 pairs.sort((a,b)=>b.score-a.score);const faces=[],used=new Set(),limit=Math.round(1+density*6);
 for(const p of pairs){if(used.has(p.a)||used.has(p.b)||faces.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<Math.max(q.dx,p.dx)*.8))continue;faces.push(p);used.add(p.a);used.add(p.b);if(faces.length>=limit)break;}
 return {faces,eyes:eyes.filter(p=>!used.has(p)).slice(0,Math.round(density*8))};
}
// Greedy bounded temporal association. Detections stay in scene coordinates, not fixed screen tiles.
export function track(previous,detections,persistence=.65){
 const next=[],used=new Set(),alpha=1-persistence*.65;
 for(const d of detections){let best=-1,dist=Infinity;for(let i=0;i<previous.length;i++){const p=previous[i];if(used.has(i)||p.kind!==d.kind)continue;const n=Math.hypot(p.x-d.x,p.y-d.y);if(n<Math.max(p.r,d.r)*1.8&&n<dist){dist=n;best=i;}}
 if(best>=0){used.add(best);const p=previous[best],q={...d,life:Math.min(1,p.life+.3),miss:0};for(const k of ['x','y','r','dx','dy'])if(Number.isFinite(d[k])&&Number.isFinite(p[k]))q[k]=p[k]+(d[k]-p[k])*alpha;next.push(q);}else next.push({...d,life:.5,miss:0});}
 for(let i=0;i<previous.length;i++){const p=previous[i];if(!used.has(i)&&p.miss<1+Math.floor(persistence*3)&&p.life>.2)next.push({...p,life:p.life*(.45+persistence*.25),miss:p.miss+1});}
 return next.slice(0,24);
}
