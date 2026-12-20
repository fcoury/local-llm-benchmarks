// Silent regression checks for the AY-3-8910 PSG and the PSG/CPU audio timeline.
// Samples are synthesized in memory only; nothing is played or written to audio devices.
// Usage: node msx/test/regression_audio.mjs      (from the msx/ directory)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PSG, envLevel, CPU_CLOCK, PSG_CLOCK } from '../emu/psg.js';
import { MSX, createMapper } from '../emu/machine.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '../..');
const read = (rel) => fs.readFileSync(path.join(REPO, rel));

function assert(cond, msg) { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  ', msg); }

function newMachine(romName) {
  const m = new MSX();
  m.installBios(read('bios/cbios_msx1.rom'));
  const rom = read('rom/' + romName);
  m.installCart(rom, createMapper(rom, 'linear'), 1);
  m.bootWithCart();
  return m;
}

// ---- PSG unit checks -------------------------------------------------------------------
{
  const p = new PSG();
  assert(p.mix() === 0, 'PSG power-on output is exactly silent');

  // tone A: period 224 -> PSG_CLOCK / (2 * 224) = ~499.4 Hz
  p.writeAddr(0); p.writeData(224 & 0xff);
  p.writeAddr(1); p.writeData(224 >> 8);
  p.writeAddr(7); p.writeData(0xfe);   // mixer active low: tone A on (bit0=0), B/C & noise off
  p.writeAddr(8); p.writeData(15);
  p.advance(1000);
  let last = p.mix(), edges = 0;
  const ticksPerSec = Math.round(PSG_CLOCK);
  for (let i = 0; i < ticksPerSec; i++) { p.advance(1); const v = p.mix(); if ((v > 0) !== (last > 0)) edges++; last = v; }
  const expected = PSG_CLOCK / (2 * 224);
  assert(Math.abs(edges / 2 - expected) / expected < 0.01, `tone A pitch: ${edges / 2} Hz measured vs ${expected.toFixed(1)} Hz expected`);

  // volume 0 channel contributes exactly 0 (no DC offset)
  p.writeAddr(8); p.writeData(0);
  let mx = 0;
  for (let i = 0; i < 5000; i++) { p.advance(1); mx = Math.max(mx, Math.abs(p.mix())); }
  assert(mx === 0, 'volume-0 channel contributes no signal and no DC');

  // logarithmic DAC: volume 15 is ~2x volume 11 (2^(4/4))
  p.writeAddr(8); p.writeData(15); p.advance(224); const a15 = Math.abs(p.mix());
  p.writeAddr(8); p.writeData(11); p.advance(224); const a11 = Math.abs(p.mix());
  assert(a11 > 0 && a15 > a11 && Math.abs(a15 / a11 - 2) < 0.05, 'DAC: volume 15 is ~2x volume 11');

  // envelope shapes (MAME AY-3-8910 model)
  assert(envLevel(0x00, 0) === 15 && envLevel(0x00, 15) === 0 && envLevel(0x00, 16) === 0, 'shape 00: one decay ramp then 0');
  assert(envLevel(0x04, 0) === 0 && envLevel(0x04, 15) === 15 && envLevel(0x04, 16) === 0, 'shape 04: one attack ramp then 0');
  assert(envLevel(0x08, 0) === 15 && envLevel(0x08, 15) === 0 && envLevel(0x08, 16) === 15, 'shape 08: repeated decay (saw)');
  assert(envLevel(0x0a, 0) === 15 && envLevel(0x0a, 15) === 0 && envLevel(0x0a, 16) === 0 && envLevel(0x0a, 31) === 15, 'shape 0a: decay triangle');
  assert(envLevel(0x0b, 31) === 15 && envLevel(0x0b, 40) === 15, 'shape 0b: triangle then hold at high');
  assert(envLevel(0x0c, 0) === 0 && envLevel(0x0c, 15) === 15 && envLevel(0x0c, 16) === 0, 'shape 0c: repeated attack');
  assert(envLevel(0x0f, 31) === 0 && envLevel(0x0f, 40) === 0, 'shape 0f: attack triangle then hold at low');

  // envelope tick rate: EP=1 -> a step every 2 PSG clocks; the engine follows the register
  const e = new PSG();
  e.writeAddr(10); e.writeData(0x10);          // channel C uses envelope
  e.writeAddr(7); e.writeData(0xfb);            // tone C on only
  e.writeAddr(11); e.writeData(1); e.writeAddr(12); e.writeData(0);
  e.writeAddr(13); e.writeData(0x0a);           // triangle
  e.writeAddr(4); e.writeData(10); e.writeAddr(5); e.writeData(0); // tone C period 10
  e.advance(2);  // exactly one envelope step
  assert(e.envStep === 14 || e.envStep === 14, 'EP=1: one envelope step per 2 PSG clocks');

  // writing R13 restarts the envelope
  const r2 = new PSG();
  r2.writeAddr(11); r2.writeData(5);
  r2.writeAddr(13); r2.writeData(0x0a);
  r2.advance(30);
  r2.writeAddr(13); r2.writeData(0x0a);
  assert(r2.envStep === 15 && r2.envCnt === 0 && r2.envLevelCur === 15, 'writing R13 retriggers the envelope');

  // mixer active low: with tone and noise disabled (all bits 1) a non-zero channel is on constantly
  const s = new PSG();
  s.writeAddr(8); s.writeData(15);
  s.writeAddr(7); s.writeData(0xff); // all disabled -> constant level (not gated)
  s.advance(10);
  assert(Math.abs(s.mix()) > 0, 'mixer: disabled sources give a constant level (active-low mixer)');
  s.writeAddr(7); s.writeData(0xfe); // tone A enabled, period 0 -> 1 (toggles every PSG clock)
  let sw = 0, l2 = s.mix();
  for (let i = 0; i < 100; i++) { s.advance(1); const v = s.mix(); if (v !== l2) sw++; l2 = v; }
  assert(sw > 10, 'mixer: tone A enabled toggles the output');

  // noise: period 10 shifts every 2*10 clocks
  const n = new PSG();
  n.writeAddr(6); n.writeData(10);
  n.writeAddr(7); n.writeData(0xf7); // noise A only
  n.writeAddr(8); n.writeData(15);
  let e3 = 0, l3 = n.mix();
  const sec = Math.round(PSG_CLOCK);
  for (let i = 0; i < sec; i++) { n.advance(1); const v = n.mix(); if ((v > 0) !== (l3 > 0)) e3++; l3 = v; }
  assert(e3 > 100, `noise channel with period 10 toggles (${e3} edges/s)`);

  // reset clears registers and output but not the absolute clock
  const ticksBefore = p.ticks;
  p.reset();
  assert(p.regs.every((x) => x === 0) && p.mix() === 0 && p.ticks === ticksBefore, 'reset() silences the chip, keeps absolute clock');
}

// ---- machine timeline: sample-accurate synthesis ------------------------------------------
function synth(m, frames, keyScript) {
  // Drive the chip one sample at a time up to machine.now after each frame, like the browser.
  const sr = 48000;
  let k = 0;
  const out = [];
  for (let f = 0; f < frames; f++) {
    if (keyScript) keyScript(m, f);
    m.runFrame();
    while (k * CPU_CLOCK <= m.now * sr) {
      const tCpu = Math.floor(k * CPU_CLOCK / sr);
      m.syncPSGTo(tCpu);
      out.push(m.psg.mix());
      k++;
    }
  }
  return { out, sr };
}
const tap = (row, bit, at, len = 6) => (m, f) => {
  if (f >= at && f < at + len) m.keyboard.setKey(row, bit, true);
  if (f === at + len) m.keyboard.setKey(row, bit, false);
};
function windowStats(out, sr, f0, f1) {
  const a = Math.floor(f0 / 59.92 * sr), b = Math.min(out.length, Math.floor(f1 / 59.92 * sr));
  let pk = 0, sum = 0, n = 0;
  for (let i = a; i < b; i++) { pk = Math.max(pk, Math.abs(out[i])); sum += out[i] * out[i]; n++; }
  return { pk, rms: n ? Math.sqrt(sum / n) : 0, n };
}

function checkGame(name, rom, frames, keyScript, activeWindow) {
  const m = newMachine(rom);
  m.autoSyncPSG = false;
  const a = synth(m, frames, keyScript);
  const w = windowStats(a.out, a.sr, activeWindow[0], activeWindow[1]);
  assert(w.pk > 0.03 && w.rms > 0.01, `${name}: game audio is audible in the active window (peak ${w.pk.toFixed(3)}, rms ${w.rms.toFixed(3)})`);
  let finite = true;
  for (const v of a.out) if (!Number.isFinite(v) || Math.abs(v) > 0.8) { finite = false; break; }
  assert(finite, `${name}: synthesized samples are finite and bounded`);
  // the default frame-end sync path reaches the same register state
  const m2 = newMachine(rom);
  for (let f = 0; f < frames; f++) { if (keyScript) keyScript(m2, f); m2.runFrame(); }
  assert(m2.psg.regs.join(',') === m.psg.regs.join(','), `${name}: frame-end sync and sample-accurate sync agree on PSG registers`);
  // reset: silent immediately after reset, and the audio timeline continues
  // (autoSyncPSG=true at this point: frame-end sync drives the chip/clock, as in tests).
  const nowBefore = m.now, ticksBefore = m.psg.ticks;
  m.autoSyncPSG = true;
  m.psg.ticks = Math.floor(m.now / 16); // sync the chip clock to the board clock (audio path does this per sample)
  m.reset(); m.bootWithCart();
  assert(m.psg.mix() === 0, `${name}: PSG is silent right after reset`);
  m.runFrame();
  assert(m.frameCount === 1 && m.now > nowBefore && m.psg.ticks > ticksBefore, `${name}: reset clears frameCount only, board clock continues`);
}

// Antarctic Adventure: title -> '2' (keyboard play) -> music
checkGame('Antarctic Adventure', 'antartic-adventure.rom', 700, tap(0, 2, 240), [270, 400]);
// The Castle: hold Space for a while (the title needs a long press) to start; music follows
checkGame('The Castle', 'the-castle.rom', 900, (m, f) => {
  if (f >= 420 && f < 620) m.keyboard.setKey(8, 0, true);
  if (f === 620) m.keyboard.setKey(8, 0, false);
}, [600, 800]);
// Magical Tree: title -> Down, Down, Space -> 1P keyboard starts; audio starts with the stage
checkGame('Magical Tree', 'magical-tree.rom', 1300, (m, f) => {
  if (f >= 650 && f < 653) m.keyboard.setKey(8, 6, true); if (f === 653) m.keyboard.setKey(8, 6, false);
  if (f >= 700 && f < 703) m.keyboard.setKey(8, 6, true); if (f === 703) m.keyboard.setKey(8, 6, false);
  if (f >= 740 && f < 745) m.keyboard.setKey(8, 0, true); if (f === 745) m.keyboard.setKey(8, 0, false);
}, [900, 1200]);
// Raven: Space on title -> gameplay with sound; attract mode also has sound
checkGame('Raven', 'raven.rom', 1500, (m, f) => {
  if (f >= 300 && f < 306) m.keyboard.setKey(8, 0, true); if (f === 306) m.keyboard.setKey(8, 0, false);
}, [520, 1200]);

// ---- pause semantics: with no frames generated, no new samples appear ------------------
{
  const m = newMachine('antartic-adventure.rom');
  m.autoSyncPSG = false;
  const sr = 48000; let k = 0;
  const synthTo = (tEnd) => { const samples = []; while (k * CPU_CLOCK <= tEnd * sr) { m.syncPSGTo(Math.floor(k * CPU_CLOCK / sr)); samples.push(m.psg.mix()); k++; } return samples; };
  for (let f = 0; f < 300; f++) { tap(0, 2, 240)(m, f); m.runFrame(); synthTo(m.now); }
  const frozenNow = m.now;
  assert(synthTo(frozenNow).length === 0, 'paused (no frames run): no new samples are produced, so output is silent');
  m.runFrame();
  const after = synthTo(m.now);
  assert(after.length > 700 && after.some((v) => v !== 0), 'after Run the next frame produces audio again');
}

// ---- game switch: a new machine starts with its own timeline and silent PSG ------------
{
  const oldM = newMachine('antartic-adventure.rom');
  oldM.autoSyncPSG = false;
  const { out, sr } = synth(oldM, 450, tap(0, 2, 240));
  assert(windowStats(out, sr, 300, 450).pk > 0.05, 'old game PSG active before switch');
  const fresh = newMachine('raven.rom');
  assert(fresh.now === 0 && fresh.psg.ticks === 0 && fresh.psg.mix() === 0 && fresh.psg.regs.every((x) => x === 0), 'switching games: fresh machine has a zeroed PSG timeline and silence');
}
