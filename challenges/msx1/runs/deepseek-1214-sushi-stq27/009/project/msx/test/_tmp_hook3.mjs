import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
// Trace where PC goes from 0x38 and what calls FD9F (do a step trace during frames)
const orig=m.cpu.step.bind(m.cpu);
let trace=[]; let on=false;
m.cpu.step=function(){ const pc=m.cpu.pc; const r=orig(); if (on) trace.push(pc.toString(16)+':'+r); return r; };
// when interrupt fires turn on tracing
const oi=m.cpu.interrupt.bind(m.cpu); let depth=0;
m.cpu.interrupt=function(){ const pc=m.cpu.pc; const r=oi(); on=true; trace.push('INT from '+pc.toString(16)+' im='+m.cpu.im+' t='+r); return r; };
m.runFrame(); m.cpu.step=orig;
// Summarize unique PCs in trace
const seen={}; for (const t of trace){ const k=t.split(':')[0]; seen[k]=(seen[k]||0)+1; }
console.log('trace len', trace.length);
console.log(trace.slice(0,120).join(' | '));
console.log('unique pcs', Object.keys(seen).slice(0,60).join(' '));
