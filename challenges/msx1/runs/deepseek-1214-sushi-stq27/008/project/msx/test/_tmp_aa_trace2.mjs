import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
// measure the loop interval precisely in frames
const vals=[];
for (let i=0;i<120;i++){ m.runFrame(); vals.push(m.ram[0xE0E3]); }
let changes=[]; let prev=vals[0];
vals.forEach((v,i)=>{ if(v!==prev){changes.push([i,v]);prev=v;} });
console.log('changes:',changes.join(' | '));
