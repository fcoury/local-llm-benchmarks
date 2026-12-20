import fs from 'node:fs';
import { MSX } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
m.bootWithoutCart();
for (let f=0; f<150; f++) m.runFrame();
const v=m.vdp;
console.log('regs', Array.from(v.regs).map(x=>x.toString(16).padStart(2,'0')).join(' '));
for (let b=0;b<8;b++){ const a=b*0x800; let nz=0; for(let i=0;i<0x800;i++) if(v.vram[a+i]) nz++; console.log('block',b,a.toString(16),'nz',nz, Array.from(v.vram.subarray(a,a+12)).map(x=>x.toString(16).padStart(2,'0')).join(' ')); }
console.log('name @0x1800:', Array.from(v.vram.subarray(0x1800,0x1800+64)).map(x=>String.fromCharCode(x)).join(''));
