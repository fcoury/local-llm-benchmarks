import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const ROOT = '../';
const bios = fs.readFileSync(ROOT + 'bios/cbios_msx1.rom');
function mk(name, mapper='linear') {
  const rom = fs.readFileSync(ROOT + 'rom/' + name);
  const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom, mapper), 1); m.bootWithCart();
  return m;
}
const games = ['antartic-adventure.rom','raven.rom','the-castle.rom','magical-tree.rom','blockbuster.rom','circus-charlie.rom','castle-excellent.rom','kings-valley-2.rom','pac-01.rom','playhouse-strippoker.rom','fantastic-football.rom','solo.rom'];
for (const name of games) {
  let m;
  try { m = mk(name, name==='playhouse-strippoker.rom' ? 'ascii16' : 'linear'); } catch(e) { console.log(name, 'ERR', e.message); continue; }
  let cycles = 0; const origStep = m.cpu.step.bind(m.cpu);
  m.cpu.step = function(){ const r = origStep(); cycles += r; return r; };
  // run 120 frames of boot and check basic stats
  let ok = true;
  try { for (let i=0;i<120;i++) m.runFrame(); } catch(e) { ok = false; console.log(name, 'ERR during run', e.message); }
  console.log(name, 'cycles/frame', (cycles/120).toFixed(0), 'frame now', m.now, 'fps', (m.now/120));
}
