import fs from 'node:fs';
import { MSX, CYCLES_PER_FRAME } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('../bios/cbios_msx1.rom'));
m.bootDefaults();
const c = m.cpu;
console.log('boot: pc=%04x sp=%04x slotreg=%02x', c.pc, c.sp, m.primarySlotReg);
// trace first 400 instructions
let seen = [];
let pcHist = new Map();
for (let i = 0; i < 600; i++) {
  const pc = c.pc;
  if (i < 300) console.log(i, 'PC=%04x A=%02x HL=%04x BC=%04x DE=%04x SP=%04x I=%d t=%d', pc, c.a, (c.h<<8)|c.l, (c.b<<8)|c.c, (c.d<<8)|c.e, c.sp, c.iff1, c.t);
  if (i < 200 && (pc >= 0x100 || i < 30)) {}
  c.step();
  // HALT handling manual
  if (c.halt) { console.log('HALT at pc', c.pc.toString(16)); break; }
}
const d = fs.readFileSync('../bios/cbios_msx1.rom');
console.log('mem[0..16]:', Array.from(d.subarray(0,16)).map(x=>x.toString(16).padStart(2,'0')).join(' '));
