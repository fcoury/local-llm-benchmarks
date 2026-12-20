import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<60*5;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for (let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<60*5;i++) m.runFrame();
const orig=m.cpu.step.bind(m.cpu);
let frames=[];
for (let f=0; f<6; f++) {
  let list=[]; let cyc=0;
  m.cpu.step=function(){ const pc=m.cpu.pc; const t=orig(); list.push([pc,t]); cyc+=t; return t; };
  m.runFrame();
  frames.push({n:list.length,cyc, list});
}
m.cpu.step=orig;
for (const fr of frames) {
  const h={}; for(const [pc,t] of fr.list){ const k=pc.toString(16)+':'+t; h[k]=(h[k]||0)+1; }
  console.log('frame instr',fr.n,'cyc',fr.cyc,'top:', Object.entries(h).sort((a,b)=>b[1]-a[1]).slice(0,8).map(x=>x.join('=')).join(' '));
}
// history CSR says 32 frames per countdown; this is too slow
