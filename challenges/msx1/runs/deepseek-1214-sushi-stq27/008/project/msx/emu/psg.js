// AY-3-8910 PSG (MSX1 ports: 0xA0 = register address latch, 0xA1 = data, 0xA2 = read).
//
// Registers (standard AY-3-8910 / MSX usage):
//   0-5   tone period A/B/C, 12-bit: R0/1 = A (fine/coarse), R2/3 = B, R4/5 = C
//         period 0 behaves as 1
//   6     noise period N, 5-bit (0 behaves as 1)
//   7     mixer (ACTIVE LOW): bits 0..2 = tone A..C, bits 3..5 = noise A..C;
//         0 = source enabled, 1 = disabled (e.g. 0xB8 = tones on, noise off)
//   8-10  channel amplitude: bits 0-3 fixed volume, bit 4 (0x10) = use envelope
//   11-12 envelope period EP, 16-bit (fine/coarse); one envelope step every 2*EP PSG clocks
//   13    envelope shape; a write (re)starts the envelope sequence at step 15
//   14-15 I/O ports (MSX BIOS keyboard/LED latch usage); they never affect sound
//
// Clock: PSG input clock = CPU_CLOCK / 2 (1.789 MHz on MSX). The internal tick used here is
// PSG_CLOCK = CPU_CLOCK / 16 = 223.72 kHz (register clocks; the MAME stream rate for a
// master clock of CPU_CLOCK/2). Then:
//   tone frequency   = PSG_CLOCK / (2 * period)     (= master / (16 * period))
//   noise shift rate = PSG_CLOCK / (2 * noise)      (prescaler halves it, as on hardware)
//   envelope step    = PSG_CLOCK / (2 * EP)         (16 steps = 256*EP clocks per full cycle)
// Counters are integers in PSG clocks; `advance(n)` moves all generators forward.
//
// `ticks` is the absolute number of PSG clocks advanced since power-on; it keeps running
// across reset() (reset clears registers/generators, not time), so a timeline owner
// (machine.syncPSGTo, the browser audio engine) can drive the chip to absolute positions.
//
// Envelope shapes (bit 3 C=continue, bit 2 A=attack, bit 1 ALT, bit 0 HOLD), decoded the way
// MAME's AY-3-8910 model does (verified against hardware):
//   0 0 x x  decay once, then 0             0 1 x x  attack once, then 0
//   1 0 0 0  repeated decay \\\\            1 0 0 1  decay then hold at 0
//   1 0 1 0  decay triangle \/\/            1 0 1 1  triangle then hold at high
//   1 1 0 0  repeated attack ////           1 1 0 1  attack then hold at 0
//   1 1 1 0  attack triangle /\/\           1 1 1 1  attack triangle then hold at low
//
// DAC: approximate logarithmic AY curve 2^((v-15)/4), volume 0 = off (no voltage); a channel
// at volume 15 spans ±0.5 in mix() (three channels at volume 15: ±0.75).
//
// Mixing (per channel): tone and noise are gated per channel with ACTIVE LOW enables:
//   level = (toneOut | toneDisable) & (noiseOut | noiseDisable)
// With no source enabled the channel outputs a constant high level (as on hardware);
// this only matters when the channel volume is non-zero.
'use strict';

export const CPU_CLOCK = 3579545;
export const PSG_CLOCK = CPU_CLOCK / 16; // 223720.6 PSG clocks per second

const ENV_C = 8, ENV_A = 4, ENV_ALT = 2, ENV_HOLD = 1;

// Closed-form envelope level after `n` steps for a shape, starting from a fresh write of R13.
// (State machine equivalent of the advance() logic below.)
export function envLevel(shape, n) {
  // state machine: step starts at 15, volume = step ^ attack; step decrements per envelope tick
  let attack = (shape & ENV_A) ? 0x0f : 0x00;
  let hold, alternate;
  if ((shape & ENV_C) === 0) { hold = true; alternate = attack !== 0; }
  else { hold = (shape & ENV_HOLD) !== 0; alternate = (shape & ENV_ALT) !== 0; }
  let step = 15, holding = false, vol = step ^ attack;
  for (let i = 0; i < n; i++) {
    if (holding) break;
    step--;
    if (step < 0) {
      if (hold) {
        if (alternate) attack ^= 0x0f;
        holding = true;
        step = 0;
      } else {
        if (alternate && (step & 0x10)) attack ^= 0x0f;
        step &= 0x0f;
      }
    }
    vol = step ^ attack;
  }
  return vol;
}

// AY-style logarithmic DAC (~2^((v-15)/4)), 0 at volume 0.
const DAC = new Float64Array(16);
for (let v = 0; v < 16; v++) DAC[v] = v === 0 ? 0 : Math.pow(2, (v - 15) / 4);

export class PSG {
  constructor() {
    this.regs = new Uint8Array(16);
    this.addr = 0;
    // absolute PSG clocks since power-on (never reset by reset())
    this.ticks = 0;
    this.reset();
  }

  // Hardware reset: registers and generators return to the power-on state (silent output),
  // time (`ticks`) continues.
  reset() {
    this.regs.fill(0);
    this.addr = 0;
    this.toneCnt = [0, 0, 0];
    this.toneOut = [0, 0, 0];
    this.noiseCnt = 0;
    this.noiseOut = 0;
    this.lfsr = 0x1ffff;
    this.noisePrescale = 0;
    // envelope state machine (MAME model)
    this.envCnt = 0;
    this.envStep = 0;
    this.envAttack = 0;
    this.envAlternate = 0;
    this.envHold = 0;
    this.envHolding = 0;
    this.envLevelCur = 0;
  }

  writeAddr(v) { this.addr = v & 15; }
  readAddr() { return this.addr; }
  writeData(v) {
    v &= 0xff;
    this.regs[this.addr] = v;
    if (this.addr === 13) {
      // (Re)start the envelope sequence with this shape.
      const shape = v & 15;
      let attack = (shape & ENV_A) ? 0x0f : 0x00, hold, alternate;
      if ((shape & ENV_C) === 0) { hold = 1; alternate = attack ? 1 : 0; }
      else { hold = shape & ENV_HOLD; alternate = shape & ENV_ALT; }
      this.envAttack = attack;
      this.envHold = hold;
      this.envAlternate = alternate;
      this.envHolding = 0;
      this.envStep = 15;
      this.envLevelCur = 15 ^ attack;
      this.envCnt = 0;
    }
  }
  readData() { return this.regs[this.addr]; }

  _period(ch) {
    const p = (this.regs[ch * 2] | ((this.regs[ch * 2 + 1] & 0x0f) << 8)) & 0x0fff;
    return p === 0 ? 1 : p;
  }
  _noisePeriod() { const n = this.regs[6] & 0x1f; return n === 0 ? 1 : n; }
  _envStepTicks() { const ep = (this.regs[11] | (this.regs[12] << 8)) & 0xffff; return ep === 0 ? 1 : 2 * ep; }

  _noiseTick() {
    // 17-bit Galois LFSR: input bit = bit0 XOR bit3, shifted right, feedback to bit 16.
    const fb = (this.lfsr ^ (this.lfsr >> 3)) & 1;
    this.lfsr = (this.lfsr >> 1) | (fb << 16);
  }

  /** Advance every generator by `ticks` PSG clocks. */
  advance(ticks) {
    ticks = Math.floor(ticks);
    if (!(ticks > 0)) return;
    this.ticks += ticks;
    for (let ch = 0; ch < 3; ch++) {
      const per = this._period(ch);
      let c = this.toneCnt[ch] + ticks;
      if (c >= per) {
        const n = Math.floor(c / per);
        c -= n * per;
        if (n & 1) this.toneOut[ch] ^= 1;
      }
      this.toneCnt[ch] = c;
    }
    {
      // noise: prescaler toggles every noise period; the LFSR shifts every second toggle
      const np = this._noisePeriod();
      let c = this.noiseCnt + ticks;
      while (c >= np) {
        c -= np;
        this.noisePrescale ^= 1;
        if (!this.noisePrescale) this._noiseTick();
      }
      this.noiseCnt = c;
      this.noiseOut = this.lfsr & 1;
    }
    if (!this.envHolding) {
      const st = this._envStepTicks();
      let c = this.envCnt + ticks;
      while (c >= st && !this.envHolding) {
        c -= st;
        this.envStep--;
        if (this.envStep < 0) {
          if (this.envHold) {
            if (this.envAlternate) this.envAttack ^= 0x0f;
            this.envHolding = 1;
            this.envStep = 0;
          } else {
            if (this.envAlternate && (this.envStep & 0x10)) this.envAttack ^= 0x0f;
            this.envStep &= 0x0f;
          }
        }
        this.envLevelCur = this.envStep ^ this.envAttack;
      }
      this.envCnt = c;
    }
  }

  /** Instantaneous mixed output; one channel at volume 15 spans ±0.5 (three: ±0.75 max). */
  mix() {
    const r = this.regs;
    const m = r[7];
    let sum = 0;
    for (let ch = 0; ch < 3; ch++) {
      const v = r[8 + ch];
      const vol = (v & 0x10) ? this.envLevelCur : (v & 15);
      if (vol === 0) continue; // silent channel: no signal, no DC
      const toneDis = (m >> ch) & 1;      // active low: 1 = disabled
      const noiseDis = (m >> (ch + 3)) & 1;
      const on = (this.toneOut[ch] | toneDis) & (this.noiseOut | noiseDis);
      sum += on ? DAC[vol] : -DAC[vol];
    }
    return sum * 0.125; // ±DAC/4 per channel
  }
  /** Back-compat alias. */
  sample() { return this.mix(); }
}
