import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const romFile = process.argv[2];
const mapper = process.argv[3] || 'linear';
const frames = +(process.argv[4] || 400);
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
const rom = fs.readFileSync(root + '/rom/' + romFile);
m.installCart(rom, createMapper(rom, mapper), 1);
m.bootWithCart();
const c = m.cpu, v = m.vdp;
const orig = v.writeControl.bind(v);
let prev=Array.from(v.regs);
const log=[];
v.writeControl = (val)=>{
  orig(val);
  if (val & 0x80) {
    const reg=val&7; const nv=v.regs[reg];
    if (nv!==prev[reg]) { log.push(`f${m.frameCount} pc=${c.pc.toString(16)} write R${reg}=${nv.toString(16).padStart(2,'0')} (prev ${prev[reg].toString(16).padStart(2,'0')})`); prev[reg]=nv; }
  }
};
for (let f=0; f<frames; f++) m.runFrame();
console.log(log.join('\n'));
console.log('final', Array.from(v.regs).map(x=>x.toString(16).padStart(2,'0')).join(' '));
