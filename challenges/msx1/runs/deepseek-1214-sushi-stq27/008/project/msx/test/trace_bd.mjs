import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
const rom = fs.readFileSync(root + '/rom/raven.rom');
m.installCart(rom, createMapper(rom, 'linear'), 1);
m.bootWithCart();
const c=m.cpu;
let log=[]; let on=false;
const orig=c.step.bind(c);
c.step=()=>{
  if (c.pc===0x04BD) {
    const de=(c.d<<8)|c.e; const v=m.readMem(de)|(m.readMem(de+1)<<8);
    log.push(`04BD C=${c.c} DE=${de.toString(16)} (*DE)=${v.toString(16)} ret=${(m.readMem(c.sp)|(m.readMem(c.sp+1)<<8)).toString(16)}`);
  }
  if (c.pc===0x0480) on=true;
  return orig();
};
for (let f=0; f<300; f++) m.runFrame();
console.log(log.filter(l=>l.includes('C=2')||l.includes('C=3')||l.includes('C=4')||l.includes('C=5')||l.includes('C=6')).slice(0,40).join('\n'));
