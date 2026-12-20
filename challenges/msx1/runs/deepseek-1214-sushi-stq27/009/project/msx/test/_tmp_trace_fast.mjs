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
// count instructions per frame and pc histogram for 10 frames
const hist = new Map();
const orig = m.cpu.step.bind(m.cpu);
let n=0;
m.cpu.step = function() { hist.set(m.cpu.pc, (hist.get(m.cpu.pc)||0)+1); n++; return orig(); };
for (let i = 0; i < 10; i++) m.runFrame();
console.log('instructions per frame', n/10);
const top = [...hist.entries()].sort((a,b)=>b[1]-a[1]).slice(0, 15).map(([pc,c])=>pc.toString(16)+':'+c);
console.log('top pcs', top.join(' '));
