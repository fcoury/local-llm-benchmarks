import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
let ints=[]; const oi=m.cpu.interrupt.bind(m.cpu);
m.cpu.interrupt=function(){ ints.push({now:m.now, frame:m.frameCount, pc:m.cpu.pc.toString(16), iff1:m.cpu.iff1, im:m.cpu.im}); return oi(); };
for (let f=0; f<5; f++) m.runFrame();
console.log(ints.map(x=>JSON.stringify(x)).join('\n'));
// Also check IRQ assertion: print when status set at 192 and clear
const v=m.vdp; const ot=v.tickLine.bind(v); let lines=[];
v.tickLine=function(line){ ot(line); if(line===192) lines.push('tick192 frame='+m.frameCount+' now='+m.now+' frameIrq='+v.frameIrq); };
for (let f=0; f<3; f++) m.runFrame();
console.log(lines.join('\n'));
