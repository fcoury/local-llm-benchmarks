import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
// Let's instrument _vdpIrq, tickLine and irqPending by polling: run a frame manually? Simplest: wrap v.tickLine, m._vdpIrq and modify runFrame source? Can't wrap irqPending assignment.
// Use a polling step: runFrame is sync; instead inspect state each time interrupt fires: how many times per frame, when _vdpIrq true.
// Trace v.tickLine calls with status of m.irqPending: need access at call time.
const v = m.vdp;
let ticks=0, repaint=0;
const origTick = v.tickLine.bind(v);
v.tickLine = function(line){ ticks++; origTick(line); };
const origIrq = m.cpu.interrupt.bind(m.cpu);
m.cpu.interrupt = function(){ repaint++; console.log('interrupt called, ticks so far', ticks, 'frame', m.frameCount); return origIrq(); };
// Count how many tickLine calls per frame:
const before = ticks; m.runFrame(); console.log('ticks per frame', ticks - before, 'repaint', repaint);
