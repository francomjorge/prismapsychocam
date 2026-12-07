import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,track} from '../browser/engines/pareidolia/detect.mjs';
function scene(flat=false){const w=160,h=120,p=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){let l=160;if(!flat&&((Math.hypot(x-54,y-42)<5)||(Math.hypot(x-88,y-42)<5)||(Math.abs(x-71)<10&&Math.abs(y-64)<2)))l=20;const i=(y*w+x)*4;p.set([l,l,l,255],i);}return p;}
test('flat image produces no invented face detections',()=>{const d=analyze(scene(true),160,120);assert.equal(d.faces.length,0);assert.equal(d.eyes.length,0);});
test('bilateral dark features produce a face hypothesis',()=>{const d=analyze(scene(),160,120,{sensitivity:.9,scale:.55,density:.7});assert.ok(d.faces.some(f=>Math.abs(f.x-71)<8&&Math.abs(f.y-42)<8));});
test('temporal matching follows small motion and expires unmatched features',()=>{let t=track([],[{kind:'eye',x:20,y:20,r:5,score:.4}]);t=track(t,[{kind:'eye',x:23,y:20,r:5,score:.4}],.8);assert.equal(t.length,1);assert.ok(t[0].x>20&&t[0].x<23);for(let i=0;i<8;i++)t=track(t,[],.8);assert.equal(t.length,0);});
