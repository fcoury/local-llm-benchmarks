import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const [romFile, mapper='linear', frames='200'] = process.argv.slice(2);
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
const rom = fs.readFileSync(root + '/rom/' + romFile);
m.installCart(rom, createMapper(rom, mapper), 1);
m.bootWithCart();
const c = m.cpu;
let guard=0;
const orig = c.step.bind(c);
c.step = ()=>{
  if (c.pc === 0x0228) {
    // stack: return address at SP, caller's caller at SP+2 ...
    const st = [];
    for (let i=0;i<8;i++) st.push((m.readMem(c.sp+2*i)|(m.readMem(c.sp+2*i+1)<<8)).toString(16));
    console.log('WRTVDP reg='+c.c+' val='+c.b.toString(16).padStart(2,'0')+' stack ret='+st.join(','));
  }
  return orig();
};
for (let f=0; f<+frames; f++) m.runFrame();
