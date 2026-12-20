import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
const rom = fs.readFileSync(root + '/rom/raven.rom');
m.installCart(rom, createMapper(rom, 'linear'), 1);
m.bootWithCart();
for (let f=0; f<3000; f++) m.runFrame();
const v = m.vdp.vram;
for (let b=0;b<8;b++){ const a=b*0x800; let nz=0, hist={}; for(let i=0;i<0x800;i++){ const x=v[a+i]; if(x) nz++; hist[x]=(hist[x]||0)+1;} const top=Object.entries(hist).sort((x,y)=>y[1]-x[1]).slice(0,4).map(([k,n])=>k+':'+n).join(' '); console.log('block',b,a.toString(16),'nz',nz,top); }
// dump name table row 0..5
for (let row=0; row<6; row++) { let s=''; for (let col=0; col<32; col++) s += v[0x1800+row*32+col].toString(16).padStart(2,'0')+' '; console.log('row',row,s); }
// colours at 0x2000+, 0x2800+, 0x3000+
for (const a of [0x2000,0x2800,0x3000]) { console.log(a.toString(16), Array.from(v.subarray(a,a+16)).map(x=>x.toString(16).padStart(2,'0')).join(' ')); }
// SAT
for (let i=0;i<8;i++){ const a=0x1f80+i*4; console.log('sat',i,[v[a],v[a+1],v[a+2],v[a+3]].map(x=>x.toString(16)).join(' ')); }
