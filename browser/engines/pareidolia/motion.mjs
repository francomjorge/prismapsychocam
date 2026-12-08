// Robust global image translation estimate for small inter-frame camera motion.
export function luminance(rgba,out){for(let i=0,j=0;i<out.length;i++,j+=4)out[i]=(rgba[j]*77+rgba[j+1]*150+rgba[j+2]*29)>>8;return out;}
export function estimateMotion(prev,cur,w,h,radius=6){
 if(!prev||prev.length!==cur.length||w<32||h<32)return {dx:0,dy:0,confidence:0,cut:false};
 const margin=radius+3;let texture=0,count=0;
 for(let y=margin;y<h-margin;y+=4)for(let x=margin;x<w-margin;x+=4){const i=y*w+x;texture+=Math.abs(cur[i+1]-cur[i-1])+Math.abs(cur[i+w]-cur[i-w]);count++;}
 if(texture/Math.max(1,count)<4)return {dx:0,dy:0,confidence:0,cut:false};
 function cost(dx,dy){let sum=0,n=0;for(let y=margin;y<h-margin;y+=4)for(let x=margin;x<w-margin;x+=4){const i=y*w+x,j=(y-dy)*w+x-dx;sum+=Math.min(48,Math.abs(cur[i]-prev[j]));n++;}return sum/Math.max(1,n);}
 const zero=cost(0,0);let best=zero,bx=0,by=0;
 for(let dy=-radius;dy<=radius;dy+=2)for(let dx=-radius;dx<=radius;dx+=2){const v=cost(dx,dy);if(v<best){best=v;bx=dx;by=dy;}}
 const cx=bx,cy=by;for(let dy=cy-1;dy<=cy+1;dy++)for(let dx=cx-1;dx<=cx+1;dx++){if(Math.abs(dx)>radius||Math.abs(dy)>radius)continue;const v=cost(dx,dy);if(v<best){best=v;bx=dx;by=dy;}}
 const improvement=(zero-best)/Math.max(1,zero);
 return {dx:improvement>.16?bx:0,dy:improvement>.16?by:0,confidence:improvement,cut:best>23};
}
export function moveTracks(tracks,m,w,h){if(m.cut)return [];return tracks.map(t=>({...t,x:t.x+m.dx,y:t.y+m.dy})).filter(t=>t.x>=0&&t.x<w&&t.y>=0&&t.y<h);}
