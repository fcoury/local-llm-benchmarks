import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
// We want to know how irqPending gets re-set after being cleared at delivery: _vdpIrq() in runFrame is called after tickLine(line) at each line...
// But now line shows 0 at interrupt because v.line never updated? check v.tickLine method - does it update this.line? 
const v=m.vdp;
console.log('tickLine source:', v.tickLine.toString());
