import fs from 'node:fs';
import { MSX, createMapper, COLORS } from '../emu/machine.js';
const m = new MSX(); m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const aa = fs.readFileSync('rom/antartic-adventure.rom'); m.installCart(aa, createMapper(aa, 'linear'), 1); m.reset(); m.bootWithCart();
let f=0;
function sat() { const v=m.vdp.vram, sb=(m.vdp.regs[5]&0x7f)<<7; const a=[]; for(let i=0;i<32;i++){const p=sb+i*4;a.push([v[p],v[p+1],v[p+2],v[p+3]]);} return a; }
function brief(){const s=sat(); const c=s.filter(x=>x[2]||x[3]&15).map((x,i)=>`${x[0]},${x[1]},${x[2].toString(16)},${x[3].toString(16)}`); return c.join(' | ');}
for(;f<330;f++)m.runFrame(); m.keyboard.setKey(0,2,true); for(let i=0;i<5;i++){m.runFrame();f++;if(f===334)m.keyboard.setKey(0,2,false);}
for(;f<1100;f++){m.runFrame(); if(f>=360 && f<=560 && f%4===0) console.log(f,brief()); if(f>=560&&f<1100&&f%50===0) console.log(f,brief());}
