import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/magical-tree.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<650;i++) m.runFrame();
for (let t=0;t<2;t++){ m.keyboard.setKey(8,6,true); for(let i=0;i<6;i++) m.runFrame(); m.keyboard.setKey(8,6,false); for(let i=0;i<25;i++) m.runFrame(); }
console.log('menu ram E042', m.ram[0xe042]);
m.keyboard.setKey(8,0,true); for(let i=0;i<6;i++) m.runFrame(); m.keyboard.setKey(8,0,false); for(let i=0;i<180;i++) m.runFrame();
console.log('E002', m.ram[0xe002].toString(16));
const satBase=((m.vdp.regs[5]&0x7f)<<7);
const px=()=>{ let xs=[]; for(let k=8;k<12;k++) xs.push(m.vdp.vram[satBase+k*4+1]); return xs; };
console.log('start px', px());
const snap=()=>{ return px().join(','); };
// run 300 frames recording px and y every 10 frames
for (let f=0; f<300; f++){ if(f%20===0) console.log(f, snap(), 'y', [8,9,10,11].map(k=>m.vdp.vram[satBase+k*4]).join(',')); m.runFrame(); }
// Now hold right
m.keyboard.setKey(8,7,true);
let prev=snap();
for (let f=0; f<200; f++){ m.runFrame(); const cur=snap(); if(cur!==prev){ console.log('R f',f, cur); prev=cur; } }
m.keyboard.setKey(8,7,false);
m.keyboard.setKey(8,4,true);
prev=snap(); console.log('after R release px', prev);
for (let f=0; f<200; f++){ m.runFrame(); const cur=snap(); if(cur!==prev){ console.log('L f',f, cur); prev=cur; } }
m.keyboard.setKey(8,4,false);
