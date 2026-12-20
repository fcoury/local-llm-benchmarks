import fs from 'node:fs';
import { MSX } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('../bios/cbios_msx1.rom'));
m.bootWithoutCart();
const c = m.cpu, v = m.vdp;
let line = 0, lc = 0;
v.tickLine(0);
let log = 0;
for (let lineN = 0; lineN < 262*3; lineN++) {
  const l0 = lineN;
  while (lc < 228) {
    if (m.irqPending && c.iff1) { c.interrupt(); m.irqPending = 0; lc += c.t; if (log++ < 30) console.log('INT line', lineN, 'pc->', c.pc.toString(16), 't', c.t); continue; }
    if (c.halt) { lc += 4; continue; }
    const pc = c.pc;
    c.step();
    lc += c.t;
    if (lineN > 190 && lineN < 193 && log < 60) { console.log('line', lineN, 'pc', pc.toString(16), 't', c.t, 'iff1', c.iff1, 'halt', c.halt, 'ei', c.ei); }
  }
  lc = 0; line = lineN;
  if (lineN < 262) { v.tickLine(lineN + 1); if (m._vdpIrq()) m.irqPending = 1; }
  if (lineN === 191) console.log('line191 frameIrq', v.frameIrq, 'ie', v.regs[1].toString(16), 'status', v.status.toString(16));
  if (lineN === 192) console.log('after tick 192 frameIrq', v.frameIrq, 'status', v.status.toString(16), 'irqPending', m.irqPending);
  if (lineN === 200) { console.log('line200 pc', c.pc.toString(16), 'irqPending', m.irqPending, 'iff1', c.iff1, 'halt', c.halt); }
}
