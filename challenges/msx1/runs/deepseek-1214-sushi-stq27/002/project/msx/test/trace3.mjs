import fs from 'node:fs';
import { MSX } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('../bios/cbios_msx1.rom'));
m.bootDefaults();
const c = m.cpu;
// start at 0x1803 and trace until PC goes to FD9A and beyond
for (let i = 0; i < 300; i++) {
  const pc = c.pc;
  const op = m.readMem(pc);
  if (i > 0 && pc === 0x1806) { console.log('LOOP at 1806 i=', i, 'sp', c.sp.toString(16), 'a', c.a.toString(16), 'f', c.f.toString(16)); break; }
  console.log(i, `PC=${pc.toString(16)} op=${op.toString(16)} A=${c.a.toString(16)} SP=${c.sp.toString(16)} F=${c.f.toString(16)}`);
  c.step();
}
