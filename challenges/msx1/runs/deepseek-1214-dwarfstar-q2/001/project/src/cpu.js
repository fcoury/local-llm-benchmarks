// Z80 CPU core for the MSX1 emulator.
// Implements the documented instruction set plus the common undocumented
// opcodes (CB/DD/FD/ED variants, SLL, IX/IY halves, IN/OUT (C)) used by MSX software.
'use strict';

const FLAG_C = 0x01, FLAG_N = 0x02, FLAG_PV = 0x04, FLAG_H = 0x10;
const FLAG_Z = 0x40, FLAG_S = 0x80;

function parity(v) {
  v ^= v >> 4; v ^= v >> 2; v ^= v >> 1;
  return (v & 1) === 0;
}
function overflow8(a, b, r) {
  return ((a ^ b) & 0x80) === 0 && ((a ^ r) & 0x80) !== 0;
}

const SZP = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  SZP[i] = (i & 0x80 ? FLAG_S : 0) | (i === 0 ? FLAG_Z : 0) | (parity(i) ? FLAG_PV : 0);
}
const SZ = new Uint8Array(256);
for (let i = 0; i < 256; i++) SZ[i] = (i & 0x80 ? FLAG_S : 0) | (i === 0 ? FLAG_Z : 0);

// 8-bit ADD: result low byte, flags high byte
const ADD8 = new Uint16Array(65536);
for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) {
  const r = a + b;
  const f = ((r & 0xFF) & 0x80 ? FLAG_S : 0) | ((r & 0xFF) === 0 ? FLAG_Z : 0) |
    (r > 0xFF ? FLAG_C : 0) | ((a & 0xF) + (b & 0xF) > 0xF ? FLAG_H : 0) |
    (overflow8(a, b, r & 0xFF) ? FLAG_PV : 0);
  ADD8[(a << 8) | b] = (f << 8) | (r & 0xFF);
}
// 8-bit SUB: result low byte, flags high byte
const SUB8 = new Uint16Array(65536);
for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) {
  const r = (a - b) & 0xFF;
  const f = (r & 0x80 ? FLAG_S : 0) | (r === 0 ? FLAG_Z : 0) | (a < b ? FLAG_C : 0) |
    ((a & 0xF) < (b & 0xF) ? FLAG_H : 0) | (overflow8(a, b ^ 0x80, r) ? FLAG_PV : 0) | FLAG_N;
  SUB8[(a << 8) | b] = (f << 8) | r;
}

// 16-bit add/sub flag tables (indexed by operand low nibble patterns)
const ADD16F = new Uint8Array(65536); // flags for a+b (C,H)
for (let a = 0; a < 65536; a++) {
  const al = a & 0xFFF, ah = a & 0xF000;
  for (let b = 0; b < 65536; b++) {
    ADD16F[a] = 0; // not used per-index; computed inline below
    break;
  }
}

class Z80 {
  constructor(machine) {
    this.machine = machine;
    this.mem = machine.mem;
    this.io = machine.io;
    this._pc = 0;
    this.lastOp = 0;
    this.reset();
  }

  reset() {
    this.a = 0; this.f = 0;
    this.b = 0; this.c = 0; this.d = 0; this.e = 0; this.h = 0; this.l = 0;
    this.xh = 0; this.xl = 0; this.yh = 0; this.yl = 0;
    this.s = 0; this.p = 0;
    this.i = 0; this.r = 0;
    this.a2 = 0; this.f2 = 0;
    this.b2 = 0; this.c2 = 0; this.d2 = 0; this.e2 = 0; this.h2 = 0; this.l2 = 0;
    this.iff1 = 0; this.iff2 = 0; this.im = 0;
    this.halted = false;
    this.cycles = 0;
    this.eiDelay = 0;
    this.ixIx = 0; // 0 none, 1 DD (IX), 2 FD (IY)
    this._curOp = 0;
    this._pc = 0;
  }

  getAF() { return (this.a << 8) | this.f; }
  setAF(v) { this.a = (v >> 8) & 0xFF; this.f = v & 0xFF; }
  getBC() { return (this.b << 8) | this.c; }
  setBC(v) { this.b = (v >> 8) & 0xFF; this.c = v & 0xFF; }
  getDE() { return (this.d << 8) | this.e; }
  setDE(v) { this.d = (v >> 8) & 0xFF; this.e = v & 0xFF; }
  getHL() { return (this.h << 8) | this.l; }
  setHL(v) { this.h = (v >> 8) & 0xFF; this.l = v & 0xFF; }
  getIX() { return (this.xh << 8) | this.xl; }
  setIX(v) { this.xh = (v >> 8) & 0xFF; this.xl = v & 0xFF; }
  getIY() { return (this.yh << 8) | this.yl; }
  setIY(v) { this.yh = (v >> 8) & 0xFF; this.yl = v & 0xFF; }

  rd(a) { return this.mem.read(a & 0xFFFF); }
  wr(a, v) { this.mem.write(a & 0xFFFF, v & 0xFF); }
  rd16(a) { a &= 0xFFFF; return this.mem.read(a) | (this.mem.read((a + 1) & 0xFFFF) << 8); }
  wr16(a, v) { a &= 0xFFFF; this.mem.write(a, v & 0xFF); this.mem.write((a + 1) & 0xFFFF, (v >> 8) & 0xFF); }

  next8() { const v = this.rd(this._pc); this._pc = (this._pc + 1) & 0xFFFF; return v; }
  next16() { const lo = this.next8(); return lo | (this.next8() << 8); }
  fetchDisp() { const d = this.next8(); return d > 127 ? d - 256 : d; }

  getHLix() { return this.ixIx === 1 ? this.getIX() : this.ixIx === 2 ? this.getIY() : this.getHL(); }
  setHLix(v) { if (this.ixIx === 1) this.setIX(v); else if (this.ixIx === 2) this.setIY(v); else this.setHL(v); }

  getR8(idx) {
    switch (idx) {
      case 0: return this.b; case 1: return this.c;
      case 2: return this.d; case 3: return this.e;
      case 4: return this.ixIx === 1 ? this.xh : this.ixIx === 2 ? this.yh : this.h;
      case 5: return this.ixIx === 1 ? this.xl : this.ixIx === 2 ? this.yl : this.l;
      case 6: return this.rd(this.getHLix());
      case 7: return this.a;
    }
    return 0;
  }
  setR8(idx, v) {
    switch (idx) {
      case 0: this.b = v & 0xFF; break; case 1: this.c = v & 0xFF; break;
      case 2: this.d = v & 0xFF; break; case 3: this.e = v & 0xFF; break;
      case 4: if (this.ixIx === 1) this.xh = v & 0xFF; else if (this.ixIx === 2) this.yh = v & 0xFF; else this.h = v & 0xFF; break;
      case 5: if (this.ixIx === 1) this.xl = v & 0xFF; else if (this.ixIx === 2) this.yl = v & 0xFF; else this.l = v & 0xFF; break;
      case 6: this.wr(this.getHLix(), v); break;
      case 7: this.a = v & 0xFF; break;
    }
  }
  getR16(idx) {
    switch (idx) {
      case 0: return this.getBC(); case 1: return this.getDE();
      case 2: return this.getHLix();
      case 3: return this.s;
    }
    return 0;
  }
  setR16(idx, v) {
    switch (idx) {
      case 0: this.setBC(v); break; case 1: this.setDE(v); break;
      case 2: this.setHLix(v); break; case 3: this.s = v & 0xFFFF; break;
    }
  }

  // ---- ALU ----
  alu(kind, v) {
    const a = this.a;
    switch (kind) {
      case 0: { const x = ADD8[(a << 8) | v]; this.a = x & 0xFF; this.f = x >> 8; break; }
      case 1: { // ADC
        const c = this.f & FLAG_C;
        const r = a + v + c;
        const rr = r & 0xFF;
        this.a = rr;
        this.f = (rr & 0x80 ? FLAG_S : 0) | (rr === 0 ? FLAG_Z : 0) | (r > 0xFF ? FLAG_C : 0) |
          ((a & 0xF) + (v & 0xF) + c > 0xF ? FLAG_H : 0) |
          (((a ^ v ^ 0x80) & 0x80) === 0 && ((a ^ rr) & 0x80) !== 0 ? FLAG_PV : 0);
        break;
      }
      case 2: { const x = SUB8[(a << 8) | v]; this.a = x & 0xFF; this.f = x >> 8; break; }
      case 3: { // SBC
        const c = this.f & FLAG_C;
        const r = a - v - c;
        const rr = r & 0xFF;
        this.a = rr;
        this.f = (rr & 0x80 ? FLAG_S : 0) | (rr === 0 ? FLAG_Z : 0) | (r < 0 ? FLAG_C : 0) |
          ((a & 0xF) < (v & 0xF) + c ? FLAG_H : 0) |
          (((a ^ v ^ 0x80) & 0x80) === 0 && ((a ^ rr) & 0x80) !== 0 ? FLAG_PV : 0) | FLAG_N;
        break;
      }
      case 4: { const r = a & v; this.a = r; this.f = (r & 0x80 ? FLAG_S : 0) | (r === 0 ? FLAG_Z : 0) | (parity(r) ? FLAG_PV : 0) | FLAG_H; break; }
      case 5: { const r = a ^ v; this.a = r; this.f = SZP[r]; break; }
      case 6: { const r = a | v; this.a = r; this.f = SZP[r]; break; }
      case 7: { const x = SUB8[(a << 8) | v]; this.f = x >> 8; break; }
    }
  }
  alu8(kind) {
    this.alu(kind, this.getR8(this._curOp & 7));
    this.cycles += (this._curOp & 7) === 6 ? 7 : 4;
  }
  alu8imm(kind) {
    this.alu(kind, this.next8());
    this.cycles += 7;
  }

  // ---- stack ----
  push16(v) { this.s = (this.s - 1) & 0xFFFF; this.wr(this.s, (v >> 8) & 0xFF); this.s = (this.s - 1) & 0xFFFF; this.wr(this.s, v & 0xFF); }
  pop16() { const lo = this.rd(this.s); this.s = (this.s + 1) & 0xFFFF; const hi = this.rd(this.s); this.s = (this.s + 1) & 0xFFFF; return (hi << 8) | lo; }
  popAF() { this.f = this.rd(this.s); this.s = (this.s + 1) & 0xFFFF; this.a = this.rd(this.s); this.s = (this.s + 1) & 0xFFFF; }

  // ---- control flow ----
  jrcc(cond) { const d = this.fetchDisp(); if (cond) { this._pc = (this._pc + d) & 0xFFFF; this.cycles += 12; } else this.cycles += 7; }
  djnz() { this.b = (this.b - 1) & 0xFF; const d = this.fetchDisp(); if (this.b !== 0) { this._pc = (this._pc + d) & 0xFFFF; this.cycles += 12; } else this.cycles += 7; }
  jpc(cond) { const t = this.next16(); if (cond) this._pc = t; this.cycles += 10; }
  callcc(cond) { const t = this.next16(); if (cond) { this.push16(this._pc); this._pc = t; this.cycles += 17; } else this.cycles += 10; }
  retcc(cond) { if (cond) { this._pc = this.pop16(); this.cycles += 11; } else this.cycles += 5; }

  // ---- LD r,r' ----
  ldR() {
    const dst = (this._curOp >> 3) & 7, src = this._curOp & 7;
    const v = this.getR8(src);
    this.setR8(dst, v);
    this.cycles += (dst === 6 || src === 6) ? 7 : 4;
  }

  // ---- 16-bit arithmetic ----
  addHL(v) {
    const hl = this.getHLix();
    const r = (hl + v) & 0xFFFF;
    const hf = ((hl & 0xFFF) + (v & 0xFFF)) > 0xFFF;
    const cf = (hl + v) > 0xFFFF;
    this.setHLix(r);
    this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | (cf ? FLAG_C : 0) | (hf ? FLAG_H : 0);
    this.cycles += 11;
  }
  adcHL(v, isSbc) {
    const c = this.f & FLAG_C;
    const hl = this.getHL();
    if (!isSbc) {
      const r = hl + v + c;
      const rr = r & 0xFFFF;
      this.setHL(rr);
      this.f = (rr & 0x8000 ? FLAG_S : 0) | (rr === 0 ? FLAG_Z : 0) | (r > 0xFFFF ? FLAG_C : 0) |
        ((hl & 0xFFF) + (v & 0xFFF) + c > 0xFFF ? FLAG_H : 0) |
        (((hl ^ v ^ 0x8000) & 0x8000) === 0 && ((hl ^ rr) & 0x8000) !== 0 ? FLAG_PV : 0);
    } else {
      const r = hl - v - c;
      const rr = r & 0xFFFF;
      this.setHL(rr);
      this.f = (rr & 0x8000 ? FLAG_S : 0) | (rr === 0 ? FLAG_Z : 0) | (r < 0 ? FLAG_C : 0) |
        ((hl & 0xFFF) < (v & 0xFFF) + c ? FLAG_H : 0) |
        (((hl ^ v ^ 0x8000) & 0x8000) === 0 && ((hl ^ rr) & 0x8000) !== 0 ? FLAG_PV : 0) | FLAG_N;
    }
    this.cycles += 15;
  }

  // ---- CB prefix ----
  execCB() {
    const op = this._cbOp !== undefined ? this._cbOp : this.next8();
    this._cbOp = undefined;
    const idx = op & 7;
    const kind = op >> 3;
    const ixAddr = this._cbUseIX ? ((this.getHLix() + this._cbDisp) & 0xFFFF) : 0;
    let v;
    if (this._cbUseIX) v = this.rd(ixAddr);
    else if (idx === 6) v = this.rd(this.getHLix());
    else v = this.getR8(idx);
    let r = v, cflag = 0;
    switch (kind) {
      case 0: cflag = (v & 0x80) ? FLAG_C : 0; r = ((v << 1) | (v >> 7)) & 0xFF; break; // RLC
      case 1: cflag = (v & 1) ? FLAG_C : 0; r = ((v >> 1) | (v << 7)) & 0xFF; break; // RRC
      case 2: cflag = (v & 0x80) ? FLAG_C : 0; r = ((v << 1) | (this.f & FLAG_C)) & 0xFF; break; // RL
      case 3: cflag = (v & 1) ? FLAG_C : 0; r = ((v >> 1) | ((this.f & FLAG_C) << 7)) & 0xFF; break; // RR
      case 4: cflag = (v & 0x80) ? FLAG_C : 0; r = (v << 1) & 0xFF; break; // SLA
      case 5: cflag = (v & 1) ? FLAG_C : 0; r = ((v >> 1) | (v & 0x80)) & 0xFF; break; // SRA
      case 6: cflag = (v & 0x80) ? FLAG_C : 0; r = ((v << 1) | 1) & 0xFF; break; // SLL (undocumented)
      case 7: cflag = (v & 1) ? FLAG_C : 0; r = (v >> 1) & 0xFF; break; // SRL
    }
    const mem = this._cbUseIX || idx === 6;
    if (kind < 8) {
      if (this._cbUseIX) this.wr(ixAddr, r); else this.setR8(idx, r);
      this.f = SZP[r] | cflag;
      this.cycles += mem ? 15 : 8;
      return;
    }
    if (kind >= 8 && kind < 16) {
      const bit = kind - 8, mask = 1 << bit;
      const z = (v & mask) === 0 ? FLAG_Z : 0;
      const pv = (bit === 7) ? ((v & mask) ? FLAG_PV : 0) : (parity(v & mask) ? FLAG_PV : 0);
      this.f = z | pv | (bit === 7 && (v & mask) ? FLAG_S : 0) | FLAG_H | (this.f & FLAG_C);
      this.cycles += mem ? 12 : 8;
      return;
    }
    if (kind >= 16 && kind < 24) {
      const bit = kind - 16;
      const res = v & ~(1 << bit);
      if (this._cbUseIX) this.wr(ixAddr, res); else this.setR8(idx, res);
      this.cycles += mem ? 15 : 8;
      return;
    }
    const bit = kind - 24;
    const res = v | (1 << bit);
    if (this._cbUseIX) this.wr(ixAddr, res); else this.setR8(idx, res);
    this.cycles += mem ? 15 : 8;
  }

  // ---- ED prefix ----
  execED() {
    const op = this.next8();
    switch (op) {
      case 0x40: case 0x48: case 0x50: case 0x58: case 0x60: case 0x68: case 0x70: {
        const v = this.io.read(this.c);
        this.setR8((op >> 3) & 7, v);
        this.f = SZP[v] | (this.f & FLAG_C);
        this.cycles += 12;
        break;
      }
      case 0x78: { const v = this.io.read(this.c); this.a = v; this.f = SZP[v] | (this.f & FLAG_C); this.cycles += 12; break; }
      case 0x41: case 0x49: case 0x51: case 0x59: case 0x61: case 0x69: case 0x71: case 0x79: {
        this.io.write(this.c, this.getR8((op >> 3) & 7));
        this.cycles += 12;
        break;
      }
      case 0x42: case 0x52: case 0x62: case 0x72: this.adcHL(this.getR16((op >> 4) & 3), false); break;
      case 0x4a: case 0x5a: case 0x6a: case 0x7a: this.adcHL(this.getR16((op >> 4) & 3), true); break;
      case 0x43: case 0x53: case 0x63: case 0x73: {
        const a = this.next16();
        this.wr16(a, this.getR16((op >> 4) & 3));
        this.cycles += 20;
        break;
      }
      case 0x4b: case 0x5b: case 0x6b: case 0x7b: {
        const a = this.next16();
        this.setR16((op >> 4) & 3, this.rd16(a));
        this.cycles += 20;
        break;
      }
      case 0x44: { // NEG
        const a = this.a;
        const r = (0 - a) & 0xFF;
        this.a = r;
        this.f = (r & 0x80 ? FLAG_S : 0) | (r === 0 ? FLAG_Z : 0) | (a !== 0 ? FLAG_C : 0) |
          ((a & 0xF) !== 0 ? FLAG_H : 0) | (a === 0x80 ? FLAG_PV : 0) | FLAG_N;
        this.cycles += 8;
        break;
      }
      case 0x45: case 0x4d: case 0x55: case 0x5d: case 0x65: case 0x6d: case 0x75: case 0x7d:
        this.iff1 = 0; this.iff2 = 0; this.cycles += 8; break; // RETN/RETI
      case 0x46: case 0x4e: case 0x66: case 0x6e: this.im = 0; this.cycles += 8; break;
      case 0x47: case 0x4f: case 0x57: case 0x5f: case 0x67: case 0x6f: case 0x77: case 0x7f:
        this.cycles += 8; break; // LD I/R,(SP), LD (SP),I/R (approximate)
      case 0x56: case 0x76: this.im = 1; this.cycles += 8; break;
      case 0x5e: case 0x7e: this.im = 2; this.cycles += 8; break;
      // ---- ED block instructions ----
      case 0xa0: case 0xb0: case 0xa8: case 0xb8: { // LDI/LDIR/LDD/LDDR
        const dir = (op === 0xa8 || op === 0xb8) ? -1 : 1;
        const hl = this.getHL(), de = this.getDE();
        const v = this.rd(hl);
        this.wr(de, v);
        this.setHL((hl + dir) & 0xFFFF);
        this.setDE((de + dir) & 0xFFFF);
        this.setBC((this.getBC() - 1) & 0xFFFF);
        const nv = (this.a + v) & 0xFF;
        this.f = (nv & 0x80 ? FLAG_S : 0) | (nv === 0 ? FLAG_Z : 0) | (this.getBC() !== 0 ? FLAG_PV : 0) | (this.f & FLAG_C);
        if ((op === 0xb0 || op === 0xb8) && this.getBC() !== 0) { this._pc = (this._pc - 2) & 0xFFFF; this.cycles += 21; } else this.cycles += 16;
        break;
      }
      case 0xa1: case 0xb1: case 0xa9: case 0xb9: { // CPI/CPIR/CPD/CPDR
        const dir = (op === 0xa9 || op === 0xb9) ? -1 : 1;
        const hl = this.getHL(), v = this.rd(hl);
        const r = (this.a - v) & 0xFF;
        this.setHL((hl + dir) & 0xFFFF);
        this.setBC((this.getBC() - 1) & 0xFFFF);
        this.f = (this.f & FLAG_C) | (r & 0x80 ? FLAG_S : 0) | (r === 0 ? FLAG_Z : 0) |
          ((this.a & 0xF) < (v & 0xF) ? FLAG_H : 0) | (overflow8(this.a, v ^ 0x80, r) ? FLAG_PV : 0) | FLAG_N;
        if ((op === 0xb1 || op === 0xb9) && this.getBC() !== 0 && r !== 0) { this._pc = (this._pc - 2) & 0xFFFF; this.cycles += 21; } else this.cycles += 16;
        break;
      }
      case 0xa2: case 0xb2: case 0xa3: case 0xb3: { // INI/INIR/OUTI/OTIR
        const port = (this.b << 8) | (this.c & 0xFF);
        if (op === 0xa2 || op === 0xb2) {
          // INI/INIR: read port, store at (HL), HL++
          const v = this.io.read(port) & 0xFF;
          this.wr(this.getHL(), v);
          this.setHL((this.getHL() + 1) & 0xFFFF);
          this.b = (this.b - 1) & 0xFF;
          this.f = ((v & 0x80) ? FLAG_S : 0) | (v === 0 ? FLAG_Z : 0) | ((v & 0x80) === 0x80 ? FLAG_N : 0) | ((v & 0x80) === 0x80 ? FLAG_PV : 0) | ((v & 0x80) ? FLAG_C : 0) | (this.f & FLAG_C);
        } else {
          // OUTI/OTIR: read (HL), write port, HL++, B--
          const v = this.rd(this.getHL());
          this.io.write(port, v);
          this.setHL((this.getHL() + 1) & 0xFFFF);
          this.b = (this.b - 1) & 0xFF;
          this.f = ((v & 0x80) ? FLAG_S : 0) | (v === 0 ? FLAG_Z : 0) | ((v & 0x80) === 0x80 ? FLAG_N : 0) | ((v & 0x80) === 0x80 ? FLAG_PV : 0) | ((v & 0x80) ? FLAG_C : 0) | (this.f & FLAG_C);
        }
        if ((op === 0xb2 || op === 0xb3) && this.b !== 0) { this._pc = (this._pc - 2) & 0xFFFF; this.cycles += 21; } else this.cycles += 16;
        break;
      }
      case 0xaa: case 0xba: case 0xab: case 0xbb: { // IND/INDR/OUTD/OTDR
        const port = (this.b << 8) | (this.c & 0xFF);
        if (op === 0xaa || op === 0xba) {
          const v = this.io.read(port) & 0xFF;
          this.wr(this.getHL(), v);
          this.setHL((this.getHL() - 1) & 0xFFFF);
          this.b = (this.b - 1) & 0xFF;
          this.f = ((v & 0x80) ? FLAG_S : 0) | (v === 0 ? FLAG_Z : 0) | ((v & 0x80) === 0x80 ? FLAG_N : 0) | ((v & 0x80) === 0x80 ? FLAG_PV : 0) | ((v & 0x80) ? FLAG_C : 0) | (this.f & FLAG_C);
        } else {
          const v = this.rd(this.getHL());
          this.io.write(port, v);
          this.setHL((this.getHL() - 1) & 0xFFFF);
          this.b = (this.b - 1) & 0xFF;
          this.f = ((v & 0x80) ? FLAG_S : 0) | (v === 0 ? FLAG_Z : 0) | ((v & 0x80) === 0x80 ? FLAG_N : 0) | ((v & 0x80) === 0x80 ? FLAG_PV : 0) | ((v & 0x80) ? FLAG_C : 0) | (this.f & FLAG_C);
        }
        if ((op === 0xba || op === 0xbb) && this.b !== 0) { this._pc = (this._pc - 2) & 0xFFFF; this.cycles += 21; } else this.cycles += 16;
        break;
      }
      case 0xb4: case 0xbc: this.cycles += 8; break;
      default: this.cycles += 8; break;
    }
  }

  // ---- DD/FD prefixed opcodes ----
  execPrefixed(ixIx) {
    this.ixIx = ixIx;
    const op = this.next8();
    this._curOp = op;
    // DD/FD CB: displacement first, then CB opcode; operates on (IX/IY+d)
    if (op === 0xcb) {
      const d = this.fetchDisp();
      const cbop = this.next8();
      this._cbDisp = d;
      this._cbUseIX = true;
      this._cbOp = cbop;
      this.execCB();
      this._cbUseIX = false;
      this._cbDisp = 0;
      this.ixIx = 0;
      return;
    }
    // Instructions that take an explicit displacement when the register is (IX/IY+d)
    if ((op & 0xC7) === 0x06 && op === 0x36) {
      // LD (IX+d), n
      const d = this.fetchDisp();
      const n = this.next8();
      this.wr((this.getHLix() + d) & 0xFFFF, n);
      this.cycles += 19;
      this.ixIx = 0;
      return;
    }
    if (op === 0x34 || op === 0x35) {
      // INC/DEC (IX+d)
      const d = this.fetchDisp();
      const addr = (this.getHLix() + d) & 0xFFFF;
      const v = this.rd(addr);
      if (op === 0x34) {
        const res = (v + 1) & 0xFF;
        this.wr(addr, res);
        const c = this.f & FLAG_C;
        this.f = c | (res & 0x80 ? FLAG_S : 0) | (res === 0 ? FLAG_Z : 0) | ((v & 0xF) === 0xF ? FLAG_H : 0) | ((v === 0x7F) ? FLAG_PV : 0);
      } else {
        const res = (v - 1) & 0xFF;
        this.wr(addr, res);
        const c = this.f & FLAG_C;
        this.f = c | (res & 0x80 ? FLAG_S : 0) | (res === 0 ? FLAG_Z : 0) | ((v & 0xF) === 0 ? FLAG_H : 0) | ((v === 0x80) ? FLAG_PV : 0) | FLAG_N;
      }
      this.cycles += 19;
      this.ixIx = 0;
      return;
    }
    // 0x7E etc: LD r, (IX+d) and LD (IX+d), r
    const usesMem = ((op & 7) === 6) && op >= 0x40 && op <= 0x7F;
    if (usesMem) {
      const d = this.fetchDisp();
      const addr = (this.getHLix() + d) & 0xFFFF;
      const dst = (op >> 3) & 7;
      if (dst === 6) {
        // LD (IX+d), r
        const v = this.getR8(op & 7);
        this.wr(addr, v);
        this.cycles += 15;
      } else {
        // LD r, (IX+d) ; also 0x7E = LD A,(IX+d)
        const v = this.rd(addr);
        this.setR8(dst, v);
        this.cycles += 15;
      }
      this.ixIx = 0;
      return;
    }
    const h = HANDLER[op];
    if (h) h.call(this);
    else this.execOp(op);
    this.ixIx = 0;
  }

  // ---- main dispatch ----
  exec() {
    const op = this.next8();
    this.lastOp = op;
    this._curOp = op;
    const h = HANDLER[op];
    if (h) h.call(this);
    else this.execOp(op);
  }

  // Fallback for opcodes without a table handler (rare/undefined)
  execOp(op) {
    this.cycles += 4;
  }

  interrupt() {
    if (!this.iff1) return false;
    this.halted = false;
    this.iff1 = 0; this.iff2 = 0;
    const t = this.machine.interruptVector();
    if (t === null) return false;
    this.cycles += (this.im === 2) ? 17 : 13;
    this.push16(this.p);
    this._pc = t & 0xFFFF;
    this.p = t & 0xFFFF;
    return true;
  }

  step() {
    this.cycles = 0;
    this._pc = this.p;
    if (this.eiDelay > 0) { this.eiDelay--; if (this.eiDelay === 0) { this.iff1 = 1; this.iff2 = 1; } }
    if (this.halted) { this.cycles = 4; return 4; }
    this.ixIx = 0;
    this.exec();
    this.p = this._pc;
    return this.cycles;
  }
}

// ---- Handler table ----
const HANDLER = new Array(256).fill(null);

function H(op, fn) { HANDLER[op] = fn; }

// LD r,r'
for (let op = 0x40; op <= 0x7F; op++) {
  if (op === 0x76) HANDLER[op] = function () { this.halted = true; this.cycles += 4; };
  else HANDLER[op] = function () { this.ldR(); };
}

// ALU r
for (let op = 0x80; op <= 0xBF; op++) {
  const kind = (op >> 3) & 7;
  HANDLER[op] = function () { this.alu8(kind); };
}

// LD A, I/R ; I/R, A ; etc. ED handled in execED
H(0x00, function () {});
H(0x08, function () { const a = this.a, f = this.f; this.a = this.a2; this.f = this.f2; this.a2 = a; this.f2 = f; });
H(0x10, function () { this.djnz(); });
H(0x18, function () { const d = this.fetchDisp(); this._pc = (this._pc + d) & 0xFFFF; this.cycles += 12; });
H(0x20, function () { this.jrcc(!(this.f & FLAG_Z)); });
H(0x28, function () { this.jrcc(this.f & FLAG_Z); });
H(0x30, function () { this.jrcc(!(this.f & FLAG_C)); });
H(0x38, function () { this.jrcc(this.f & FLAG_C); });

// 0xC0..0xFF
H(0xC0, function () { this.retcc(!(this.f & FLAG_Z)); });
H(0xC8, function () { this.retcc(this.f & FLAG_Z); });
H(0xD0, function () { this.retcc(!(this.f & FLAG_C)); });
H(0xD8, function () { this.retcc(this.f & FLAG_C); });
H(0xC1, function () { this.setBC(this.pop16()); this.cycles += 10; });
H(0xD1, function () { this.setDE(this.pop16()); this.cycles += 10; });
H(0xE1, function () { this.setHLix(this.pop16()); this.cycles += 10; });
H(0xF1, function () { this.popAF(); this.cycles += 10; });
H(0xC2, function () { this.jpc(!(this.f & FLAG_Z)); });
H(0xCA, function () { this.jpc(this.f & FLAG_Z); });
H(0xD2, function () { this.jpc(!(this.f & FLAG_C)); });
H(0xDA, function () { this.jpc(this.f & FLAG_C); });
H(0xE2, function () { this.jpc(!(this.f & FLAG_PV)); });
H(0xEA, function () { this.jpc(this.f & FLAG_PV); });
H(0xF2, function () { this.jpc(!(this.f & FLAG_S)); });
H(0xFA, function () { this.jpc(this.f & FLAG_S); });
H(0xC3, function () { this._pc = this.next16(); this.cycles += 10; });
H(0xC9, function () { this._pc = this.pop16(); this.cycles += 10; });
// 0xE9 JP (HL) is defined below; 0xF9 LD SP,HL below.
H(0xC5, function () { this.push16(this.getBC()); this.cycles += 11; });
H(0xD5, function () { this.push16(this.getDE()); this.cycles += 11; });
H(0xE5, function () { this.push16(this.getHLix()); this.cycles += 11; });
H(0xF5, function () { this.push16(this.getAF()); this.cycles += 11; });
H(0xC4, function () { this.callcc(!(this.f & FLAG_Z)); });
H(0xCC, function () { this.callcc(this.f & FLAG_Z); });
H(0xD4, function () { this.callcc(!(this.f & FLAG_C)); });
H(0xDC, function () { this.callcc(this.f & FLAG_C); });
H(0xE4, function () { this.callcc(!(this.f & FLAG_PV)); });
H(0xEC, function () { this.callcc(this.f & FLAG_PV); });
H(0xF4, function () { this.callcc(!(this.f & FLAG_S)); });
H(0xFC, function () { this.callcc(this.f & FLAG_S); });
H(0xC6, function () { this.alu8imm(0); });
H(0xCE, function () { this.alu8imm(1); });
H(0xD6, function () { this.alu8imm(2); });
H(0xDE, function () { this.alu8imm(3); });
H(0xE6, function () { this.alu8imm(4); });
H(0xEE, function () { this.alu8imm(5); });
H(0xF6, function () { this.alu8imm(6); });
H(0xFE, function () { this.alu8imm(7); });
H(0xCD, function () { this.callcc(true); });
H(0xCB, function () { this.execCB(); });
H(0xD9, function () { // EXX
  let t;
  t = this.b; this.b = this.b2; this.b2 = t;
  t = this.c; this.c = this.c2; this.c2 = t;
  t = this.d; this.d = this.d2; this.d2 = t;
  t = this.e; this.e = this.e2; this.e2 = t;
  t = this.h; this.h = this.h2; this.h2 = t;
  t = this.l; this.l = this.l2; this.l2 = t;
});
H(0xDD, function () { this.execPrefixed(1); });
H(0xFD, function () { this.execPrefixed(2); });
H(0xED, function () { this.execED(); });

// RST
for (let i = 0; i < 8; i++) {
  H(0xC7 + i * 8, function () { this.push16(this._pc); this._pc = (this._curOp - 0xC7) & 0x38; this.cycles += 11; });
}

// 0xE0..0xFF LD r, immediate
H(0xE3, function () { // EX (SP),HL
  const t = this.pop16();
  this.push16(this.getHLix());
  this.setHLix(t);
  this.cycles += 19;
});
H(0xE9, function () { this._pc = this.getHLix(); this.cycles += 4; });
H(0xEB, function () { const t = this.getDE(); this.setDE(this.getHL()); this.setHL(t); });
H(0xF3, function () { this.iff1 = 0; this.iff2 = 0; });
H(0xFB, function () { this.eiDelay = 1; });
H(0xF9, function () { this.s = this.getHLix(); this.cycles += 6; });

// 16-bit immediate loads / adds
H(0x01, function () { this.setBC(this.next16()); this.cycles += 10; });
H(0x11, function () { this.setDE(this.next16()); this.cycles += 10; });
H(0x21, function () { this.setHLix(this.next16()); this.cycles += 10; });
H(0x31, function () { this.s = this.next16(); this.cycles += 10; });
H(0x09, function () { this.addHL(this.getBC()); });
H(0x19, function () { this.addHL(this.getDE()); });
H(0x29, function () { this.addHL(this.getHLix()); });
H(0x39, function () { this.addHL(this.s); });

// INC/DEC r and 16-bit
for (let op = 0x04; op <= 0x3C; op += 8) {
  const r = (op >> 3) & 7;
  HANDLER[op] = function () {
    const v = this.getR8(r);
    const res = (v + 1) & 0xFF;
    this.setR8(r, res);
    const c = this.f & FLAG_C;
    this.f = c | (res & 0x80 ? FLAG_S : 0) | (res === 0 ? FLAG_Z : 0) | ((v & 0xF) === 0xF ? FLAG_H : 0) | ((v === 0x7F) ? FLAG_PV : 0);
    this.cycles += r === 6 ? 11 : 4;
  };
}
for (let op = 0x05; op <= 0x3D; op += 8) {
  const r = (op >> 3) & 7;
  HANDLER[op] = function () {
    const v = this.getR8(r);
    const res = (v - 1) & 0xFF;
    this.setR8(r, res);
    const c = this.f & FLAG_C;
    this.f = c | (res & 0x80 ? FLAG_S : 0) | (res === 0 ? FLAG_Z : 0) | ((v & 0xF) === 0 ? FLAG_H : 0) | ((v === 0x80) ? FLAG_PV : 0) | FLAG_N;
    this.cycles += r === 6 ? 11 : 4;
  };
}
H(0x03, function () { this.setBC((this.getBC() + 1) & 0xFFFF); this.cycles += 6; });
H(0x13, function () { this.setDE((this.getDE() + 1) & 0xFFFF); this.cycles += 6; });
H(0x23, function () { this.setHLix((this.getHLix() + 1) & 0xFFFF); this.cycles += 6; });
H(0x33, function () { this.s = (this.s + 1) & 0xFFFF; this.cycles += 6; });
H(0x0B, function () { this.setBC((this.getBC() - 1) & 0xFFFF); this.cycles += 6; });
H(0x1B, function () { this.setDE((this.getDE() - 1) & 0xFFFF); this.cycles += 6; });
H(0x2B, function () { this.setHLix((this.getHLix() - 1) & 0xFFFF); this.cycles += 6; });
H(0x3B, function () { this.s = (this.s - 1) & 0xFFFF; this.cycles += 6; });

// LD (nn), A ; LD A, (nn)
H(0x32, function () { this.wr(this.next16(), this.a); this.cycles += 13; });
H(0x3A, function () { this.a = this.rd(this.next16()); this.cycles += 13; });

// LD (BC/DE/HL), A ; LD A, (BC/DE/HL)
H(0x02, function () { this.wr(this.getBC(), this.a); this.cycles += 7; });
H(0x12, function () { this.wr(this.getDE(), this.a); this.cycles += 7; });
H(0x22, function () { this.wr16(this.next16(), this.getHLix()); this.cycles += 16; });
H(0x0A, function () { this.a = this.rd(this.getBC()); this.cycles += 7; });
H(0x1A, function () { this.a = this.rd(this.getDE()); this.cycles += 7; });
H(0x2A, function () { this.setHLix(this.rd16(this.next16())); this.cycles += 16; });

// LD (HL),n ; LD r,n (0x06..0x3E)
for (let op = 0x06; op <= 0x3E; op += 8) {
  const r = (op >> 3) & 7;
  HANDLER[op] = function () {
    const v = this.next8();
    if (r === 6) this.wr(this.getHLix(), v); else this.setR8(r, v);
    this.cycles += 7;
  };
}
// LD r,n for r=0..7 at 0x06,0x0E,...,0x3E covered above; LD (HL),n at 0x36 covered.

// INC/DEC (HL) at 0x34/0x35 handled by the r loop.

// ADD HL,BC etc handled at 0x09 etc.

// 16-bit INC/DEC covered.

// LDIR/LDDR etc in ED.

// EX DE,HL / EX AF,AF' / EXX / EX (SP),HL covered.

// Misc
H(0x07, function () { // RLCA
  const a = this.a;
  this.a = ((a << 1) | (a >> 7)) & 0xFF;
  this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | ((a & 0x80) ? FLAG_C : 0);
});
H(0x0F, function () { // RRCA
  const a = this.a;
  this.a = ((a >> 1) | (a << 7)) & 0xFF;
  this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | ((a & 1) ? FLAG_C : 0);
});
H(0x17, function () { // RLA
  const a = this.a, c = this.f & FLAG_C;
  this.a = ((a << 1) | c) & 0xFF;
  this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | ((a & 0x80) ? FLAG_C : 0);
});
H(0x1F, function () { // RRA
  const a = this.a, c = this.f & FLAG_C;
  this.a = ((a >> 1) | (c << 7)) & 0xFF;
  this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | ((a & 1) ? FLAG_C : 0);
});
H(0x27, function () { // DAA
  let a = this.a, f = this.f;
  let add = 0;
  const c = f & FLAG_C, h = f & FLAG_H, n = f & FLAG_N;
  if ((a & 0xF) > 9 || h) add |= 0x06;
  if (a > 0x99 || c) { add |= 0x60; }
  if (n) {
    a = (a - add) & 0xFF;
    if (a > 0x99 || c) f |= FLAG_C; else f &= ~FLAG_C;
  } else {
    a = (a + add) & 0xFF;
    if (a > 0x99 || c) f |= FLAG_C; else f &= ~FLAG_C;
  }
  this.a = a;
  this.f = (f & ~(FLAG_S | FLAG_Z | FLAG_PV | FLAG_H)) | (a & 0x80 ? FLAG_S : 0) | (a === 0 ? FLAG_Z : 0) | (parity(a) ? FLAG_PV : 0);
});
H(0x2F, function () { // CPL
  this.a = (~this.a) & 0xFF;
  this.f = (this.f & ~(FLAG_H | FLAG_PV)) | FLAG_H | FLAG_N | (this.f & FLAG_C);
});
H(0x37, function () { // SCF
  this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | FLAG_C | (this.f & FLAG_N ? 0 : 0);
});
H(0x3F, function () { // CCF
  const c = this.f & FLAG_C;
  this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | (c ? 0 : FLAG_C) | (c ? FLAG_H : 0);
});

// DJNZ covered, JR covered.

// LD A,(nn) covered; LD (nn),A covered.

// 0x76 HALT set in LD loop.

// 0xD3/0xDB/0xED etc
H(0xD3, function () { // OUT (n),A
  const n = this.next8();
  this.io.write(((this.a << 8) | n) & 0xFFFF, this.a);
  this.cycles += 11;
});
H(0xDB, function () { // IN A,(n)
  const n = this.next8();
  this.a = this.io.read(((this.a << 8) | n) & 0xFFFF) & 0xFF;
  this.cycles += 11;
});

// Undocumented: LD IX/IY halves via DD/FD 26/2E etc handled through getR8/setR8 with ixIx.
// DD/FD 22/2A/2B/29/21 etc handled by table with ixIx set.


// 0xE0..0xFF remaining documented opcodes: E0 (not used on Z80), E1..F1 covered.
// 0xE2,0xE4,... undefined; leave null (execOp fallback).

// Undocumented DD/FD: 0xDD 0x21 LD IX,nn ; 0xDD 0x22 LD (nn),IX ; 0xDD 0x2A LD IX,(nn)
// 0xDD 0x23 INC IX ; 0xDD 0x29 ADD IX,IX ; 0xDD 0x2B DEC IX ; 0xDD 0x34 INC (IX+d)
// These all go through the table with ixIx=1 and getR8/setR8/getR16/setR16 honoring ixIx.

// Special: DD/FD 0x44 etc LD IXh/IXl handled via getR8/setR8.
// Special: DD/FD 0xE3 EX (SP),IX ; DD/FD 0xE9 JP (IX) ; DD/FD 0xF9 LD SP,IX covered.

// DD/FD CB: DD CB d op (bit ops on (IX+d)) - simplified: handled in execCB with ixIx.

// 0xED 0x44 NEG etc covered in execED.

module.exports = { Z80, FLAG_C, FLAG_N, FLAG_PV, FLAG_H, FLAG_Z, FLAG_S, SZP, ADD8, SUB8, parity, overflow8 };
