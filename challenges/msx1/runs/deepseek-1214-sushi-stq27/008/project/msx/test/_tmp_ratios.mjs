import fs from 'node:fs';
import { MSX, createMapper, CYCLES_PER_FRAME, FPS } from '../emu/machine.js';
import { Z80 } from '../emu/z80.js';
const ROOT = '../';
const bios = fs.readFileSync(ROOT + 'bios/cbios_msx1.rom');
function mk(name, mapper='linear') {
  const rom = fs.readFileSync(ROOT + 'rom/' + name);
  const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom, mapper), 1); m.bootWithCart();
  m.vdp.render = function(){};
  return m;
}
const stats = { steps: 0, haltSteps: 0, irqSteps: 0, haltedFrames: 0 };
let curFrameHaltSteps = 0;
const games = [
  ['antartic-adventure.rom', 'linear', (m) => { for (let i=0;i<300;i++) m.runFrame(); m.keyboard.setKey(0,2,true); for (let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false); for (let i=0;i<600;i++) m.runFrame(); }],
  ['raven.rom', 'linear', (m) => { for (let i=0;i<300;i++) m.runFrame(); m.keyboard.setKey(8,0,true); for (let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(8,0,false); for (let i=0;i<300;i++) m.runFrame(); }],
  ['the-castle.rom', 'linear', (m) => { for (let i=0;i<300;i++) m.runFrame(); m.keyboard.setKey(8,0,true); for (let i=0;i<60;i++) m.runFrame(); m.keyboard.setKey(8,0,false); for (let i=0;i<300;i++) m.runFrame(); }],
  ['magical-tree.rom', 'linear', (m) => { for (let i=0;i<650;i++) m.runFrame(); for (let t=0;t<2;t++){ m.keyboard.setKey(8,6,true); for(let i=0;i<6;i++) m.runFrame(); m.keyboard.setKey(8,6,false); for(let i=0;i<25;i++) m.runFrame(); } m.keyboard.setKey(8,0,true); for(let i=0;i<6;i++) m.runFrame(); m.keyboard.setKey(8,0,false); for(let i=0;i<180;i++) m.runFrame(); }],
];
for (const [name, mapper, setup] of games) {
  const m = mk(name, mapper);
  setup(m);
  // instrument
  let steps = 0, haltT = 0, irqT = 0, haltSteps = 0;
  const cpu = m.cpu;
  const origStep = cpu.step.bind(cpu);
  const origHaltInt = cpu.interrupt.bind(cpu);
  cpu.step = function() { steps++; const r = origStep(); return r; };
  cpu.interrupt = function() { const r = origHaltInt(); irqT += r; return r; };
  // measure 300 frames by observing t deltas is hard; instead wrap runFrame by patching now
  const t0 = m.now; const f0 = m.frameCount;
  let haltFramesSamples = [];
  const startNow = m.now;
  m.runFrame(); // one frame before measurement
  // Do measurement manually: override _vdpIrq? simpler: track cpu.t totals via cpu.step increments
  let totalT = 0, haltCycles = 0;
  const origRunFrame = m.runFrame.bind(m);
  // We instrument at the 'halt' branch by wrapping runFrame is not possible; so measure overall: sum cpu.t of steps and irq plus 4 per halt ...
  // Instead just count halt occurrences:
  let nSteps = 0, nHaltBranches = 0, nIrq = 0;
  cpu.step = function() { nSteps++; return origStep(); };
  cpu.interrupt = function() { nIrq++; return origHaltInt(); };
  // patch machine loop: we can't see halt branch directly; use a getter/setter on cpu.halt?
  let setters = 0;
  Object.defineProperty(cpu, 'halt', { get() { return this._halt || 0; }, set(v) { if (v) setters++; this._halt = v; } });
  for (let i = 0; i < 300; i++) origRunFrame();
  console.log(name, 'frames 300; steps', nSteps, 'per frame', (nSteps/300) | 0, 'irqs', nIrq, 'halt sets', setters);
}
