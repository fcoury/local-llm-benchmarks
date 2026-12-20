import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
const rd=(a)=>a<0x4000?bios[a]:m.ram[a] ?? 0;
// dump 0x1803 ISR disassembly bytes and hook at FD9F
console.log('hook FD9F:', Array.from({length:8},(_,i)=>rd(0xFD9F+i).toString(16)).join(' '));
// dump 0x1803..0x1850
console.log(Array.from({length:0x60},(_,i)=>rd(0x1803+i).toString(16).padStart(2,'0')).join(' '));
