import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const rom = fs.readFileSync('rom/raven.rom');
m.installCart(rom, createMapper(rom, 'linear'), 1); m.bootWithCart();
for (let f = 0; f < 500; f++) m.runFrame();
const v = m.vdp.vram;
const nonz = [...new Set(v.slice(0x1800, 0x1f80))].filter(x => x);
console.log('non-zero name codes:', nonz.map(x => x.toString(16)).join(' '));
for (const ch of nonz) {
  const rows = Array.from(v.slice(ch * 8, ch * 8 + 8));
  const colored = Array.from(v.slice(0x2000 + ch * 8, 0x2000 + ch * 8 + 8));
  console.log('ch', ch.toString(16), 'pat', rows.map(x => x.toString(16).padStart(2, '0')).join(' '), 'color', colored.map(x => x.toString(16).padStart(2, '0')).join(' '));
}
