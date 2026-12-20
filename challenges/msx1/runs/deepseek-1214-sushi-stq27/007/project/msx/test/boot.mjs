import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MSX, CYCLES_PER_FRAME, createMapper } from '../emu/machine.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const biosFile = args[0] || path.join(root, 'bios/cbios_msx1.rom');
const frames = +(args[1] || 120);
const romFile = args[2] || null;
const mapperName = args[3] || 'linear';

const m = new MSX();
m.installBios(fs.readFileSync(biosFile));
if (romFile) {
  m.installCart(fs.readFileSync(romFile), createMapper(fs.readFileSync(romFile), mapperName), 1);
  m.bootWithCart();
} else {
  m.bootWithoutCart();
}
console.log('slotReg', m.primarySlotReg.toString(16));
for (let f = 0; f < frames; f++) {
  m.runFrame();
  if (f === frames - 1 || f % 20 === 19) {
    const c = m.cpu;
    const regs = Array.from(m.vdp.regs).map((x) => x.toString(16).padStart(2, '0')).join(' ');
    console.log(`f${f + 1} pc=${c.pc.toString(16)} sp=${c.sp.toString(16)} iff1=${c.iff1} vdp=${regs} irq=${m.irqPending}`);
  }
}
const v = m.vdp.vram, r = m.vdp.regs;
const nameBase = (r[2] & 0x0f) << 10;
let out = '';
for (let row = 0; row < 24; row++) {
  let line = '';
  for (let col = 0; col < 32; col++) {
    const ch = v[(nameBase + row * 32 + col) & 0x3fff];
    line += (ch >= 32 && ch < 127) ? String.fromCharCode(ch) : (ch === 0 ? ' ' : '.');
  }
  out += line.replace(/\s+$/, '') + '\n';
}
console.log('--- screen (name table @', nameBase.toString(16), ') ---\n' + out);
const rgb = Buffer.alloc(256 * 192 * 3);
for (let i = 0; i < 256 * 192; i++) {
  const p = m.vdp.fb[i];
  rgb[i * 3] = p & 255; rgb[i * 3 + 1] = (p >> 8) & 255; rgb[i * 3 + 2] = (p >> 16) & 255;
}
fs.writeFileSync(path.join(root, 'msx/test/out.ppm'), Buffer.concat([Buffer.from('P6\n256 192\n255\n'), rgb]));
