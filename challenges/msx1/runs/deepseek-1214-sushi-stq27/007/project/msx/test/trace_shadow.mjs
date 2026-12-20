import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const [romFile, mapper='linear', frames='300'] = process.argv.slice(2);
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
const rom = fs.readFileSync(root + '/rom/' + romFile);
m.installCart(rom, createMapper(rom, mapper), 1);
m.bootWithCart();
const c = m.cpu;
let done = false;
const orig = c.step.bind(c);
c.step = ()=>{
  if (!done && c.pc===0x0228 && c.c===3 && c.b===0xff) {
    done = true;
    console.log('at WRTVDP R3=ff: F3C7..F3CF =', [0xf3c7,0xf3c9,0xf3cb,0xf3cd,0xf3cf,0xf3d1,0xf3d3,0xf3d5,0xf3d7,0xf3d9,0xf3db].map(a=>a.toString(16)+':'+(m.readMem(a)|(m.readMem(a+1)<<8)).toString(16)).join(' '));
    // stack
    const st=[]; for(let i=0;i<15;i++) st.push((m.readMem(c.sp+2*i)|(m.readMem(c.sp+2*i+1)<<8)).toString(16));
    console.log('stack', st.join(','));
  }
  return orig();
};
for (let f=0; f<+frames; f++) m.runFrame();
