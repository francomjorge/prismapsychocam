import test from 'node:test';
import assert from 'node:assert/strict';
import {createMjpegParser} from '../browser/sources/mjpeg.mjs';
const frame=Uint8Array.from([255,216,1,2,255,217]);
const header=new TextEncoder().encode('\r\n--prismapcamera\r\nContent-Type: image/jpeg\r\nContent-Length: 6\r\n\r\n');
const packet=Uint8Array.from([...header,...frame,...header,...frame]);
test('multipart parser survives every byte boundary and multiple frames',()=>{for(let split=0;split<=packet.length;split++){const got=[];const p=createMjpegParser(f=>got.push(f));p.push(packet.slice(0,split));p.push(packet.slice(split));assert.deepEqual(got,[frame,frame]);}});
test('reject oversized frames',()=>{const p=createMjpegParser(()=>{});assert.throws(()=>p.push(new TextEncoder().encode('--prismapcamera\r\nContent-Length: 999999\r\n\r\n')));});
