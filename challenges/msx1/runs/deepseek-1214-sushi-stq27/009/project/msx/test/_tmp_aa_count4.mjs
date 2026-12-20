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
const out = [];
let prev = m.ram[0xe0e3];
for (let i = 0; i < 60 * 30; i++) { m.runFrame(); f++; const v = m.ram[0xe0e3]; if (v !== prev) { out.push([i, v]); prev = v; } }
console.log(out.map(x=>x.join(':')).join(' '));
const changes = out.slice(1).map((x,i)=> x[0]-out[i][0]);
console.log('intervals (frames):', changes.join(','));
console.log('avg frames per unit', changes.reduce((a,b)=>a+b,0)/changes.length);
