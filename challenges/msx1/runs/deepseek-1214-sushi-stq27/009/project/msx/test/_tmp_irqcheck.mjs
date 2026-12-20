import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
let irq=0; const oi=m.cpu.interrupt.bind(m.cpu); m.cpu.interrupt=function(){irq++; return oi();};
const cnt=[];
for (let i=0;i<120;i++){ irq=0; m.runFrame(); cnt.push(irq); }
console.log('irqs/frame:', [...new Set(cnt)].join(','), 'avg', (cnt.reduce((a,b)=>a+b,0)/cnt.length).toFixed(2));
// Countdown rate
const vals=[]; let changes=[];
for (let i=0;i<180;i++){ m.runFrame(); vals.push(m.ram[0xE0E3]); }
let prev=vals[0]; vals.forEach((v,i)=>{ if(v!==prev){changes.push(i+':'+v); prev=v;} });
console.log('start', vals[0], 'changes', changes.join(' '));
