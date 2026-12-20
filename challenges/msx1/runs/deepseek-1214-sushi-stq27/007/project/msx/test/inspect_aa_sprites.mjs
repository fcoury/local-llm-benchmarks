// Dump VRAM sprite patterns and SAT entries at selected Antarctic Adventure frames.
import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const rom = fs.readFileSync('rom/antartic-adventure.rom');
m.installCart(rom, createMapper(rom, 'linear'), 1);
m.reset(); m.bootWithCart();
let f = 0;
const SHOW = [330, 400, 500, 560, 600, 640, 700, 760, 860, 1000, 1200, 1500];
const shown = new Set();
function sp() {
  const v = m.vdp.vram, sat = (m.vdp.regs[5] & 0x7f) << 7;
  const rows = [];
  for (let i = 0; i < 32; i++) {
    const a = sat + i * 4, sy = v[a];
    rows.push([sy, v[a+1], v[a+2], v[a+3]].map(x => x.toString(16).padStart(2,'0')).join(','));
    if (sy === 0xd0) break;
  }
  return rows.join(' | ');
}
function savePPm(name) {
  const rgb = Buffer.alloc(256 * 192 * 3);
  for (let i = 0; i < 256 * 192; i++) { const p = m.vdp.fb[i]; rgb[i*3] = p & 255; rgb[i*3+1] = (p >> 8) & 255; rgb[i*3+2] = (p >> 16) & 255; }
  fs.writeFileSync('/tmp/' + name + '.ppm', Buffer.concat([Buffer.from('P6\n256 192\n255\n'), rgb]));
}
// Boot to title ~330; choose keyboard the same way as user (press 2 around 300).
for (; f < 320; f++) m.runFrame();
m.keyboard.setKey(0, 2, true);
for (let i = 0; i < 8; i++) { m.runFrame(); f++; if (f === 325) m.keyboard.setKey(0, 2, false); }
for (; f < 1600; f++) {
  m.runFrame();
  if (SHOW.includes(f)) {
    console.log('F', f, 'pc', m.cpu.pc.toString(16), 'mode', Array.from(m.vdp.regs).map(x=>x.toString(16)).join(' '), '\n ', sp());
    savePPm('aa_inspect_' + f);
  }
}
