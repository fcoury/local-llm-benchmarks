import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const ROOT = '../';
const bios = fs.readFileSync(ROOT + 'bios/cbios_msx1.rom');
const rom = fs.readFileSync(ROOT + 'rom/antartic-adventure.rom');
const m = new MSX();
m.installBios(bios);
m.installCart(rom, createMapper(rom, 'linear'), 1);
m.bootWithCart();
let f = 0;
for (let i = 0; i < 60 * 5; i++) { m.runFrame(); f++; }
m.keyboard.setKey(0, 2, true); for (let i=0;i<3;i++){m.runFrame();f++;} m.keyboard.setKey(0, 2, false);
// run ~20 s of game and snapshot RAM every few frames: look for bytes near 88 decrementing
const snaps = [];
for (let i = 0; i < 60 * 60; i++) { m.runFrame(); f++; if ((f - 303) % 60 === 0) snaps.push(Float64Array.from(m.ram.subarray(0xc000))); }
// Find addresses in RAM (c000-ffff) whose first value == 88 and monotonically decreases to ~?
for (let a = 0; a < 0x4000; a++) {
  const vals = snaps.map(s => s[a]);
  if (vals[0] === 88 && vals[vals.length-1] < 60 && vals.every((v,i)=> i===0 || v <= vals[i-1] || Math.abs(v - vals[i-1]) < 10)) {
    console.log('addr', (0xc000+a).toString(16), 'vals', vals.slice(0, 50).join(','));
  }
}
