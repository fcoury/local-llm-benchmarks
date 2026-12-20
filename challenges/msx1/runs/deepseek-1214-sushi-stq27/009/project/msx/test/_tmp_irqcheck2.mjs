import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
const seq=[];
for (let i=0;i<60*4;i++){ m.runFrame(); seq.push(m.ram[0xE0E3]); }
let out=[]; let prev=seq[0];
seq.forEach((v,i)=>{ if(v!==prev){ out.push(i+':'+prev+'->'+v); prev=v; } });
console.log(out.join(' '));
