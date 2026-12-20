import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const r = fs.readFileSync('rom/raven.rom');
m.installCart(r, createMapper(r, 'linear'), 1); m.bootWithCart();
let f = 0;
for (; f < 259; f++) m.runFrame();
const found = [];
const orig = m.vdp.writeData.bind(m.vdp);
m.vdp.writeData = function (x) { found.push({ f, a: this.waddr, x }); orig(x); };
for (; f < 263; f++) m.runFrame();
console.log('writes', found.length);
console.log(found.slice(0, 30).map((o) => `${o.f} ${o.a.toString(16)}=${o.x.toString(16)}`).join('\n'));
const targets = new Map([[0x1806, 'A'], [0x1826, 'B'], [0x2000, 'C'], [0x1800, 'D'], [0x0600, 'E']]);
for (const target of targets.keys()) {
  const arr = found.filter((o) => o.a >= target - 1 && o.a <= target + 2);
  console.log('around', target.toString(16), arr.map((o) => `${o.f} ${o.a.toString(16)}=${o.x.toString(16)}`).join(' '));
}
// trace writes between 0x500..0x600 and 0x1800..0x1830 final16
const seen = new Set(found.map((o) => o.a));
console.log('unique', seen.size, [...seen].slice(0, 15).map((x) => x.toString(16)));
