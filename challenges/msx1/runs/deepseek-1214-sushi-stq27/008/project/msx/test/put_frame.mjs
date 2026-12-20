import { MSX, createMapper } from '../emu/machine.js';
import fs from 'node:fs';
const data = JSON.parse(fs.readFileSync('/tmp/aa-vram.json'));
const v = Uint8Array.from(data);
const out = [];
for (let y = 0; y < 192; y++) {
  let line = '';
  for (let x = 0; x < 256; x++) {
    let c = '.';
    // For sprites: expect 16x16 in top area? detect 16x16 patterns near sprite table 0x1b00
    // Just print sprite patterns 0..255 compressed later.
    line += c;
  }
  out.push(line);
}
// Print pattern table around 0x0000 first 16 patterns and 0x1000.. sprites
for (let pat = 0; pat < 48; pat++) {
  const base = pat * 8;
  const rows = [];
  for (let y = 0; y < 8; y++) rows.push(v[base + y].toString(16).padStart(2, '0'));
  console.log(pat, rows.join(' '));
}
console.log('SAT 1b00:', Array.from(v.slice(0x1b00, 0x1b40)).join(','));
