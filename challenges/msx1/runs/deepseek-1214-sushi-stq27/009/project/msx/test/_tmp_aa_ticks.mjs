import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
const orig=m.cpu.step.bind(m.cpu);
let all=[]; let cycHist={};
for (let f=0; f<600; f++) {
  let n=0;
  m.cpu.step=function(){ const pc=m.cpu.pc; const t=orig(); n++; cycHist[t]=(cycHist[t]||0)+1; all.push([f,pc,t]); return t; };
  m.runFrame();
}
m.cpu.step=orig;
console.log('total instr', all.length, 'per frame', (all.length/600).toFixed(1));
console.log('cycle cost histogram:', Object.entries(cycHist).sort((a,b)=>b[1]-a[1]).slice(0,15).map(x=>x[0]+'T='+x[1]).join(' '));
// count how many of each opcode cost
const pcHist={}; for(const [,pc,t] of all){ pcHist[pc]=(pcHist[pc]||0)+1; }
console.log('top pcs:', Object.entries(pcHist).sort((a,b)=>b[1]-a[1]).slice(0,10).map(x=>Number(x[0]).toString(16)+'='+x[1]).join(' '));
