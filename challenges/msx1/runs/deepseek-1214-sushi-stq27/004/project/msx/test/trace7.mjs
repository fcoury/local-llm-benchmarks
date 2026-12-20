import fs from 'node:fs';
import { MSX } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('../bios/cbios_msx1.rom'));
m.bootWithoutCart();
const c = m.cpu;
// count instructions by PC regions to find hotspots, sim 300k instructions
const hist = new Map();
for (let i = 0; i < 300000; i++) { const pc=c.pc; hist.set(pc,(hist.get(pc)||0)+1); c.step(); }
const arr=[...hist.entries()].sort((a,b)=>b[1]-a[1]).slice(0,12);
console.log(arr.map(([pc,n])=>`${pc.toString(16)}:${n}`).join(' '));
console.log('final pc', c.pc.toString(16), 'sp', c.sp.toString(16), 'A', c.a.toString(16), 'F', c.f.toString(16));
