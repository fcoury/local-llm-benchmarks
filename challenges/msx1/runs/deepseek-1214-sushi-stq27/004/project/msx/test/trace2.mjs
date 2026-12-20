import fs from 'node:fs';
import { MSX } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('../bios/cbios_msx1.rom'));
m.bootDefaults();
const c = m.cpu;
console.log('primarySlotReg', m.primarySlotReg.toString(16));
let last = -1;
let transitions = 0;
for (let i = 0; i < 3_000_000; i++) {
  const pc = c.pc;
  // log when PC first goes to specific ranges or new major region
  c.step();
  if (c.halt) { console.log('HALT at', c.pc.toString(16), 'i=', i); c.halt = 0; c.pc = (c.pc - 1) & 0xffff; /* emulate interrupt wake? no */ }
  if (i === 200000 || i === 500000 || i === 1000000 || i === 2000000 || i === 2999999) {
    console.log('i', i, 'pc', c.pc.toString(16), 'sp', c.sp.toString(16), 'A', c.a.toString(16), 'slotreg', m.primarySlotReg.toString(16),
      'vdp', Array.from(m.vdp.regs).map(x => x.toString(16)).join(' '));
  }
  if (m.vdp.regs[1] !== 0) break;
}
console.log('final pc', c.pc.toString(16), 'vdp regs', Array.from(m.vdp.regs).join(','));
console.log('ram[0xF000..]', Array.from(m.ram.subarray(0xf000,0xf020)).map(x=>x.toString(16)).join(' '));
