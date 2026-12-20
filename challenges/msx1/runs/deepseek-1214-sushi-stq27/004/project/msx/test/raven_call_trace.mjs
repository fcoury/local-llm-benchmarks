import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const m = new MSX(); m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const r = fs.readFileSync('rom/raven.rom'); m.installCart(r, createMapper(r, 'linear'), 1); m.bootWithCart();
for (let f = 0; f < 246; f++) m.runFrame();
const orig = m.cpu.step.bind(m.cpu);
let pcCount = {};
let frame = 246;
m.cpu.step = function () { const pc = this.pc; pcCount[pc] = (pcCount[pc] || 0) + 1; orig(); };
let nextWriteWatch = [];
const w = m.vdp.writeData.bind(m.vdp);
let hit = false;
m.vdp.writeData = function (v) {
  if (!hit) { hit = true; console.log('first VD write after cycle, pc sample', m.cpu.pc.toString(16), 'waddr', this.waddr.toString(16)); }
  w(v);
};
// step linewise impossible; use frame only
let lastpc=0;
for (let f = 246; f < 247; f++) {
  const origStep = m.cpu.step.bind(m.cpu);
  m.cpu.step = function () { lastpc = this.pc; return origStep(); };
  m.runFrame();
}
console.log('last pc', lastpc.toString(16), 'cycle count', Object.values(pcCount).reduce((a,b)=>a+b,0), 'top PCs', Object.entries(pcCount).sort((a,b)=>b[1]-a[1]).slice(0,15).map(([k,v])=>k+':'+v).join(' '));
