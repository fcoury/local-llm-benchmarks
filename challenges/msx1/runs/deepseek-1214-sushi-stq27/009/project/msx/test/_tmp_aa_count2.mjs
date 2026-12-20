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
const snaps = [];
for (let i = 0; i < 60 * 30; i++) { m.runFrame(); f++; if (i % 60 === 0) snaps.push(Uint8Array.from(m.ram.subarray(0xc000))); }
for (let a = 0; a < 0x4000; a++) {
  const vals = snaps.map(s => s[a]);
  // value starts high and decreases overall
  if (vals[0] > vals[vals.length-1] + 20 && vals.every((v,i)=> i===0 || v <= vals[i-1])) {
    console.log('addr', (0xc000+a).toString(16), 'first', vals[0], 'vals', vals.slice(0, 40).join(','));
  }
}
// also VDP VRAM name table? print vram locations of change
