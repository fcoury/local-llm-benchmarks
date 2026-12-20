// AY-3-8910 PSG (MSX1 ports 0xA0 address, 0xA1 data).
// The register write updates the generator immediately; sample() mixes at arbitrary times.
export class PSG {
  constructor() {
    this.regs = new Uint8Array(16);
    this.addr = 0;
    this.reset();
  }
  reset() {
    this.regs.fill(0);
    this.addr = 0;
    // channel oscillation state
    this.cnt = [0, 0, 0];     // phase counters
    this.out = [1, 1, 1];     // tone output level (1 high, 0 low)
    this.ncnt = 0;
    this.nlfsr = 1;
    this.nout = 1;
    this.ecnt = 0;
    this.estep = 0;           // envelope sequence position 0..16
    this.elevel = 0;
    this.edone = false;
    this.eheld = false;
    this.einit = false;
    this.vold = 0;
  }
  writeAddr(v) { this.addr = v & 15; }
  readAddr() { return this.addr; }
  writeData(v) {
    v &= 0xff;
    this.regs[this.addr] = v;
    if (this.addr === 13) {
      this.ecnt = 0; this.estep = 0; this.edone = false; this.eheld = false; this.einit = false;
    }
  }
  readData() { return this.regs[this.addr]; }

  // advance internal oscillators by `ticks` of the PSG register-clock (PSG_CLOCK = CPU/16)
  advance(ticks) {
    const r = this.regs;
    for (let ch = 0; ch < 3; ch++) {
      const period = ((r[ch * 2] | ((r[ch * 2 + 1] & 0x0f) << 8)) & 0x0fff);
      const half = period || 2048; // zero period handled as no toggle? On AY, period 0 = 1024? We wrap.
      let c = this.cnt[ch] + ticks;
      if (c >= half) {
        const n = Math.floor(c / half);
        c -= n * half;
        if (n & 1) this.out[ch] ^= 1;
      }
      this.cnt[ch] = c;
    }
    // noise: period = 16 * (R6 & 0x1f) ticks? Real: noise period = 16*N / clock? Use N*16.
    {
      const np = (r[6] & 0x1f) || 1;
      const half = np * 8;
      let c = this.ncnt + ticks;
      if (c >= half) {
        const n = Math.floor(c / half);
        c -= n * half;
        for (let k = 0; k < n; k++) {
          const fb = (this.nlfsr ^ (this.nlfsr >> 3)) & 1;
          this.nlfsr = (this.nlfsr >> 1) | (fb << 16);
          this.nout = (this.nlfsr ^ 1) & 1;
        }
      }
      this.ncnt = c;
    }
    // envelope: one step every 256 * EP PSG ticks? Real envelope clock = PSG clock / 16 then / 256 * EP.
    if (!this.eheld) {
      const ep = ((r[11] | ((r[12] & 0x0f) << 8)) & 0xffff) || 1;
      const stepTicks = ep * 256;
      let c = this.ecnt + ticks;
      if (c >= stepTicks) {
        const n = Math.floor(c / stepTicks);
        c -= n * stepTicks;
        for (let k = 0; k < n; k++) this.envStep();
      }
      this.ecnt = c;
    }
  }
  envStep() {
    const shape = this.regs[13] & 0x0f;
    const cont = (shape >> 3) & 1, att = (shape >> 2) & 1, alt = (shape >> 1) & 1, hold = shape & 1;
    if (!this.einit) {
      this.einit = true;
      // Starting values: shape bit 2/attack=1 → start 0 going up; else start 15 going down?
      // Per datasheet: envelope counter starts at 0 for attack shapes, at 15? Simplest:
      this.estep = 0;
      this.elevel = att ? 0 : 15;
      this.edir = att ? 1 : -1;
    }
    // Advance position; shapes per table: (continue,attack,alternate,hold)
    // We'll implement per-shape behavior using a 16-position ramp in [0..15].
    let pos = this.estep; // 0..15 within current half
    // compute next level
    let lvl;
    const t = this.estep + 1;
    // Shapes: use standard logic:
    //  if !continue: one-shot (attack: 0->15, else 15->0); end held at final.
    //  if continue: repeat; alternate flips direction each end; hold+!alternate: hold after first pass? (hold at end value)
    // For simplicity implement ramp/triangle/saw.
    let dir = this.edir;
    let lv = this.elevel + dir;
    let step = this.estep + 1;
    if (lv > 15 || lv < 0) {
      // reached boundary
      if (!cont) {
        lv = lv > 15 ? 15 : 0;
        this.eheld = true;
        this.edone = true;
      } else if (hold && !alt) {
        lv = lv > 15 ? 15 : 0;
        this.eheld = true;
      } else if (alt) {
        dir = -dir;
        lv = lv > 15 ? 15 : 0; // will start moving the other way next
        // Actually reverse immediately: e.g. at 15 going +1 -> set to 15, then next step down
        lv = lv > 15 ? 15 : 0;
      } else {
        // saw: wrap around
        dir = dir;
        lv = lv > 15 ? 0 : 15;
      }
    }
    this.elevel = lv;
    this.edir = dir;
    this.estep++;
  }
  // current 4-bit envelope level
  envLevel() {
    if (this.eheld) return this.elevel;
    if (!this.einit) {
      const shape = this.regs[13] & 15;
      return (shape & 4) ? 0 : 15;
    }
    return this.elevel;
  }
  // produces a float sample (-1..1) based on current oscillator levels
  mix() {
    const r = this.regs;
    const ev = this.envLevel();
    let sum = 0;
    for (let ch = 0; ch < 3; ch++) {
      let level = this.out[ch];
      const toneEn = (r[7] >> ch) & 1;
      const noiseEn = (r[7] >> (ch + 3)) & 1;
      if (!toneEn) level = 1;
      if (noiseEn) level = level & this.nout;
      let vol = r[8 + ch] & 0x0f;
      if (r[8 + ch] & 0x10) vol = ev;
      // level is 1 when output high; AY tone output is a square; on MSX the mix is per channel: (level? vol : 0)
      sum += level ? vol : 0;
    }
    // normalize: 3 * 15 = 45
    return (sum / 45) * 2 - 1;
  }
}

export const PSG_CLOCK = 3579545 / 16;
