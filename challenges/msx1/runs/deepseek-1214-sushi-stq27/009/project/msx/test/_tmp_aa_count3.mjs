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
for (let i = 0; i < 60 * 10; i++) { m.runFrame(); f++; }
const vram0 = Uint8Array.from(m.vdp.vram);
const ram0 = Uint8Array.from(m.ram.subarray(0xc000));
const snapsV = [], snapsR = [];
for (let i = 0; i < 60 * 30; i++) { m.runFrame(); f++; if (i % 60 === 59) { snapsV.push(Uint8Array.from(m.vdp.vram)); snapsR.push(Uint8Array.from(m.ram.subarray(0xc000))); } }
function report(name, base, snaps, off, mask=0xff) {
  let cnt = 0;
  for (let a = 0; a < snaps[0].length; a++) {
    if (snaps.every(s => (s[a]&mask) === (snaps[0][a]) && (snaps[0][a] === snaps[snaps.length-1][a]))) continue; // unchanged
    const vals = snaps.map(s => s[a]);
    // strictly non-increasing
    if (vals.every((v,i)=> i===0 || v <= vals[i-1]) && vals[0] > vals[vals.length-1] && vals[0] < 200) {
      console.log(name, (base+a).toString(16), vals.join(','));
      if (++cnt > 12) break;
    }
  }
}
report('vram', 0, snapsV, 0);
report('ram', 0xc000, snapsR, 0);
