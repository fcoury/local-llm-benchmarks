// AY-3-8910 PSG as wired in an MSX1: CLOCK = master/2 = the CPU clock, and the
// chip divides it by 16, so one chip step happens every 16 CPU T-states.
//
// Register values are captured on every access: the chip state is advanced
// (and output samples are produced) up to the machine's current T-state before
// a write takes effect, which keeps envelope/tone transitions accurate without
// needing a per-cycle loop.

const VOLT16 = [
  0.0000, 0.0138, 0.0228, 0.0377, 0.0632, 0.0876, 0.1405, 0.2044,
  0.2735, 0.3448, 0.4408, 0.5188, 0.5970, 0.7045, 0.8370, 1.0000,
];

export const STEP_TSTATES = 16;

// Envelope shape -> 64 amplitude steps (bit3 continue, bit2 attack,
// bit1 alternate, bit0 hold).
const ENVELOPES = (() => {
  const list = [];
  for (let s = 0; s < 16; s++) {
    const cont = (s & 8) !== 0, attack = (s & 4) !== 0, alt = (s & 2) !== 0;
    const half = [];
    for (let i = 0; i < 32; i++) half.push(attack ? i : 31 - i);
    const arr = half.slice();
    if (!cont) {
      const last = attack ? 31 : 0;
      for (let i = 0; i < 32; i++) arr.push(last);
    } else if (!alt) {
      for (let i = 0; i < 32; i++) arr.push(half[i]);
    } else {
      for (let i = 0; i < 32; i++) arr.push(attack ? 31 - i : i);
    }
    list.push(arr);
  }
  return list;
})();

export class AudioFifo {
  constructor(size = 1 << 15) {
    if ((size & (size - 1)) !== 0) throw new Error('size must be a power of two');
    this.buf = new Float32Array(size);
    this.mask = size - 1;
    this.w = 0;
    this.r = 0;
    this.n = 0;
  }

  clear() { this.w = this.r = this.n = 0; this.frac = 0; }
  get available() { return this.n; }

  push(v) {
    this.buf[this.w] = v;
    this.w = (this.w + 1) & this.mask;
    if (this.n < this.mask + 1) this.n++;
    else { this.r = (this.r + 1) & this.mask; this.frac = 0; }   // drop the oldest
  }
}

export class Psg {
  constructor(machine, fifo) {
    this.m = machine;
    this.fifo = fifo || new AudioFifo();
    this.sink = (v) => this.fifo.push(v);
    this.r = new Uint8Array(16);
    this.reset();
  }

  reset() {
    this.r.fill(0);
    this.toneCnt = [0, 0, 0];
    this.toneOut = [1, 1, 1];
    this.noiseCnt = 0;
    this.noiseOut = 1;
    this.noiseSeed = 0x2aaaaaa;         // 21-bit LFSR
    this.envCnt = 0;
    this.envHolding = false;
    this.portA = 0xff;
    this.portB = 0xff;
    this.sel = 0;
    this.chgsnd = 0;
    this.lastT = this.m.t;
  }

  // ---- register access (all three flush first) --------------------------
  /** The register select is internal to the chip; it must not disturb R0. */
  selectRegister(v) { this.flush(); this.sel = v & 0x0f; }

  writeData(v) {
    this.flush();
    const n = this.sel;
    v &= 0xff;
    const old = this.r[n];
    this.r[n] = v;
    if (n === 13 && v !== old) { this.envCnt = 0; this.envHolding = false; }
    if (n === 14) this.portA = v;
    if (n === 15) { this.portB = v; this.chgsnd = (v >> 7) & 1; }
  }

  /**
   * Register read-back.  The AY-3-8910 has no drivers on its data bus, yet on
   * an MSX every read still answers with something useful: for the two I/O
   * registers the outside world is on the pins, and for the rest the chip keeps
   * what was written to it.  Direction comes from the top two bits of the mixer
   * and *clear* means input - the MSX convention, where software parks register
   * 7 at $B8 and still expects IN ($a2) to hand it the joystick.  Read the other
   * way round and every port A read returns the byte the CPU wrote there, which
   * silently deadens the stick in every game.
   */
  readData() {
    this.flush();
    const n = this.sel;
    if (n === 14) return this.portAInput() ? this.m.joyPort() : this.r[14];
    if (n === 15) return this.portBInput() ? 0xff : this.r[15];
    return this.r[n];
  }

  portAInput() { return (this.r[7] & 0x40) === 0; }
  portBInput() { return (this.r[7] & 0x80) === 0; }


  flush() {
    const t = this.m.t;
    let steps = Math.floor((t - this.lastT) / STEP_TSTATES);
    if (steps <= 0) return;
    if (steps > 4096) steps = 4096;             // guard against huge seeks
    this.lastT += steps * STEP_TSTATES;
    for (let i = 0; i < steps; i++) this.sink(this.tick());
  }

  volumeOf(regVal) {
    if (regVal & 0x10) return VOLT16[(this.envValue() >> 1) & 15];
    return VOLT16[regVal & 15];
  }

  envValue() {
    const shape = this.r[13] & 15;
    return ENVELOPES[shape][Math.min(this.envCnt, 63)];
  }

  /** One chip step: update generators, return the summed amplitude. */
  tick() {
    const r = this.r;
    for (let ch = 0; ch < 3; ch++) {
      const tone = r[ch * 2] | (r[ch * 2 + 1] << 8);
      const lim = tone <= 1 ? 2 : tone;
      if (++this.toneCnt[ch] >= lim) { this.toneCnt[ch] = 0; this.toneOut[ch] ^= 1; }
    }
    const np = r[6] || 1;
    if (++this.noiseCnt >= np) {
      this.noiseCnt = 0;
      const bit = (this.noiseSeed ^ (this.noiseSeed >> 3)) & 1;
      this.noiseSeed = ((this.noiseSeed >> 1) | (bit << 20)) >>> 0;
      this.noiseOut = this.noiseSeed & 1;
    }
    const shape = r[13] & 15;
    const cont = (shape & 8) !== 0;
    if (!this.envHolding || cont) {
      const per = r[11] | (r[12] << 8);
      if (++this.envCnt >= per) {
        this.envCnt = 0;
        if (!cont && this.envValue() === (shape & 4 ? 31 : 0)) this.envHolding = true;
      }
      if (!cont && this.envCnt >= 32) { this.envCnt = 32; this.envHolding = true; }
    }

    const mixer = r[7];
    let amp = 0;
    for (let ch = 0; ch < 3; ch++) {
      const toneOn = (mixer & (1 << ch)) === 0;
      const noiseOn = (mixer & (8 << ch)) === 0;
      const t = toneOn ? this.toneOut[ch] : 1;
      const n = noiseOn ? this.noiseOut : 1;
      if ((t & n) === 0) continue;
      amp += this.volumeOf(r[ch + 8]);
    }
    return amp;
  }

  getState() {
    return {
      r: Array.from(this.r), tc: this.toneCnt.slice(), to: this.toneOut.slice(),
      nc: this.noiseCnt, no: this.noiseOut, ns: this.noiseSeed,
      ec: this.envCnt, eh: this.envHolding, lastT: this.lastT,
      pa: this.portA, pb: this.portB, sel: this.sel,
    };
  }

  setState(s) {
    this.r.set(s.r); this.toneCnt = s.tc.slice(); this.toneOut = s.to.slice();
    this.noiseCnt = s.nc; this.noiseOut = s.no; this.noiseSeed = s.ns;
    this.envCnt = s.ec; this.envHolding = s.eh; this.lastT = s.lastT;
    this.portA = s.pa; this.portB = s.pb;
    this.sel = s.sel ?? 0;
  }
}
