import fs from 'node:fs';
import { MSX, createMapper, FPS, CPU_CLOCK, CYCLES_PER_FRAME } from '../emu/machine.js';
const ROOT = '../';
const bios = fs.readFileSync(ROOT + 'bios/cbios_msx1.rom');
const rom = fs.readFileSync(ROOT + 'rom/antartic-adventure.rom');
const m = new MSX();
m.installBios(bios);
m.installCart(rom, createMapper(rom, 'linear'), 1);
m.bootWithCart();
const origRender = m.vdp.render.bind(m.vdp);
// quick text-dump renderer: build text mode screen from VRAM regs
function textScreen() {
  const r = m.vdp.regs, v = m.vdp.vram;
  const nameBase = (r[2] & 0x0f) << 10, patBase = (r[4] & 0x07) << 11, colBase = (r[3] & 0x80) ? 0x2000 : 0;
  const lines = [];
  for (let row = 0; row < 24; row++) {
    let s = '';
    for (let col = 0; col < 40; col++) {
      const ch = v[(nameBase + row * 40 + col) & 0x3fff];
      // crude ASCII: use char code offset for printable
      s += (ch >= 0x20 && ch < 0x7f) ? String.fromCharCode(ch) : (ch === 0 ? ' ' : '.');
    }
    lines.push(s);
  }
  return lines.join('\n');
}
let f = 0;
for (let i = 0; i < 60 * 5; i++) { m.runFrame(); f++; }
m.keyboard.setKey(0, 2, true); for (let i=0;i<3;i++){m.runFrame();f++;} m.keyboard.setKey(0, 2, false);
for (let s = 0; s < 12; s++) {
  for (let i = 0; i < 60; i++) { m.runFrame(); f++; }
  console.log('=== second', s, 'f', f, 'vdp regs', Array.from(m.vdp.regs).map(x=>x.toString(16)).join(' '));
  console.log(textScreen());
}
