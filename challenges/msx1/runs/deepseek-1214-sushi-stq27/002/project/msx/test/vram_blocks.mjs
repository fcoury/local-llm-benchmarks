import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const [romFile, mapperName, framesStr] = process.argv.slice(2);
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
const rom = fs.readFileSync(root + '/rom/' + romFile);
m.installCart(rom, createMapper(rom, mapperName || 'linear'), 1);
m.bootWithCart();
const frames = +(framesStr || 200);
for (let f=0; f<frames; f++) m.runFrame();
const v = m.vdp;
console.log('regs', Array.from(v.regs).map(x=>x.toString(16).padStart(2,'0')).join(' '), 'pc', m.cpu.pc.toString(16));
for (let blk=0; blk<8; blk++) {
  const a=blk*0x800; let nz=0, first=null, last=null;
  for (let i=0;i<0x800;i++){ if (v.vram[a+i]) { nz++; if(first===null) first=i; last=i; } }
  console.log('block', blk, 'base', a.toString(16), 'nonzero', nz, 'first', first, 'last', last, 'sample', Array.from(v.vram.subarray(a, a+16)).map(x=>x.toString(16).padStart(2,'0')).join(' '));
}
const nameBase=(v.regs[2]&0xf)<<10; const cols=(v.regs[0]&2)?40:32;
let s='';
for (let r=0;r<24;r++){ let line=''; for(let c=0;c<cols;c++){ const ch=v.vram[(nameBase+r*cols+c)&0x3fff]; line += ch>=0x20&&ch<0x7f?String.fromCharCode(ch):'.'; } s+=line+'\n'; }
console.log(s);
