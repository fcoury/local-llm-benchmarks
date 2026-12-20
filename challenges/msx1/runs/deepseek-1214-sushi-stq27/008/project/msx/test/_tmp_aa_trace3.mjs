import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<120;i++) m.runFrame();
// trace 10 frames
const orig=m.cpu.step.bind(m.cpu);
let list=[]; let cyc=0;
m.cpu.step=function(){ const pc=m.cpu.pc; const t=orig(); list.push([pc,t]); cyc+=t; return t; };
m.runFrame(); m.cpu.step=orig;
console.log('instr', list.length, 'cyc', cyc);
const h={}; for(const [pc,t] of list){ const k=pc.toString(16)+':'+t; h[k]=(h[k]||0)+1; }
console.log(Object.entries(h).sort((a,b)=>b[1]-a[1]).slice(0,30).map(x=>x.join('=')).join(' '));
