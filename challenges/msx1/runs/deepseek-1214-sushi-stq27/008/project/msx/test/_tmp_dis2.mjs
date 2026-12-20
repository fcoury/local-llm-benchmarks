import { Z80 } from '../emu/z80.js';
const c = new Z80();
c.mem = new Uint8Array(65536);
import fs from 'node:fs';
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
rom.forEach((v,i)=>c.mem[i]=v);
const dis=['NOP','LD BC,d16','LD (BC),A','INC BC','INC B','DEC B','LD B,d8','RLCA','EX AF,AF','ADD HL,BC','LD A,(BC)','DEC BC','INC C','DEC C','LD C,d8','RRCA'];
for (const a of [0x44c0,0x44cf,0x44e0,0x4040,0x4043,0x4048]) {
  console.log(a.toString(16), Array.from({length:24},(_,i)=>c.mem[a+i].toString(16).padStart(2,'0')).join(' '));
}
// AA cartridge is at 4000-? in ROM offset 0: first 0x4000 of rom maps to 4000-7FFF. pc 4043 = rom[0x43]
// Print rom[0x43..0x60]
console.log('rom 0040:', Array.from(rom.slice(0x40,0x70)).map(x=>x.toString(16).padStart(2,'0')).join(' '));
