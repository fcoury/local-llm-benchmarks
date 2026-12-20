import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const r = fs.readFileSync('rom/raven.rom');
m.installCart(r, createMapper(r, 'linear'), 1); m.bootWithCart();
for (let f = 0; f < 500; f++) m.runFrame();
const v = m.vdp.vram;
function tile(ch) {
  let s = '';
  for (let y = 0; y < 8; y++) { const b = v[ch * 8 + y]; for (let x = 0; x < 8; x++) s += ((b >> (7 - x)) & 1) ? '#' : '.'; s += '\n'; }
  return s;
}
for (const ch of [0x04, 0x05, 0x06, 0x41, 0x42, 0x43, 0x56, 0x55, 0x30, 0x33]) console.log('char', ch.toString(16), '\n' + tile(ch));
console.log('name 0..15', Array.from(v.slice(0x1800, 0x1810)).map(x => x.toString(16)));
console.log('name 10..20', Array.from(v.slice(0x1810, 0x1820)).map(x => x.toString(16)));
