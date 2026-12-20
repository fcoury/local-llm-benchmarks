import fs from 'node:fs';
import { MSX, CYCLES_PER_LINE, LINES_PER_FRAME, CYCLES_PER_FRAME } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('../bios/cbios_msx1.rom'));
m.bootWithoutCart();
const c = m.cpu, v = m.vdp;
let line = 0, lc = 0, cycles = 0;
v.tickLine(0);
let intCount = 0;
for (let frame = 0; frame < 5; frame++) {
  line = 0; lc = 0;
  if (v.irq) m.irqPending = 1;
  while (line < LINES_PER_FRAME) {
    while (lc < 228) {
      if (m.irqPending && c.iff1) { c.interrupt(); m.irqPending = 0; intCount++; console.log('INT at frame', frame, 'line', line, 'lc', lc, '->pc', c.pc.toString(16), 't', c.t); lc += c.t; continue; }
      if (c.halt) { lc += 4; continue; }
      const pc = c.pc;
      c.step();
      lc += c.t;
    }
    lc -= 228; line++;
    if (line < LINES_PER_FRAME) { v.tickLine(line); if (v.irq) m.irqPending = 1; }
  }
  console.log('frame', frame, 'done: pc', c.pc.toString(16), 'halt', c.halt, 'iff1', c.iff1, 'vdp1', v.regs[1].toString(16), 'frameIrq', v.frameIrq, 'irqPending', m.irqPending, 'ints', intCount);
}
