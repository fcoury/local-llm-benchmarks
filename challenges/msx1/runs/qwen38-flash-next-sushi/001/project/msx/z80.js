// Z80 CPU core for the MSX1 emulator.
//
// Interpreter: one switch per prefix page (main, CB, ED, DD/FD). Timing is in
// T-states, added to machine.t while the instruction runs so the VDP and PSG
// observe accesses at approximately the right cycle.
//
// Bus contract (machine object):
//   t                 T-state counter (CPU clock = master clock / 2)
//   read/write        memory access
//   ioRead/ioWrite    I/O access
//   irq               level-asserted interrupt line

const SZ = 0x80, Z_ = 0x40, Y = 0x20, H = 0x10, X = 0x08, PV = 0x04, N = 0x02, C = 0x01;

const sz5x3p = (() => {
  const t = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    let p = 0, x = v;
    for (let i = 0; i < 8; i++) { p ^= x & 1; x >>= 1; }
    t[v] = (v === 0 ? Z_ : 0) | (v & SZ) | (v & Y) | (v & X) | (p ? 0 : PV);
  }
  return t;
})();

export class Z80 {
  constructor(machine) {
    this.m = machine;
    this.reset();
  }

  reset() {
    this.a = this.f = this.b = this.c = this.d = this.e = this.h = this.l = 0xff;
    this.a_ = this.f_ = this.b_ = this.c_ = this.d_ = this.e_ = this.h_ = this.l_ = 0xff;
    this.ix = this.iy = 0xffff;
    this.sp = 0xffff;
    this.pc = 0;
    this.i = 0; this.r = 0; this.r7 = 0;
    this.iff1 = false; this.iff2 = false; this.im = 0;
    this.halted = false;
    this.afterEi = false;
    this.nmiQueued = false;
    this.intEi = false;
  }

  get hl() { return (this.h << 8) | this.l; }
  set hl(v) { this.h = (v >> 8) & 0xff; this.l = v & 0xff; }
  get af() { return (this.a << 8) | (this.f & 0xff); }
  set af(v) { this.a = (v >> 8) & 0xff; this.f = v & 0xff; }
  get bc() { return (this.b << 8) | this.c; }
  set bc(v) { this.b = (v >> 8) & 0xff; this.c = v & 0xff; }
  get de() { return (this.d << 8) | this.e; }
  set de(v) { this.d = (v >> 8) & 0xff; this.e = v & 0xff; }

  // ---- bus --------------------------------------------------------------
  rd(a) { this.m.t += 3; return this.m.read(a & 0xffff); }
  wr(a, v) { this.m.t += 3; this.m.write(a & 0xffff, v & 0xff); }
  rd16(a) { a &= 0xffff; const lo = this.rd(a); const hi = this.rd(a + 1); return (hi << 8) | lo; }
  /**
   * Opcode fetch.  The 4 T of the M1 cycle are billed by the instruction
   * bodies, whose cycle counts are the documented totals, so fetching the
   * opcode here must not add anything - doing so slowed every instruction by
   * a third and starved cycle-critical cartridges of CPU time.
   */
  fetch() { this.r7 = (this.r7 + 1) & 0x80; const v = this.m.read(this.pc); this.pc = (this.pc + 1) & 0xffff; return v; }
  /** Second byte of an extended opcode: on the chip that is another M1 cycle. */
  fetchPrefix() { this.m.t += 4; this.r7 = (this.r7 + 1) & 0x80; const v = this.m.read(this.pc); this.pc = (this.pc + 1) & 0xffff; return v; }
  fetchOp() { this.m.t += 3; this.r7 = (this.r7 + 1) & 0x80; const v = this.m.read(this.pc); this.pc = (this.pc + 1) & 0xffff; return v; }
  imm8() { return this.fetchOp(); }
  imm8s() { return (this.fetchOp() << 24) >> 24; }
  imm16() { const lo = this.fetchOp(); const hi = this.fetchOp(); return (hi << 8) | lo; }
  push(v) { this.sp = (this.sp - 1) & 0xffff; this.wr(this.sp, (v >> 8) & 0xff); this.sp = (this.sp - 1) & 0xffff; this.wr(this.sp, v & 0xff); }
  pop() { const lo = this.rd(this.sp); this.sp = (this.sp + 1) & 0xffff; const hi = this.rd(this.sp); this.sp = (this.sp + 1) & 0xffff; return (hi << 8) | lo; }
  inPort(p) { this.m.t += 4; return this.m.ioRead(p & 0xff); }
  outPort(p, v) { this.m.t += 4; this.m.ioWrite(p & 0xff, v & 0xff); }

  r8(n) {
    switch (n) {
      case 0: return this.b; case 1: return this.c; case 2: return this.d; case 3: return this.e;
      case 4: return this.h; case 5: return this.l; case 7: return this.a;
      default: return this.rd(this.hl);
    }
  }
  setR8(n, v) {
    v &= 0xff;
    switch (n) {
      case 0: this.b = v; return; case 1: this.c = v; return; case 2: this.d = v; return; case 3: this.e = v; return;
      case 4: this.h = v; return; case 5: this.l = v; return; case 7: this.a = v; return;
      default: this.wr(this.hl, v); return;
    }
  }
  rp(n) { return n === 0 ? this.bc : n === 1 ? this.de : n === 2 ? this.hl : this.sp; }
  setRp(n, v) { if (n === 0) this.bc = v; else if (n === 1) this.de = v; else if (n === 2) this.hl = v; else this.sp = v; }

  // ---- ALU --------------------------------------------------------------
  // kind: 0 ADD 1 ADC 2 SUB 3 SBC 4 AND 5 XOR 6 OR 7 CP
  alu(kind, v) {
    const a = this.a;
    switch (kind) {
      case 0: { const r = a + v; const x = r & 0xff; this.a = x; this.f = sz5x3p[x] | ((a ^ v ^ x) & H) | (r > 0xff ? C : 0); return; }
      case 1: { const ci = this.f & C; const r = a + v + ci; const x = r & 0xff; this.a = x; this.f = sz5x3p[x] | ((a ^ v ^ x) & H) | (r > 0xff ? C : 0); return; }
      case 2: { const r = a - v; const x = r & 0xff; this.a = x; this.f = sz5x3p[x] | N | ((a ^ v ^ x) & H) | (r < 0 ? C : 0); return; }
      case 3: { const ci = this.f & C; const r = a - v - ci; const x = r & 0xff; this.a = x; this.f = sz5x3p[x] | N | ((a ^ v ^ x) & H) | (r < 0 ? C : 0); return; }
      case 4: this.a = a & v; this.f = sz5x3p[this.a] | H; return;
      case 5: this.a = a ^ v; this.f = sz5x3p[this.a]; return;
      case 6: this.a = a | v; this.f = sz5x3p[this.a]; return;
      default: { const r = a - v; const x = r & 0xff; this.f = (sz5x3p[x] & (SZ | Y | X)) | N | ((a ^ v ^ x) & H) | (r < 0 ? C : 0) | (x === 0 ? Z_ : 0); return; }
    }
  }

  inc8(v) { const x = (v + 1) & 0xff; this.f = (this.f & C) | sz5x3p[x] | (((v & 0x0f) === 0x0f) ? H : 0) | (v === 0x7f ? PV : 0); return x; }
  dec8(v) { const x = (v - 1) & 0xff; this.f = (this.f & C) | N | sz5x3p[x] | (((v & 0x0f) === 0x00) ? H : 0) | (v === 0x80 ? PV : 0); return x; }

  add16(a, b) {
    const r = a + b, hi = (r >> 8) & 0xff;
    this.f = (this.f & (SZ | Z_ | PV)) | (hi & (Y | X)) | (((a ^ b ^ hi) & H)) | (r > 0xffff ? C : 0);
    this.m.t += 7;
    return r & 0xffff;
  }
  /**
   * ADC/SBC HL,rr are the only 16-bit ALU ops that touch the flag byte fully:
   * Z comes from the *whole* 16-bit result (not its high byte, which is what a
   * sz5x3p lookup would give) and P/V reports signed overflow.  Callers that
   * subtract a length to test for "still bytes left" branch on that Z.
   */
  adc16(a, b) {
    const ci = this.f & C, r = a + b + ci, x = r & 0xffff, hi = (x >> 8) & 0xff;
    this.f = (sz5x3p[hi] & (SZ | Y | X)) | (x === 0 ? Z_ : 0) |
      (((a & 0x0fff) + (b & 0x0fff) + ci) > 0x0fff ? H : 0) |
      (((~(a ^ b) & (a ^ x)) >> 15) & 1 ? PV : 0) |
      (r > 0xffff ? C : 0);
    this.m.t += 7;
    return x;
  }
  sbc16(a, b) {
    const ci = this.f & C, r = a - b - ci, x = r & 0xffff, hi = (x >> 8) & 0xff;
    this.f = (sz5x3p[hi] & (SZ | Y | X)) | (x === 0 ? Z_ : 0) | N |
      (((a & 0x0fff) - (b & 0x0fff) - ci) < 0 ? H : 0) |
      ((((a ^ b) & (a ^ x)) >> 15) & 1 ? PV : 0) |
      (r < 0 ? C : 0);
    this.m.t += 7;
    return x;
  }

  /**
   * Decimal adjust.  Both nibble tests look at the value the ALU left behind,
   * before the first correction, and the subtract half adjusts *downwards*:
   * 10 - 01 has to come back as 09 through the half-carry.  A carry out of
   * either half means "the BCD result left 00..99", so the original value over
   * 0x99 raises it on its own, and a carry in is never taken away again.
   */
  daa() {
    const v = this.a, f = this.f;
    let r = v;
    if (f & N) {
      if ((f & H) || (r & 0x0f) > 9) r -= 6;
      if ((f & C) || v > 0x99) r -= 0x60;
    } else {
      if ((f & H) || (r & 0x0f) > 9) r += 6;
      if ((f & C) || v > 0x99) r += 0x60;
    }
    r &= 0xff;
    this.a = r;
    this.f = ((f | (v > 0x99 ? C : 0)) & (C | N)) | sz5x3p[r] | ((v ^ r) & H);
  }

  neg() {
    const v = this.a;
    this.a = 0;
    this.alu(2, v);
    this.f = (this.f & ~(PV | N | H)) | N | (v === 0x80 ? PV : 0) | ((v & 0x0f) ? H : 0);
  }

  // kind: 0 RLC 1 RRC 2 RL 3 RR 4 SLA 5 SRA 6 SLL 7 SRL. Sets C only.
  shift(kind, v) {
    switch (kind) {
      case 0: this.f = (v >> 7) & C; return ((v << 1) | (v >> 7)) & 0xff;
      case 1: this.f = v & C; return ((v >> 1) | (v << 7)) & 0xff;
      case 2: { const c = this.f & C; this.f = (v >> 7) & C; return ((v << 1) | c) & 0xff; }
      case 3: { const c = this.f & C; this.f = v & C; return ((v >> 1) | (c << 7)) & 0xff; }
      case 4: this.f = (v >> 7) & C; return (v << 1) & 0xff;
      case 5: this.f = v & C; return ((v >> 1) | (v & 0x80)) & 0xff;
      case 6: this.f = (v >> 7) & C; return ((v << 1) | 1) & 0xff;
      default: this.f = v & C; return v >> 1;
    }
  }

  cond(n) {
    const f = this.f;
    switch (n) {
      case 0: return !(f & Z_); case 1: return !!(f & Z_);
      case 2: return !(f & C); case 3: return !!(f & C);
      case 4: return !(f & PV); case 5: return !!(f & PV);
      case 6: return !(f & SZ); case 7: return !!(f & SZ);
    }
  }

  // ---- scheduling -------------------------------------------------------
  run(cycles) {
    const until = this.m.t + cycles;
    do {
      if (this.m.irq && this.iff1 && !this.afterEi && !this.intEi) this.takeInt();
      else if (this.m.irq && this.halted) this.halted = false;
      if (this.nmiQueued && !this.afterEi && !this.intEi) {
        this.nmiQueued = false;
        this.halted = false;
        this.m.t += 5;
        this.iff2 = this.iff1;
        this.iff1 = false;
        this.push(this.pc);
        this.pc = 0x0066;
      }
      this.intEi = this.afterEi;
      this.afterEi = false;
      if (this.halted) { this.m.t += 4; this.r = (this.r & 0x7f) | this.r7; continue; }
      this.r = (this.r & 0x7f) | this.r7;
      this.execMain(this.fetch());
    } while (this.m.t < until);
    this.r = (this.r & 0x7f) | this.r7;
  }

  takeInt() {
    this.m.t += 7;
    // The acknowledge sequence parks the enable state in IFF2 and only clears
    // IFF1, so that the RETN at the end of a handler can restore it.  Clearing
    // both here makes every handler that enables interrupts inside itself lose
    // the interrupt line for good.
    this.iff2 = this.iff1;
    this.iff1 = false;
    this.halted = false;
    if (this.im === 2) {
      const vec = (this.i << 8) | 0xff;
      this.pc = this.rd16(vec);
    } else {
      this.push(this.pc);
      this.pc = 0x0038;
    }
  }

  // ---- main opcode page -------------------------------------------------
  execMain(op) {
    const m = this.m;
    if (op < 0x40) return this.execLow(op);
    if (op < 0x80) {
      const dst = (op >> 3) & 7, src = op & 7;
      if (dst === 6 && src === 6) { this.halted = true; m.t += 4; return; }   // HALT
      if (src === 6) { const v = this.rd(this.hl); m.t += 4; this.setR8(dst, v); return; }
      if (dst === 6) { const v = this.r8(src); m.t += 4; this.wr(this.hl, v); return; }
      m.t += 4; this.setR8(dst, this.r8(src)); return;
    }
    if (op < 0xc0) {
      const src = op & 7;
      let v;
      if (src === 6) { v = this.rd(this.hl); m.t += 4; } else { v = this.r8(src); m.t += 4; }
      this.alu((op >> 3) & 7, v);
      return;
    }
    return this.execHigh(op);
  }

  // Opcodes 0x00-0x3f (everything below the LD r,r' block).
  execLow(op) {
    const m = this.m;
    switch (op) {
      case 0x00: m.t += 4; return;
      case 0x08: { m.t += 4; let t = this.a; this.a = this.a_; this.a_ = t; t = this.f; this.f = this.f_; this.f_ = t; return; }
      case 0x10: {
        m.t += 5;
        const d = this.imm8s();
        this.b = (this.b - 1) & 0xff;              // wraps 0 -> 255, as on the chip
        if (this.b !== 0) { this.pc = (this.pc + d) & 0xffff; m.t += 5; }
        return;
      }
      case 0x18: { const d = this.imm8s(); m.t += 5; this.pc = (this.pc + d) & 0xffff; return; }
      case 0x20: case 0x28: case 0x30: case 0x38: {
        const d = this.imm8s(); m.t += 2;
        if (this.cond((op >> 3) & 3)) { this.pc = (this.pc + d) & 0xffff; m.t += 5; }
        return;
      }
      case 0x01: case 0x11: case 0x21: case 0x31: { m.t += 7; this.setRp((op >> 4) & 3, this.imm16()); return; }
      case 0x09: case 0x19: case 0x29: case 0x39: m.t += 4; this.hl = this.add16(this.hl, this.rp((op >> 4) & 3)); return;
      case 0x02: m.t += 3; this.wr(this.bc, this.a); return;
      case 0x12: m.t += 3; this.wr(this.de, this.a); return;
      case 0x0a: m.t += 4; this.a = this.rd(this.bc); return;
      case 0x1a: m.t += 4; this.a = this.rd(this.de); return;
      case 0x03: case 0x13: case 0x23: case 0x33: { m.t += 6; const n = (op >> 4) & 3; this.setRp(n, (this.rp(n) + 1) & 0xffff); return; }
      case 0x0b: case 0x1b: case 0x2b: case 0x3b: { m.t += 6; const n = (op >> 4) & 3; this.setRp(n, (this.rp(n) - 1) & 0xffff); return; }
      case 0x04: case 0x0c: case 0x14: case 0x1c: case 0x24: case 0x2c: case 0x3c: {
        const n = (op >> 3) & 7; const v = this.r8(n); m.t += 4; this.setR8(n, this.inc8(v)); return;
      }
      case 0x05: case 0x0d: case 0x15: case 0x1d: case 0x25: case 0x2d: case 0x3d: {
        const n = (op >> 3) & 7; const v = this.r8(n); m.t += 4; this.setR8(n, this.dec8(v)); return;
      }
      case 0x06: case 0x0e: case 0x16: case 0x1e: case 0x26: case 0x2e: case 0x3e: {
        const v = this.imm8(); m.t += 4; this.setR8((op >> 3) & 7, v); return;
      }
      case 0x34: case 0x35: {
        // INC/DEC (HL) - 11 T-states, carry preserved by inc8/dec8.  The C-BIOS
        // text cursor steps to the next line with `inc (hl)`, so these must
        // actually write the byte back or every printed line lands on row 0.
        const v = this.rd(this.hl);
        this.wr(this.hl, op === 0x34 ? this.inc8(v) : this.dec8(v));
        m.t += 5;
        return;
      }
      case 0x36: { const v = this.imm8(); m.t += 3; this.wr(this.hl, v); m.t += 4; return; }
      case 0x32: { const a = this.imm16(); m.t += 7; this.wr(a, this.a); return; }
      case 0x3a: { const a = this.imm16(); m.t += 7; this.a = this.rd(a); return; }
      case 0x22: { const a = this.imm16(); m.t += 7; this.wr(a, this.l); this.wr(a + 1, this.h); return; }
      case 0x2a: { const a = this.imm16(); m.t += 7; this.hl = this.rd16(a); return; }
      case 0x07: { const a = this.a; const r = ((a << 1) | (a >> 7)) & 0xff; this.a = r; this.f = (this.f & (SZ | Z_ | PV)) | (r & C) | (r & (Y | X)); m.t += 4; return; }
      case 0x0f: { const a = this.a; const r = ((a >> 1) | (a << 7)) & 0xff; this.a = r; this.f = (this.f & (SZ | Z_ | PV)) | (r & C) | (r & (Y | X)); m.t += 4; return; }
      case 0x17: { const ci = this.f & C; const a = this.a; const r = ((a << 1) | ci) & 0xff; this.a = r; this.f = (this.f & (SZ | Z_ | PV)) | ((a >> 7) & C) | (r & (Y | X)); m.t += 4; return; }
      case 0x1f: { const ci = this.f & C; const a = this.a; const r = ((a >> 1) | (ci << 7)) & 0xff; this.a = r; this.f = (this.f & (SZ | Z_ | PV)) | (a & C) | (r & (Y | X)); m.t += 4; return; }
      case 0x27: m.t += 4; this.daa(); return;
      case 0x2f: this.a ^= 0xff; this.f = (this.f & (SZ | Z_ | PV | C)) | (this.a & (Y | X)) | H | N; m.t += 4; return;
      case 0x37: this.f = (this.f & (SZ | Z_ | PV)) | C; m.t += 4; return;
      case 0x3f: { const ci = this.f & C; this.f = (this.f & (SZ | Z_ | PV)) | (ci ? H : 0) | (ci ? 0 : C); m.t += 4; return; }
      case 0x76: this.halted = true; m.t += 4; return;
      default: m.t += 4; return;
    }
  }

  // Opcodes 0xc0-0xff.
  execHigh(op) {
    const m = this.m;
    switch (op) {
      case 0xc0: case 0xc8: case 0xd0: case 0xd8: case 0xe0: case 0xe8: case 0xf0: case 0xf8:
        m.t += 5; if (this.cond((op >> 3) & 7)) { this.pc = this.pop(); m.t += 3; } return;
      case 0xc1: case 0xd1: case 0xe1: case 0xf1: { m.t += 4; const n = (op >> 4) & 3; const v = this.pop(); if (n === 3) this.af = v; else this.setRp(n, v); return; }
      case 0xc2: case 0xca: case 0xd2: case 0xda: case 0xe2: case 0xea: case 0xf2: case 0xfa: {
        const a = this.imm16(); m.t += 3; if (this.cond((op >> 3) & 7)) this.pc = a; return;
      }
      case 0xc3: { const a = this.imm16(); m.t += 3; this.pc = a; return; }
      case 0xc4: case 0xcc: case 0xd4: case 0xdc: case 0xe4: case 0xec: case 0xf4: case 0xfc: {
        const a = this.imm16(); m.t += 5;
        if (this.cond((op >> 3) & 7)) { this.push(this.pc); this.pc = a; m.t += 6; }
        return;
      }
      case 0xc6: case 0xce: case 0xd6: case 0xde: case 0xe6: case 0xee: case 0xf6: case 0xfe: {
        const v = this.imm8(); m.t += 4; this.alu((op >> 3) & 7, v); return;
      }
      case 0xc7: case 0xcf: case 0xd7: case 0xdf: case 0xe7: case 0xef: case 0xf7: case 0xff:
        m.t += 4; this.push(this.pc); this.pc = op & 0x38; return;
      case 0xc9: m.t += 4; this.pc = this.pop(); return;
      case 0xcd: { const a = this.imm16(); m.t += 5; this.push(this.pc); this.pc = a; return; }
      case 0xcb: this.execCB(this.fetchPrefix()); return;
      case 0xed: this.execED(this.fetchPrefix()); return;
      case 0xdd: this.execIX(this.fetch(), 2); return;
      case 0xfd: this.execIX(this.fetch(), 3); return;
      // 8080 compatibility: D3/DB keep the accumulator as the data register on
      // the Z80 (C-BIOS' PPI and slot init is assembled this way), with the
      // high port byte left floating, so it is taken from A like the chip does.
      case 0xd3: { const p = this.imm8(); m.t += 4; this.outPort(p | (this.a << 8), this.a); return; }
      case 0xdb: { const p = this.imm8(); m.t += 4; this.a = this.inPort(p | (this.a << 8)); return; }
      case 0xd9: {
        m.t += 4; let t;
        t = this.b; this.b = this.b_; this.b_ = t;
        t = this.c; this.c = this.c_; this.c_ = t;
        t = this.d; this.d = this.d_; this.d_ = t;
        t = this.e; this.e = this.e_; this.e_ = t;
        t = this.h; this.h = this.h_; this.h_ = t;
        t = this.l; this.l = this.l_; this.l_ = t;
        return;
      }
      case 0xe3: { m.t += 4; const v = this.rd16(this.sp); const h = this.hl; this.wr(this.sp, h & 0xff); this.wr(this.sp + 1, h >> 8); this.hl = v; m.t += 6; return; }
      case 0xe9: m.t += 4; this.pc = this.hl; return;
      case 0xeb: { m.t += 4; const t = this.hl; this.hl = this.de; this.de = t; return; }
      case 0xf3: m.t += 4; this.iff1 = this.iff2 = false; return;
      case 0xf9: m.t += 6; this.sp = this.hl; return;
      case 0xfb: m.t += 4; this.iff1 = this.iff2 = true; this.afterEi = true; return;
      case 0xc5: case 0xd5: case 0xe5: case 0xf5: { m.t += 5; const n = (op >> 4) & 3; this.push(n === 3 ? this.af : this.rp(n)); return; }
      default: m.t += 4; return;
    }
  }

  execCB(op) {
    const m = this.m;
    const n = op & 7;
    m.t += 4;
    if (op < 0x40) {
      const v = this.r8(n);
      const r = this.shift((op >> 3) & 7, v);
      this.f = (this.f & C) | sz5x3p[r];
      this.setR8(n, r);
      if (n === 6) m.t += 1;
      return;
    }
    if (op < 0x80) {
      const bit = (op >> 3) & 7;
      if (n === 6) {
        const v = this.rd(this.hl); m.t += 1;
        this.f = (this.f & C) | H | (v & SZ) | ((v & (1 << bit)) ? 0 : Z_) | (bit === 7 ? (v & Y) : (v & (1 << bit) ? Y : 0));
        return;
      }
      const v = this.r8(n);
      this.f = (this.f & C) | H | (v & SZ) | ((v & (1 << bit)) ? 0 : Z_) | (v & Y);
      return;
    }
    const bit = (op >> 3) & 7, set = op >= 0xc0;
    const mask = 1 << bit;
    const v = this.r8(n);
    this.setR8(n, set ? (v | mask) : (v & ~mask));
    if (n === 6) m.t += 1;
  }

  execED(op) {
    const m = this.m;
    m.t += 4;
    switch (op) {
      case 0x40: case 0x48: case 0x50: case 0x58: case 0x60: case 0x68: case 0x70: case 0x78: {
        const v = this.inPort(this.bc);
        const n = (op >> 3) & 7;
        if (n !== 6) this.setR8(n, v);            // ED70 IN (C) sets flags and drops the value
        this.f = (this.f & C) | sz5x3p[v];
        return;
      }
      case 0x41: case 0x49: case 0x51: case 0x59: case 0x61: case 0x69: case 0x71: case 0x79:
        this.outPort(this.bc, this.r8((op >> 3) & 7)); return;
      case 0x42: case 0x52: case 0x62: case 0x72: this.hl = this.sbc16(this.hl, this.rp((op >> 4) & 3)); return;
      case 0x4a: case 0x5a: case 0x6a: case 0x7a: this.hl = this.adc16(this.hl, this.rp((op >> 4) & 3)); return;
      case 0x43: case 0x53: case 0x63: case 0x73: { const a = this.imm16(); const v = this.rp((op >> 4) & 3); this.wr(a, v & 0xff); this.wr(a + 1, v >> 8); m.t += 7; return; }
      case 0x4b: case 0x5b: case 0x6b: case 0x7b: { const a = this.imm16(); m.t += 7; this.setRp((op >> 4) & 3, this.rd16(a)); return; }
      case 0x44: case 0x4c: case 0x54: case 0x5c: case 0x64: case 0x6c: case 0x74: case 0x7c:
        this.neg(); return;
      case 0x45: case 0x4d: case 0x55: case 0x5d: case 0x65: case 0x6d: case 0x75: case 0x7d:
        this.iff1 = this.iff2; m.t += 4; this.pc = this.pop(); m.t += 3; return;
      case 0x46: case 0x4e: case 0x66: case 0x6e: this.im = 0; return;
      case 0x56: case 0x76: this.im = 1; return;
      case 0x5e: case 0x7e: this.im = 2; return;
      case 0x47: m.t += 1; this.i = this.a; this.iff2 = this.iff1; return;
      case 0x4f: m.t += 1; this.r = this.a; this.r7 = this.a & 0x80; return;
      case 0x57: m.t += 1; this.a = this.i; this.f = (this.f & C) | sz5x3p[this.a] | (this.iff2 ? PV : 0); return;
      case 0x5f: m.t += 1; this.a = (this.r & 0x7f) | this.r7; this.f = (this.f & C) | sz5x3p[this.a] | (this.iff2 ? PV : 0); return;
      case 0x67: { const a = this.hl; const lo = this.rd(a); this.rd(a + 1); this.wr(a, ((lo >> 4) & 0x0f) | (this.a << 4)); this.a = (this.a & 0xf0) | (lo & 0x0f); this.f = (this.f & C) | sz5x3p[this.a]; m.t += 11; return; }
      case 0x6f: { const a = this.hl; const lo = this.rd(a); this.rd(a + 1); this.wr(a, ((lo << 4) & 0xf0) | (this.a & 0x0f)); this.a = (this.a & 0xf0) | ((lo >> 4) & 0x0f); this.f = (this.f & C) | sz5x3p[this.a]; m.t += 11; return; }
      case 0xe8: { const d = this.imm8s(); const hl = this.hl; const sp = (this.sp + d) & 0xffff; const r = hl + sp; this.hl = r & 0xffff; this.f = (this.f & (SZ | Z_ | PV)) | ((r >> 8) & (X | Y)) | (((hl & 0x0fff) + (sp & 0x0fff)) > 0x0fff ? H : 0) | (r > 0xffff ? C : 0); m.t += 9; return; }
      case 0xf8: { const d = this.imm8s(); m.t += 6; this.hl = (this.sp + d) & 0xffff; return; }
      case 0xa0: this.blockOp(false, true); return;   // LDI      case 0xa8: this.blockOp(false, false); return;  // LDD
      case 0xb0: this.blockOp(true, true); return;    // LDIR
      case 0xb8: this.blockOp(true, false); return;   // LDDR
      case 0xa1: this.searchOp(false, true); return;  // CPI
      case 0xa9: this.searchOp(false, false); return; // CPD
      case 0xb1: this.searchOp(true, true); return;   // CPIR
      case 0xb9: this.searchOp(true, false); return;  // CPDR
      case 0xa2: this.transferOp(false, true, false); return;     // INI
      case 0xaa: this.transferOp(false, false, false); return;    // IND
      case 0xb2: this.transferOp(true, true, false); return;      // INIR
      case 0xba: this.transferOp(true, false, false); return;     // INDR
      case 0xa3: this.transferOp(false, true, true); return;    // OUTI
      case 0xab: this.transferOp(false, false, true); return;   // OUTD
      case 0xb3: this.transferOp(true, true, true); return;     // OTIR
      case 0xbb: this.transferOp(true, false, true); return;    // OTDR
      default: return;                                        // undocumented ED -> NOP
    }
  }

  blockOp(repeat, inc) {
    const v = this.rd(this.hl);
    this.wr(this.de, v);
    const step = inc ? 1 : -1;
    this.de = (this.de + step) & 0xffff;
    this.hl = (this.hl + step) & 0xffff;
    const bc = (this.bc - 1) & 0xffff;
    this.bc = bc;
    const n = (v + this.a) & 0xff;
    this.f = (this.f & (SZ | Z_ | C)) | (n & X) | ((n & 0x02) ? Y : 0) | (bc ? PV : 0);
    this.m.t += 12;
    if (repeat && bc !== 0) { this.pc = (this.pc - 2) & 0xffff; this.m.t += 9; }
  }

  searchOp(repeat, inc) {
    const v = this.rd(this.hl);
    const r0 = this.a - v;
    const x = r0 & 0xff;
    const hf = (this.a ^ v ^ x) & H;
    const y = (x - (hf ? 1 : 0)) & 0xff;
    const bc = (this.bc - 1) & 0xffff;
    this.bc = bc;
    this.f = (this.f & C) | N | (x === 0 ? Z_ : 0) | (x & SZ) | hf | (y & X) | (y & 0x02 ? Y : 0) | (bc && x !== 0 ? PV : 0);
    this.hl = (this.hl + (inc ? 1 : -1)) & 0xffff;
    this.m.t += 12;
    if (repeat && bc !== 0 && x !== 0) { this.pc = (this.pc - 2) & 0xffff; this.m.t += 10; }
  }

  // INI/IND/INIR/INDR and OUTI/OUTD/OTIR/OTDR share everything but direction.
  transferOp(repeat, inc, isOut) {
    const step = inc ? 1 : -1;
    let v;
    if (isOut) {
      v = this.rd(this.hl);
      this.outPort(this.bc, v);
    } else {
      v = this.inPort(this.bc);
      this.wr(this.hl, v);
    }
    this.hl = (this.hl + step) & 0xffff;
    this.b = (this.b - 1) & 0xff;
    const k = (v + (isOut ? this.c : (this.c + 1) & 0xff)) & 0xff;
    this.f = (this.f & C) | N | (v & SZ) | (this.b === 0 ? Z_ : 0) | (v & X) | (v & Y) |
      ((((v & 0x0f) + (k & 0x0f)) > 0x0f) ? H : 0) | (((k ^ (k - 1)) & 0x04) ? PV : 0);
    this.m.t += 9;
    if (repeat && this.b !== 0) { this.pc = (this.pc - 2) & 0xffff; this.m.t += 10; }
  }

  // ---- DD / FD ----------------------------------------------------------
  execIX(op, which) {
    const m = this.m;
    const getX = () => (which === 2 ? this.ix : this.iy);
    const setX = (v) => { if (which === 2) this.ix = v; else this.iy = v; };
    const disp = () => this.imm8s();
    const ea = () => (getX() + disp()) & 0xffff;
    m.t += 4;

    if (op >= 0x40 && op <= 0x7f) {
      const dst = (op >> 3) & 7, src = op & 7;
      if (src === 6) { const a = ea(); m.t += 9; this.setR8(dst, this.rd(a)); return; }
      if (dst === 6) { const a = ea(); m.t += 9; this.wr(a, this.r8(src)); return; }
      if (dst === 4 && src === 4) { m.t += 4; return; }   // LD XH,XH
      m.t += 4; this.setR8(dst, this.r8(src)); return;
    }
    if (op >= 0x80 && op <= 0xbf) {
      const src = op & 7;
      let v;
      if (src === 6) { const a = ea(); m.t += 8; v = this.rd(a); } else { m.t += 4; v = this.r8(src); }
      this.alu((op >> 3) & 7, v);
      return;
    }

    switch (op) {
      case 0x09: case 0x19: case 0x29: case 0x39: m.t += 4; this.hl = this.add16(this.hl, getX()); return;
      case 0x21: m.t += 7; setX(this.imm16()); return;
      case 0x22: { const a = this.imm16(); m.t += 7; const v = getX(); this.wr(a, v & 0xff); this.wr(a + 1, v >> 8); return; }
      case 0x23: m.t += 6; setX((getX() + 1) & 0xffff); return;
      case 0x24: { const v = getX(); m.t += 4; setX((v & 0xff) | (this.inc8((v >> 8) & 0xff) << 8)); return; }
      case 0x25: { const v = getX(); m.t += 4; setX((v & 0xff) | (this.dec8((v >> 8) & 0xff) << 8)); return; }
      case 0x26: { const n = this.imm8(); m.t += 4; setX((getX() & 0xff) | (n << 8)); return; }
      case 0x2a: { const a = this.imm16(); m.t += 7; setX(this.rd16(a)); return; }
      case 0x2b: m.t += 6; setX((getX() - 1) & 0xffff); return;
      case 0x2c: { const v = getX(); m.t += 4; setX((v & 0xff00) | this.inc8(v & 0xff)); return; }
      case 0x2d: { const v = getX(); m.t += 4; setX((v & 0xff00) | this.dec8(v & 0xff)); return; }
      case 0x2e: { const n = this.imm8(); m.t += 4; setX((getX() & 0xff00) | n); return; }
      case 0x34: { const a = ea(); m.t += 8; this.wr(a, this.inc8(this.rd(a))); return; }
      case 0x35: { const a = ea(); m.t += 8; this.wr(a, this.dec8(this.rd(a))); return; }
      case 0x36: { const a = ea(); const n = this.imm8(); m.t += 8; this.wr(a, n); return; }
      case 0xcb: { const a = ea(); this.execIXCB(a, this.fetchPrefix()); return; }
      case 0xe1: m.t += 6; setX(this.pop()); return;
      case 0xe3: { const a = this.sp; m.t += 4; const v = this.rd16(a); const x = getX(); this.wr(a, x & 0xff); this.wr(a + 1, x >> 8); setX(v); m.t += 7; return; }
      case 0xe5: m.t += 6; this.push(getX()); return;
      case 0xe9: m.t += 4; this.pc = getX(); return;
      case 0xf9: m.t += 6; this.sp = getX(); return;
      case 0x37: m.t += 4; this.f = (this.f & (SZ | Z_ | PV)) | C; return;
      default: this.execMain(op); return;
    }
  }

  execIXCB(addr, op) {
    const m = this.m;
    const n = op & 7;
    m.t += 6;
    if (op < 0x40) {
      const v = this.rd(addr);
      const r = this.shift((op >> 3) & 7, v);
      this.wr(addr, r);
      if (n !== 6) this.setR8(n, r);
      this.f = (this.f & C) | sz5x3p[r];
      return;
    }
    if (op < 0x80) {
      const bit = (op >> 3) & 7;
      const v = this.rd(addr);
      this.f = (this.f & C) | H | (v & SZ) | ((v & (1 << bit)) ? 0 : Z_) | (bit === 7 ? (v & Y) : 0);
      return;
    }
    const bit = (op >> 3) & 7, set = op >= 0xc0;
    const mask = 1 << bit;
    const v = this.rd(addr);
    this.wr(addr, set ? (v | mask) : (v & ~mask));
  }

  // ---- save states ------------------------------------------------------
  getState() {
    return {
      a: this.a, f: this.f, b: this.b, c: this.c, d: this.d, e: this.e, h: this.h, l: this.l,
      a_: this.a_, f_: this.f_, b_: this.b_, c_: this.c_, d_: this.d_, e_: this.e_,
      h_: this.h_, l_: this.l_, ix: this.ix, iy: this.iy, sp: this.sp, pc: this.pc,
      i: this.i, r: this.r, r7: this.r7, iff1: this.iff1, iff2: this.iff2, im: this.im,
      halted: this.halted, afterEi: this.afterEi, nmiQueued: this.nmiQueued, intEi: this.intEi,
    };
  }

  setState(s) {
    for (const k of ['a', 'f', 'b', 'c', 'd', 'e', 'h', 'l', 'a_', 'f_', 'b_', 'c_', 'd_', 'e_',
      'h_', 'l_', 'ix', 'iy', 'sp', 'pc', 'i', 'r', 'r7', 'iff1', 'iff2', 'im',
      'halted', 'afterEi', 'nmiQueued', 'intEi']) this[k] = s[k];
  }
}
