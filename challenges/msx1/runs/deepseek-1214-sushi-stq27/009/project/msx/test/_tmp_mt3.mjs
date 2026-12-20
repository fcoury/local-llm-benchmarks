import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/magical-tree.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<650;i++) m.runFrame();
for (let t=0;t<2;t++){ m.keyboard.setKey(8,6,true); for(let i=0;i<6;i++) m.runFrame(); m.keyboard.setKey(8,6,false); for(let i=0;i<25;i++) m.runFrame(); }
m.keyboard.setKey(8,0,true); for(let i=0;i<6;i++) m.runFrame(); m.keyboard.setKey(8,0,false);
for(let i=0;i<400;i++) m.runFrame();
const satBase=((m.vdp.regs[5]&0x7f)<<7);
const px=()=>{ let xs=[]; for(let k=8;k<12;k++) xs.push(m.vdp.vram[satBase+k*4+1]); return xs[0]; };
const py=()=>[8,9,10,11].map(k=>m.vdp.vram[satBase+k*4]);
console.log('start', px());
m.keyboard.setKey(8,7,true); for(let i=0;i<30;i++) m.runFrame(); m.keyboard.setKey(8,7,false); for(let i=0;i<4;i++) m.runFrame();
console.log('after R', px());
m.keyboard.setKey(8,4,true); for(let i=0;i<30;i++) m.runFrame(); m.keyboard.setKey(8,4,false); for(let i=0;i<4;i++) m.runFrame();
console.log('after L', px());
const y0=py(); m.keyboard.setKey(8,0,true); for(let i=0;i<6;i++) m.runFrame(); m.keyboard.setKey(8,0,false); for(let i=0;i<10;i++) m.runFrame();
console.log('y0', y0, 'y1', py());
