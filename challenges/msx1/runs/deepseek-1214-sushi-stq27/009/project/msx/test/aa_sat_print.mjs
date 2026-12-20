import fs from 'node:fs';
import { MSX, createMapper, PAL } from '../emu/machine.js';
const m = new MSX(); m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const aa = fs.readFileSync('rom/antartic-adventure.rom'); m.installCart(aa, createMapper(aa, 'linear'), 1); m.bootWithCart();
let f=0; for(;f<330;f++) m.runFrame(); m.keyboard.setKey(0,2,true);
for(;f<336;f++) {m.runFrame(); if(f===333)m.keyboard.setKey(0,2,false);}
while(f < 700){ m.runFrame(); f++; }
const r=m.vdp.regs, sb=(r[5]&0x7f)<<7, v=m.vdp.vram;
for(let i=0;i<32;i++) { const p=sb+i*4; const sy=v[p], sx=v[p+1], pat=v[p+2], col=v[p+3]; if(sy===0xd0) { console.log(i,'END'); break;} if((col&15)) console.log(i, sy, sx, pat.toString(16), (col&15), (col&128)?'EC':''); }
console.log('frame',f,'pc',m.cpu.pc.toString(16));
