import fs from 'node:fs';
import { MSX, createMapper, COLORS } from '../emu/machine.js';

const root = new URL('../../', import.meta.url);
const bios = fs.readFileSync(new URL('bios/cbios_msx1.rom', root));
const rom = fs.readFileSync(new URL('rom/antartic-adventure.rom', root));
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom, 'linear'), 1); m.bootWithCart();

function spriteTable() {
  const v = m.vdp.vram, sat = (m.vdp.regs[5] & 0x7f) << 7;
  const out = [];
  for (let i = 0; i < 32; i++) {
    const a = sat + i * 4;
    const sy = v[a], sx = v[a + 1], pat = v[a + 2], col = v[a + 3];
    if (sy === 0xd0) { out.push(null); break; }
    out.push({ i, sy, sx, pat, col, early: col & 0x80, c: col & 0xf });
  }
  return out;
}
function summarize(f) {
  const s = spriteTable();
  const kept = s.filter(Boolean).filter((x) => x.c || x.pat);
  return `f=${f} pc=${m.cpu.pc.toString(16)} regs=${Array.from(m.vdp.regs).map(x=>x.toString(16).padStart(2,'0')).join(' ')} sprites=${kept.slice(0,12).map((x)=>`${x.i}:(${x.sy},${x.sx},p${x.pat},c${x.col.toString(16)})`).join(' ')}`;
}
// Boot ~330 frames to title, press '2' row0 bit2, keep centered.
let f = 0;
for (let i = 0; i < 332; i++) { m.runFrame(); f++; }
m.keyboard.setKey(0, 2, true);
for (let i = 0; i < 5; i++) { m.runFrame(); f++; if (f === 337) m.keyboard.setKey(0, 2, false); }
const frames = [];
for (; f < 900; f++) {
  m.runFrame();
  if ((f >= 380 && f <= 520 && f % 5 === 0) || (f >= 600 && f <= 900 && f % 10 === 0)) {
    const summary = summarize(f);
    if (f >= 380 && f <= 520) console.log(summary);
    if (f >= 600 && f <= 900 && /(p2[8-9]|p3[0-2])/i.test(summary)) console.log(summary);
  }
}
