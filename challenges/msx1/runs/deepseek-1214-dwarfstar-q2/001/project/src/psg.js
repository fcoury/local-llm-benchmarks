// Yamaha AY-3-8910 / YM2149 Programmable Sound Generator for MSX1.
// Ports: 0xA9 = register select, 0xA8 = data read/write.
'use strict';

const PSG_CLOCK = 3579545 / 2; // 1.7895 MHz (CPU clock / 2)

class PSG {
  constructor() {
    this.regs = new Uint8Array(16);
    this.selReg = 0;
    this.reset();
    this.sampleRate = 44100;
    this.acc = 0; // PSG clock cycles accumulated
    this.psgCyclesPerSample = PSG_CLOCK / this.sampleRate;
    this.toneCnt = [0, 0, 0];
    this.toneOut = [0, 0, 0];
    this.noiseCnt = 0;
    this.noiseOut = 0;
    this.noiseLfsr = 1;
    this.envCnt = 0;
    this.envPos = 0;
    this.envStep = 0;
    this.envRunning = false;
  }

  reset() {
    this.regs.fill(0);
    this.selReg = 0;
    this.toneCnt = [0, 0, 0];
    this.toneOut = [0, 0, 0];
    this.noiseCnt = 0;
    this.noiseOut = 0;
    this.noiseLfsr = 1;
    this.envCnt = 0;
    this.envPos = 0;
    this.envStep = 0;
    this.envRunning = false;
    this.acc = 0;
  }

  // ---- register access: 0xA0 = data, 0xA1 = register select (MSX1) ----
  write(port, v) {
    v &= 0xFF;
    if (port === 0xA1) { this.selReg = v & 0x0F; return; }
    // port 0xA0: write data to selected register
    const r = this.selReg & 0x0F;
    this.regs[r] = v;
    if (r === 13) { this.envRunning = true; this.envStep = 0; this.envPos = 0; this.envCnt = 0; }
  }
  read(port) { return 0xFF; }

  // ---- generation ----
  // Called once per audio sample with elapsed CPU cycles since last sample.
  generate(cpuCycles) {
    // PSG clock = CPU/2 => PSG cycles = cpuCycles/2
    this.acc += cpuCycles / 2;
    while (this.acc >= this.psgCyclesPerSample) {
      this.acc -= this.psgCyclesPerSample;
      this.clock();
    }
    return this.mix();
  }

  clock() {
    const regs = this.regs;
    // tone counters
    for (let ch = 0; ch < 3; ch++) {
      if (this.toneCnt[ch] <= 0) {
        const period = ((regs[ch * 2 + 1] & 0x0F) << 8) | regs[ch * 2];
        this.toneCnt[ch] = period === 0 ? 1 : period;
        this.toneOut[ch] ^= 1;
      } else this.toneCnt[ch]--;
    }
    // noise
    if (this.noiseCnt <= 0) {
      const np = regs[6] & 0x1F;
      this.noiseCnt = np === 0 ? 1 : np;
      const lfsr = this.noiseLfsr;
      const fb = (lfsr & 1) ^ ((lfsr >> 1) & 1);
      this.noiseLfsr = ((lfsr >> 1) | (fb << 16)) & 0x1FFFF;
      this.noiseOut = this.noiseLfsr & 1;
    } else this.noiseCnt--;
    // envelope
    if (this.envRunning) {
      if (this.envCnt <= 0) {
        const ep = (regs[11] << 8) | regs[12];
        this.envCnt = ep === 0 ? 1 : ep;
        this.advanceEnv();
      } else this.envCnt--;
    }
  }

  advanceEnv() {
    const shape = this.regs[13] & 0x0F;
    const hold = shape & 1, alt = (shape >> 1) & 1, attack = (shape >> 2) & 1, cont = (shape >> 3) & 1;
    // simple envelope: step through 0..15
    this.envStep++;
    let level;
    if (attack) level = 15 - Math.min(15, this.envStep);
    else level = Math.min(15, this.envStep);
    if (this.envStep > 15) {
      if (cont) {
        if (alt) { this.envStep = 0; }
        else { this.envStep = 0; }
      } else {
        this.envRunning = false;
        if (hold) level = attack ? 0 : 15;
      }
    }
    this.envPos = level;
  }

  mix() {
    const regs = this.regs;
    let l = 0, r = 0;
    for (let ch = 0; ch < 3; ch++) {
      const enableTone = (regs[7] >> ch) & 1;
      const enableNoise = (regs[7] >> (ch + 3)) & 1;
      let out = 0;
      if (enableTone) out = this.toneOut[ch];
      if (enableNoise) out = this.noiseOut;
      const amp = regs[8 + ch] & 0x0F;
      const useEnv = (regs[8 + ch] & 0x10) !== 0;
      const level = useEnv ? this.envPos : amp;
      const val = out ? level : 0;
      if (!(regs[14] & (1 << ch))) l += val;
      if (!(regs[15] & (1 << ch))) r += val;
    }
    return [l, r];
  }
}

module.exports = { PSG, PSG_CLOCK };
