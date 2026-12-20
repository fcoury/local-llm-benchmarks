import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
// Dump RAM near 0xE0E3 and watch it every frame; also watch FD9F area (RAM 0xFD9F) along with BIOS hook bytes
const m2 = m;
for (const addr of [0xE0E3, 0xFD9F, 0xFC9E, 0xFBE7, 0xFBF6]) {
  console.log(addr.toString(16), Array.from({length:4},(_,i)=>m2.ram[addr+i].toString(16)).join(' '));
}
