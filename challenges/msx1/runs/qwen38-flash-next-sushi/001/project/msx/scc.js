// Konami SCC as wired into the "KonamiSCC" mapper (Mode::Real).
//
// Register window: $9800-$9FFF of the CPU map, address = CPU address & $FF.
// In real-SCC mode:
//   $00-$7F  waveform memory, 32 bytes per channel, channels 1-4 (channel 5
//            shares channel 4's memory); readable
//   $80-$9F  frequency / volume block, decoded with & $0F and write-only:
//              $80+2n period low, $81+2n period high (low nibble),
//              $8A+n  volume, $8F channel enable
//   $A0-$DF  no function
//   $E0-$FF  deformation register - reading it is equivalent to writing $FF
//
// Timing: the chip samples its waveform every (period + 1) master cycles, so a
// full 32 sample waveform repeats at masterClock / (32 * (period + 1)). One
// `tick()` here equals 32 master cycles, which is also one PSG step.

const AMPLIFY = 1 / 128;

function adjust(wav, vol) {
  return ((wav * vol) >> 4) * AMPLIFY;
}

export class Scc {
  constructor(mode = 'real') {
    this.setMode(mode);
    this.wave = [];
    this.volWave = [];
    for (let i = 0; i < 5; i++) {
      this.wave.push(new Int8Array(32));
      this.volWave.push(new Float32Array(32));
    }
    this.orgPeriod = new Uint16Array(5);
    this.period = new Uint16Array(5);
    this.incr = new Uint8Array(5);
    this.count = new Uint16Array(5);
    this.pos = new Uint8Array(5);
    this.out = new Float32Array(5);
    this.volume = new Uint8Array(5);
    this.rotate = [false, false, false, false, false];
    this.readOnly = [false, false, false, false, false];
    this.deformTicks = 0;
    this.reset();
  }

  setMode(m) { this.mode = m === 'plus' ? 'plus' : m === 'compatible' ? 'compatible' : 'real'; }
  get plusMode() { return this.mode === 'plus'; }

  powerUp() {
    this.reset();
    for (const w of this.wave) w.fill(-1);                    // RAM reads back as $FF
    for (let ch = 0; ch < 5; ch++) this.writeVolume(ch, 15);
    for (let ch = 0; ch < 5; ch++) { this.setFreqVol(ch * 2, 0); this.setFreqVol(ch * 2 + 1, 0); }
  }

  reset() {
    this.setDeformHelper(0);
    this.enable = 0;
  }

  // ---- register access --------------------------------------------------
  read(a) {
    a &= 0xff;
    // Reading the deform register latches $FF into it.
    if (this.mode === 'real' ? a >= 0xE0 : (a >= 0xC0 && a < 0xE0)) this.setDeform(0xFF);
    if (a < 0x80 || this.mode === 'plus') return this.readWave(a >> 5, a);
    return 0xff;
  }

  peek(a) {
    a &= 0xff;
    if (a < 0x80 || (this.mode === 'plus' && a < 0xA0)) return this.readWave(a >> 5, a);
    return 0xff;
  }

  readWave(ch, a) {
    const i = a & 0x1f;
    if (!this.rotate[ch]) return this.wave[ch][i] & 0xff;
    let pch = ch;
    if (ch === 3 && !this.plusMode && (this.deform & 0xC0) === 0x40) pch = 4;
    const shift = Math.floor(this.deformTicks / (this.period[pch] + 1)) & 0x1f;
    return this.wave[ch][(i + shift) & 0x1f] & 0xff;
  }

  write(a, v) {
    a &= 0xff; v &= 0xff;
    if (this.mode === 'real') {
      if (a < 0x80) { this.writeWave(a >> 5, a, v); return; }
      if (a < 0xA0) { this.setFreqVol(a, v); return; }
      if (a >= 0xE0) this.setDeform(v);
      return;
    }
    if (this.mode === 'compatible') {
      if (a < 0x80) { this.writeWave(a >> 5, a, v); return; }
      if (a < 0xA0) { this.setFreqVol(a, v); return; }
      if (a >= 0xC0 && a < 0xE0) this.setDeform(v);
      return;
    }
    // SCC+ / plus mode
    if (a < 0xA0) { this.writeWave(Math.min(4, a >> 5), a, v); return; }
    if (a < 0xC0) { this.setFreqVol(a, v); return; }
    if (a < 0xE0) this.setDeform(v);
  }

  writeWave(ch, a, v) {
    if (ch > 4) return;
    if (ch === 4 && !this.plusMode) ch = 3;
    if (this.readOnly[ch]) return;
    const i = a & 0x1f;
    const s = v << 24 >> 24;
    this.wave[ch][i] = s;
    this.volWave[ch][i] = adjust(s, this.volume[ch]);
    if (!this.plusMode && ch === 3) {
      this.wave[4][i] = s;
      this.volWave[4][i] = adjust(s, this.volume[4]);
    }
  }

  setFreqVol(a, v) {
    const n = a & 0x0f;                       // the block is visible twice
    if (n < 0x0a) {
      const ch = n >> 1;
      let per = (n & 1)
        ? ((v & 0x0f) << 8) | (this.orgPeriod[ch] & 0xff)
        : (this.orgPeriod[ch] & 0xf00) | v;
      this.orgPeriod[ch] = per;
      if (this.deform & 2) per &= 0xff;        // 8 bit frequency
      else if (this.deform & 1) per >>= 8;     // 4 bit frequency
      this.period[ch] = per;
      this.incr[ch] = per <= 8 ? 0 : 32;
      this.count[ch] = 0;                      // restart the current sample
      if (this.deform & 0x20) {
        this.pos[ch] = 0;
        this.deformTicks = 0;
      }
      this.out[ch] = this.volWave[ch][this.pos[ch]];
      return;
    }
    if (n < 0x0f) { this.writeVolume(n - 0x0a, v & 0x0f); return; }
    this.enable = v;
  }

  writeVolume(ch, v) {
    this.volume[ch] = v;
    const w = this.wave[ch], vw = this.volWave[ch];
    for (let i = 0; i < 32; i++) vw[i] = adjust(w[i], v);
  }

  setDeform(v) {
    if (v === this.deform) return;
    this.deformTicks = 0;
    this.setDeformHelper(v);
  }

  setDeformHelper(value) {
    this.deform = value;
    let v = value;
    if (!this.plusMode) v &= 0x7f;
    const r = this.rotate, o = this.readOnly;
    switch (v & 0xC0) {
      case 0x00: r.fill(false); o.fill(false); break;
      case 0x40: r.fill(true); o.fill(true); break;
      case 0x80: for (let i = 0; i < 3; i++) { r[i] = false; o[i] = false; } for (let i = 3; i < 5; i++) { r[i] = true; o[i] = true; } break;
      default: for (let i = 0; i < 3; i++) { r[i] = true; o[i] = true; } for (let i = 3; i < 5; i++) { r[i] = false; o[i] = true; } break;
    }
  }

  // ---- sound generation -------------------------------------------------
  /** One tick = 32 master cycles = 16 CPU T-states = one PSG step. */
  tick() {
    this.deformTicks++;
    let en = this.enable;
    for (let ch = 0; ch < 5; ch++, en >>= 1) {
      const period = this.period[ch] + 1;
      if ((en & 1) && (this.volume[ch] || this.out[ch] !== 0)) {
        let count = this.count[ch] + this.incr[ch];
        let pos = this.pos[ch];
        while (count >= period) {
          count -= period;
          pos = (pos + 1) & 31;
          this.out[ch] = this.volWave[ch][pos];
        }
        this.count[ch] = count;
        this.pos[ch] = pos;
      } else {
        const newCount = this.count[ch] + this.incr[ch];
        this.count[ch] = newCount % period;
        this.pos[ch] = (this.pos[ch] + Math.floor(newCount / period)) & 31;
        this.out[ch] = 0;
      }
    }
  }

  value() {
    let s = 0;
    for (let ch = 0; ch < 5; ch++) if (this.out[ch] !== 0) s += this.out[ch];
    return s;
  }

  getState() {
    return {
      mode: this.mode, wave: this.wave.map((w) => Array.from(w)),
      org: Array.from(this.orgPeriod), period: Array.from(this.period),
      count: Array.from(this.count), pos: Array.from(this.pos),
      vol: Array.from(this.volume), enable: this.enable, deform: this.deform,
      dt: this.deformTicks,
    };
  }

  setState(s) {
    this.setMode(s.mode);
    for (let ch = 0; ch < 5; ch++) this.wave[ch] = Int8Array.from(s.wave[ch]);
    this.orgPeriod = Uint16Array.from(s.org);
    this.period = Uint16Array.from(s.period);
    this.count = Uint16Array.from(s.count);
    this.pos = Uint8Array.from(s.pos);
    this.volume = Uint8Array.from(s.vol);
    this.enable = s.enable;
    this.deformTicks = s.dt;
    this.setDeformHelper(s.deform);
    for (let ch = 0; ch < 5; ch++) {
      this.incr[ch] = this.period[ch] <= 8 ? 0 : 32;
      for (let i = 0; i < 32; i++) this.volWave[ch][i] = adjust(this.wave[ch][i], this.volume[ch]);
      this.out[ch] = this.volWave[ch][this.pos[ch]];
    }
  }
}
