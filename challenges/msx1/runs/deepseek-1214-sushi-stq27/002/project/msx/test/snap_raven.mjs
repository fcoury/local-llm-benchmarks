import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
const rom = fs.readFileSync(root + '/rom/raven.rom');
m.installCart(rom, createMapper(rom, 'linear'), 1);
m.bootWithCart();
const framesToCheck = [300, 350, 360, 400, 500, 700, 1000];
let fi = 0;
for (let f=0; f<=1000; f++) {
  if (fi < framesToCheck.length && f === framesToCheck[fi]) {
    const v = m.vdp;
    let s='';
    for (let row=0; row<24; row++) { for(let c=0;c<40;c++){ const ch=v.vram[0x1800+row*40+c] & 0xff; s += ch>0x20 && ch<0x7f ? String.fromCharCode(ch) : '.'; } s+='\n'; }
    console.log('=== frame', f, 'pc', m.cpu.pc.toString(16), 'regs', Array.from(v.regs).map(x=>x.toString(16).padStart(2,'0')).join(' '));
    console.log(s);
    fi++;
  }
  m.runFrame();
}
