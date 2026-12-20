import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
const orig=m.cpu.step.bind(m.cpu);
let counts=[], cycles=[];
for (let f=0; f<30; f++) {
  let n=0, c=0, list=[];
  m.cpu.step=function(){ const pc=m.cpu.pc; const t=orig(); n++; c+=t; list.push([pc,t]); return t; };
  m.runFrame();
  counts.push(n); cycles.push(c);
  if (f===0) {
    const h={}; for(const [pc,t] of list){ const k=pc.toString(16)+':'+t; h[k]=(h[k]||0)+1; }
    console.log('frame0 top:', Object.entries(h).sort((a,b)=>b[1]-a[1]).slice(0,12).map(x=>x.join('=')).join(' '));
  }
}
m.cpu.step=orig;
console.log('instr/frame', counts.join(','));
console.log('cycles/frame', cycles.join(','));
console.log('avg instr', (counts.reduce((a,b)=>a+b)/counts.length).toFixed(0), 'avg cyc', (cycles.reduce((a,b)=>a+b)/cycles.length).toFixed(0));
