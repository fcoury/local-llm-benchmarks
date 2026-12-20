import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/magical-tree.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<650;i++) m.runFrame();
for (let t=0;t<2;t++){ m.keyboard.setKey(8,6,true); for(let i=0;i<6;i++) m.runFrame(); m.keyboard.setKey(8,6,false); for(let i=0;i<25;i++) m.runFrame(); }
m.keyboard.setKey(8,0,true); for(let i=0;i<6;i++) m.runFrame(); m.keyboard.setKey(8,0,false);
const satBase=((m.vdp.regs[5]&0x7f)<<7);
const px=()=>{ let xs=[]; for(let k=8;k<12;k++) xs.push(m.vdp.vram[satBase+k*4+1]); return xs[0]; };
for (let f=0; f<600; f++){ m.runFrame(); if(f%20===0) console.log(f, px(), 'ram200', m.ram[0x200].toString(16), 'e002', m.ram[0xe002].toString(16)); }
