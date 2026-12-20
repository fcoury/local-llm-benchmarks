import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const m = new MSX(); m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const aa = fs.readFileSync('rom/antartic-adventure.rom'); m.installCart(aa, createMapper(aa, 'linear'), 1); m.reset(); m.bootWithCart();
let f=0;
const origStep=m.cpu.step.bind(m.cpu); let lastPc=0; let log=[];
m.cpu.step=function(){const pc=m.cpu.pc; const t=origStep(); if((pc>=0x4540&&pc<0x49c0)&&log.length<120) log.push({pc,m:Array.from(m.vdp.regs),f}); return t;};
for(;f<330;f++)m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<5;i++){m.runFrame();f++;if(f===334)m.keyboard.setKey(0,2,false);}
for(;f<390;f++){m.runFrame(); if(f===360||f===368||f===380){ console.log('FRAME',f,'pc',m.cpu.pc.toString(16),'rows',Array.from(m.keyboard.rows).join(','),'regs',Array.from(m.vdp.regs).map(x=>x.toString(16)).join(' ')); }}
console.log(log.map(x=>`f${x.f} pc${x.pc.toString(16)}`).join('\n'));
