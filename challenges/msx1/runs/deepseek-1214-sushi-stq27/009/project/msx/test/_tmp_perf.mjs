import fs from 'node:fs';
import { MSX, createMapper, FPS, CPU_CLOCK, CYCLES_PER_FRAME } from '../emu/machine.js';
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
for (let i = 0; i < 60*8; i++) { m.runFrame(); f++; }
// measure with render
let t0 = performance.now();
for (let i = 0; i < 600; i++) { m.runFrame(); }
let t1 = performance.now();
console.log('with render: frames 600 in', (t1-t0).toFixed(1), 'ms =>', (600/((t1-t0)/1000)).toFixed(1), 'fps');
const orig = m.vdp.render.bind(m.vdp);
m.vdp.render = function(){};
t0 = performance.now();
for (let i = 0; i < 600; i++) { m.runFrame(); }
t1 = performance.now();
console.log('no render: frames 600 in', (t1-t0).toFixed(1), 'ms =>', (600/((t1-t0)/1000)).toFixed(1), 'fps');
