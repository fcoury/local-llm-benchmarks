import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
const hex=(a,n=16)=>Array.from({length:n},(_,i)=>m.readMem((a+i)&0xffff).toString(16).padStart(2,'0')).join(' ');
for (const pc of [0x4043, 0x44cf, 0x7748, 0x774f]) console.log(pc.toString(16), hex(pc+1, 12));
console.log('bytes at 4043:', m.readMem(0x4043).toString(16));
