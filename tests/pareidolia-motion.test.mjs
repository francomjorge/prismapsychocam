import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateMotion,moveTracks} from '../browser/engines/pareidolia/motion.mjs';
test('scene translation moves features in same direction',()=>{const w=100,h=80,p=new Uint8Array(w*h),c=new Uint8Array(w*h);let seed=123;for(let i=0;i<p.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;p[i]=seed>>>24;}for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(x>=4&&y>=2)c[y*w+x]=p[(y-2)*w+x-4];const m=estimateMotion(p,c,w,h);assert.equal(m.dx,4);assert.equal(m.dy,2);assert.equal(m.cut,false);assert.deepEqual(moveTracks([{x:10,y:10}],m,w,h),[{x:14,y:12}]);});
test('scene cut discards tracked motifs',()=>{assert.deepEqual(moveTracks([{x:10,y:10}],{cut:true},100,80),[]);});
