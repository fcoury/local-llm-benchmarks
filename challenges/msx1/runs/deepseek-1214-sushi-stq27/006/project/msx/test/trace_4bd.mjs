import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
const rom = fs.readFileSync(root + '/rom/raven.rom');
m.installCart(rom, createMapper(rom, 'linear'), 1);
m.bootWithCart();
const c=m.cpu;
let started=false; let n=0;
const orig=c.step.bind(c);
c.step=()=>{
  if (c.pc===0x0489) started=true;  // C=3 call site
  if (started && c.pc>=0x04bd && c.pc<=0x04DB) {
    console.log('pc', c.pc.toString(16), 'a',c.a.toString(16),'b',c.b.toString(16),'c',c.c.toString(16),'d',c.d.toString(16),'e',c.e.toString(16),'h',c.h.toString(16),'l',c.l.toString(16));
  }
  if (started && c.pc===0x0228) { console.log('--> WRTVDP R'+c.c+' val '+c.b.toString(16)); started=false; }
  return orig();
};
for (let f=0; f<300 && n<200; f++) { m.runFrame(); }
