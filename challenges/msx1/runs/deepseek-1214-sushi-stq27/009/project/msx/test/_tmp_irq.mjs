import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
// count interrupts and hook pc at 0x4043 loop entry/exit and ISR (0x0038 / IM2 vector / FD9F)
let irq=0, isrCalls=[], irqAt=[];
const origInt = m.cpu.interrupt.bind(m.cpu);
m.cpu.interrupt = function(){ irq++; const im=m.cpu.im; const vec = im===2 ? m.cpu.rd16((m.cpu.i<<8)|0xff) : 0x38; isrCalls.push(vec.toString(16)); return origInt(); };
const origVdpIrq = m._vdpIrq.bind(m);
let frameStart = m.frameCount;
for (let f=0; f<120; f++) {
  const before = irq;
  m.runFrame();
  irqAt.push(irq-before);
}
console.log('irqs/frame:', [...new Set(irqAt)].join(','), 'avg', (irqAt.reduce((a,b)=>a+b,0)/irqAt.length).toFixed(2));
console.log('ISR vecs', [...new Set(isrCalls)].slice(0,10));
// what is H.TIMI hook (FD9F)? Check ram FD9F contents:
console.log('FD9F bytes', Array.from(m.ram.slice(0xFD9F,0xFDA5)).map(x=>x.toString(16)).join(' '));
console.log('frameIrq state', m.vdp.frameIrq);
