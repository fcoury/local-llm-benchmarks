import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
const v = m.vdp;
let log = [];
const origInt = m.cpu.interrupt.bind(m.cpu);
m.cpu.interrupt = function(){
  const pc = m.cpu.pc, sp = m.cpu.sp, im = m.cpu.im, iff1 = m.cpu.iff1;
  const r = origInt();
  log.push(`INT pc=${pc.toString(16)} sp=${sp.toString(16)} im=${im} iff1=${iff1} now=${m.now} line=${v.line} frameIrq=${v.frameIrq} vstatus=${v.status.toString(16)}`);
  return r;
};
const origTick = m.runFrame.bind(m);
// record when frameIrq is set (tickLine) by wrapping v.tickLine
const origTickLine = v.tickLine.bind(v);
v.tickLine = function(line){ origTickLine(line); if (v.frameIrq) log.push(`frameIrq set at line ${line} frame=${m.frameCount}`); };
m.runFrame();
console.log(log.join('\n'));
// Also capture stack contents at 0038 handler entry (PC points after vectorish?) via a step hook
// Inspect bytes at 0x1803..0x1830 from BIOS
const rd=(a)=>a<0x4000?bios[a]:m.ram[a];
console.log('CPU ISR range 0x1803:', Array.from({length:48},(_,i)=>rd(0x1803+i).toString(16).padStart(2,'0')).join(' '));
