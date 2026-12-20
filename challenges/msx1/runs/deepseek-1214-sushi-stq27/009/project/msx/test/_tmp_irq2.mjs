import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
let events=[];
const origInt = m.cpu.interrupt.bind(m.cpu);
m.cpu.interrupt = function(){
  events.push({now: m.now, line: m.vdp.line, frame: m.frameCount, frameIrq: m.vdp.frameIrq, status: m.vdp.status});
  return origInt();
};
m.runFrame(); m.runFrame();
console.log('events', events.map(e=>JSON.stringify(e)).join('\n'));
console.log('frame now', m.now, 'frames', m.frameCount);
// push PC in each interrupt? trace the isr by capturing the stack/vector
// Also count where interrupts happen within the frame (now modulo 59736)
for (const e of events) console.log('frameOffset', (e.now % 59736), 'line', e.line);
