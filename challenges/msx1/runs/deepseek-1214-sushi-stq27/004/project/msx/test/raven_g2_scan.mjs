import fs from 'node:fs';
import { MSX, createMapper, PAL } from '../emu/machine.js';
const m = new MSX(); m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const r = fs.readFileSync('rom/raven.rom'); m.installCart(r, createMapper(r, 'linear'), 1); m.bootWithCart();
for (let f = 0; f < 500; f++) m.runFrame();
const v = m.vdp.vram;
function crop(name, fn) {
  const b = Buffer.alloc(256 * 192 * 3);
  for (let y = 0; y < 192; y++) for (let x = 0; x < 256; x++) {
    const color = fn(x, y); const p = color & 0xffffff;
    b[(y * 256 + x) * 3] = p & 255; b[(y * 256 + x) * 3 + 1] = (p >> 8) & 255; b[(y * 256 + x) * 3 + 2] = (p >> 16) & 255;
  }
  fs.writeFileSync('/tmp/' + name + '.ppm', Buffer.concat([Buffer.from('P6\n256 192\n255\n'), b]));
}
// Render only rows 4..12 using pattern table at 0x000, color table at 0x2000, compare to other plausible tables
crop('rven_orig_44_98', (x, y) => {
  const row = y >> 3, col = x >> 3, ch = v[0x1800 + row * 32 + col];
  const third = ((row >> 3) & 3) * 0x800; const idx = 0x2000 | third | (ch << 3) | (y & 7);
  const pd = v[(0x1fff & idx) & 0x3fff]; const c = v[(0x1fc0 & idx) & 0x3fff];
  const bit = (pd >> (7 - (x & 7))) & 1; const colnum = bit ? (c >> 4) : (c & 15);
  return colnum ? PAL[colnum] : 0;
});
console.log('done');
