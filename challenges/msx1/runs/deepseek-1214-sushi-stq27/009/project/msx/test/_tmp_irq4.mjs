import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
// watch vdp status reads (port 0x99) and e.g. BIOS timer variables
const v = m.vdp;
const origRead = v.readControl.bind(v);
let reads = 0;
v.readControl = function(){ reads++; const r = origRead(); return r; };
let ev=[];
const origInt = m.cpu.interrupt.bind(m.cpu);
m.cpu.interrupt = function(){
  ev.push({now:m.now,fr:m.frameCount,reads,frameIrq:v.frameIrq,status:v.status, line: v.line});
  return origInt();
};
m.runFrame(); m.runFrame();
console.log(JSON.stringify(ev));
console.log('after: frameIrq', v.frameIrq, 'status', v.status, 'reads', reads);
// check BIOS hook FD9F vs 0038 handler: BIOS interrupt handler at 0x38 jumps to 0x1803? (from bytes: c3 03 18)
// disassemble 0x1803 handler-ish
