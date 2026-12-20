import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
let ev=[];
const origInt = m.cpu.interrupt.bind(m.cpu);
m.cpu.interrupt = function(){
  const t0 = m.now;
  const ret = origInt();
  ev.push({at: t0, frame: m.frameCount, stackTop: m.ram[(m.cpu.sp|0xffff)]+256*m.ram[(m.cpu.sp+1)&0xffff]});
  return ret;
};
// trace the BIOS 0x38 ISR: hook pc values at step
const origStep = m.cpu.step.bind(m.cpu);
let tracePcs=[];
let recording=false;
let frame0 = m.frameCount;
m.cpu.step = function(){
  const pc = m.cpu.pc;
  const r = origStep();
  if (pc === 0x0038 || pc === 0xFD9F) tracePcs.push(pc.toString(16)+':'+r);
  return r;
};
for (let f=0; f<3; f++) m.runFrame();
console.log('interrupts', ev.map(e=>`frame ${e.frame} at ${e.at} stack ${e.stackTop.toString(16)}`).join(' | '));
console.log('pc visited', tracePcs.slice(0,30));
// check whether status register read occurs in ISR: dump bytes at 0x38 and vector
const rd = (a)=> (a<0x4000? bios[a] : m.ram[a]);
console.log('0x38 bytes:', [0,1,2,3,4,5,6,7].map(i=>rd(0x38+i).toString(16)).join(' '));
// handshake: check if IN A,(99) happens during ISR (port 0x99 read) by watching readPort
let reads99=[];
const origReadPort = m.readPort.bind(m);
