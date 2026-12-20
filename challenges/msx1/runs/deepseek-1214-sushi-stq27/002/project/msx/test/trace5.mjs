import fs from 'node:fs';
import { MSX } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('../bios/cbios_msx1.rom'));
m.bootWithoutCart();
const c = m.cpu;
// Run until pc enters 0x0a23 region from 0x0a10, tracking loop variables
let pc = null;
for (let i = 0; i < 50_000_000; i++) {
  pc = c.pc;
  if (pc === 0x0a60) { console.log('reached 0a60 i=', i); break; }
  c.step();
  if (c.pc === 0x0a10 || c.pc === 0xa10) {}
}
console.log('now pc', c.pc.toString(16), 'HL', c.hl.toString(16), 'DE', c.de.toString(16), 'BC', c.bc.toString(16));
