import fs from 'node:fs';
import { MSX, createMapper, FPS, CPU_CLOCK, CYCLES_PER_FRAME } from '../emu/machine.js';
import { VDP } from '../emu/vdp.js';
const ROOT = '../';
const bios = fs.readFileSync(ROOT + 'bios/cbios_msx1.rom');
const rom = fs.readFileSync(ROOT + 'rom/antartic-adventure.rom');
const m = new MSX();
m.installBios(bios);
m.installCart(rom, createMapper(rom, 'linear'), 1);
m.bootWithCart();
// monkeypatch render to skip
m.vdp.render = function(){};
const t0 = performance.now();
let f = 0;
// title screen: 4.5s
while (f < 60 * 5) { m.runFrame(); f++; }
// press 2
m.keyboard.setKey(0, 2, true); for (let i=0;i<3;i++){m.runFrame();f++;} m.keyboard.setKey(0, 2, false);
let t1 = performance.now();
let sweep = [];
for (;;) {
  m.runFrame(); f++;
  if (f % 6 === 0) sweep.push([f, performance.now()-t1, m.pc, m.ram.slice(0xc000, 0xc010).join(',')]);
  if (f > 60*5 + 60*40) break;
}
const t2 = performance.now();
console.log('frames', f, 'ms', (t2-t0).toFixed(1), 'fps equiv', (f/((t2-t0)/1000)).toFixed(1));
console.log('pc', m.pc.toString(16), 'ram c000', Array.from(m.ram.slice(0xc000,0xc020)).map(x=>x.toString(16).padStart(2,'0')).join(' '));
