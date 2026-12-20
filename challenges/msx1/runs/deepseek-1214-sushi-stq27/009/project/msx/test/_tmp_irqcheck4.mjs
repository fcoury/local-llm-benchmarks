import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
const v0 = m.ram[0xE0E3];
const distinct=[]; let prev=m.ram[0xE0E3];
for (let i=0;i<600;i++){ m.runFrame(); const v=m.ram[0xE0E3]; if (v!==prev){ distinct.push([i,v]); prev=v; } }
console.log('start', v0, 'after 600 frames', m.ram[0xE0E3]);
console.log('first 12 changes', distinct.slice(0,12).map(x=>x.join(':')).join(' '));
console.log('avg frames per unit:', distinct.length>1 ? ((distinct[distinct.length-1][0]-distinct[0][0])/(distinct.length-1)).toFixed(1) : 'n/a');
