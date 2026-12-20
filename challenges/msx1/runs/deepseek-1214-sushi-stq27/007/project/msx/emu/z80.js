// Z80 CPU core for the MSX1 emulator.
// Decode tables with per-instruction T-state accounting. Indexed forms (DD/FD)
// reuse the base handlers with a prefix slot held in cpu.pfx (0=HL,1=IX,2=IY),
// and the signed displacement byte in cpu.disp.
'use strict';

const FLAG_C = 0x01, FLAG_N = 0x02, FLAG_P = 0x04, FLAG_V = 0x04, FLAG_X = 0x08,
  FLAG_H = 0x10, FLAG_Y = 0x20, FLAG_Z = 0x40, FLAG_S = 0x80;

const PARITY = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let x = i, p = 0;
  while (x) { p ^= x & 1; x >>= 1; }
  PARITY[i] = p ? 0 : FLAG_P;
}
const SZ5 = new Uint8Array(256);
for (let i = 0; i < 256; i++) SZ5[i] = (i & 0x80) | (i === 0 ? FLAG_Z : 0) | PARITY[i] | (i & 0x28);

class Z80 {
  constructor() {
    this.a = 0; this.f = 0;
    this.b = 0; this.c = 0; this.d = 0; this.e = 0;
    this.h = 0; this.l = 0;
    this.ixh = 0; this.ixl = 0; this.iyh = 0; this.iyl = 0;
    this.sp = 0; this.pc = 0;
    this.i = 0; this.r = 0;
    this.iff1 = 0; this.iff2 = 0;
    this.im = 0;
    this.ei = 0;
    this.halt = 0;
    this.t = 0;
    this.disp = 0;
    this.pfx = 0;
    this.pfxMem = false;
    this.exaf = 0; this.exbc = 0; this.exde = 0; this.exhl = 0;
    this.rd = function () { return 0xff; };
    this.wr = function () {};
    this.ioRd = function () { return 0xff; };
    this.ioWr = function () {};
    this.mem = null;
  }

  rd8(addr) { addr &= 0xffff; return this.mem !== null ? this.mem[addr] : this.rd(addr); }
  rd16(addr) { return this.rd8(addr) | (this.rd8((addr + 1) & 0xffff) << 8); }
  wr8(addr, v) { addr &= 0xffff; v &= 0xff; if (this.mem !== null) this.mem[addr] = v; else this.wr(addr, v); }
  wr16(addr, v) { this.wr8(addr, v & 0xff); this.wr8((addr + 1) & 0xffff, (v >> 8) & 0xff); }
  fetch() { const v = this.rd8(this.pc); this.pc = (this.pc + 1) & 0xffff; return v; }
  fetch16() { const lo = this.fetch(); return lo | (this.fetch() << 8); }
  push(v) {
    this.sp = (this.sp - 1) & 0xffff; this.wr8(this.sp, (v >> 8) & 0xff);
    this.sp = (this.sp - 1) & 0xffff; this.wr8(this.sp, v & 0xff);
  }
  pop() {
    const lo = this.rd8(this.sp); this.sp = (this.sp + 1) & 0xffff;
    const hi = this.rd8(this.sp); this.sp = (this.sp + 1) & 0xffff;
    return lo | (hi << 8);
  }

  getHL() { return (this.h << 8) | this.l; }
  setHL(v) { this.h = (v >> 8) & 0xff; this.l = v & 0xff; }
  getBC() { return (this.b << 8) | this.c; }
  setBC(v) { this.b = (v >> 8) & 0xff; this.c = v & 0xff; }
  getDE() { return (this.d << 8) | this.e; }
  setDE(v) { this.d = (v >> 8) & 0xff; this.e = v & 0xff; }
  getIX() { return (this.ixh << 8) | this.ixl; }
  setIX(v) { this.ixh = (v >> 8) & 0xff; this.ixl = v & 0xff; }
  getIY() { return (this.iyh << 8) | this.iyl; }
  setIY(v) { this.iyh = (v >> 8) & 0xff; this.iyl = v & 0xff; }

  cc(n) {
    // Z80 condition codes: NZ, Z, NC, C, PO, PE, P, M
    switch (n) {
      case 0: return !(this.f & FLAG_Z);
      case 1: return !!(this.f & FLAG_Z);
      case 2: return !(this.f & FLAG_C);
      case 3: return !!(this.f & FLAG_C);
      case 4: return !(this.f & FLAG_P);
      case 5: return !!(this.f & FLAG_P);
      case 6: return !(this.f & FLAG_S);
      default: return !!(this.f & FLAG_S);
    }
  }

  reset() {
    this.a = this.f = 0;
    this.b = this.c = this.d = this.e = this.h = this.l = 0;
    this.ixh = this.ixl = this.iyh = this.iyl = 0;
    this.sp = 0xffff; this.pc = 0;
    this.i = this.r = 0; this.iff1 = this.iff2 = 0;
    this.im = 0; this.ei = 0; this.halt = 0;
    this.pfx = 0; this.disp = 0; this.pfxMem = false;
    this.exaf = this.exbc = this.exde = this.exhl = 0;
  }

  // Execute one instruction. Returns T-states consumed (counting an instruction
  // currently running in HALT as 4T when called to advance past it).
  step() {
    this.t = 0;
    this.pc &= 0xffff;
    const b = this.rd8(this.pc); this.pc = (this.pc + 1) & 0xffff;
    this.pfx = 0;
    if (b === 0xdd || b === 0xfd) { this.execPrefix(b === 0xdd ? 1 : 2); }
    else if (b === 0xed) this.execED();
    else if (b === 0xcb) this.execCB(0);
    else EXEC[b](this);
    this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
    return this.t;
  }

  execPrefix(slot) {
    let b;
    for (;;) {
      b = this.rd8(this.pc); this.pc = (this.pc + 1) & 0xffff; this.t += 4;
      this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
      if (b === 0xdd) { slot = 1; continue; }
      if (b === 0xfd) { slot = 2; continue; }
      break;
    }
    if (b === 0xed) { this.execED(); return; }
    if (b === 0xcb) {
      const d = this.rd8(this.pc); this.pc = (this.pc + 1) & 0xffff; this.t += 3;
      this.disp = (d << 24) >> 24;
      const op = this.rd8(this.pc); this.pc = (this.pc + 1) & 0xffff;
      CBI[op](this, slot);
      // DD CB op: total 4+4+3+4(fetch counted above?) -> CB op fetch 4 happened here
      this.r = (this.r & 0x80) | ((this.r + 2) & 0x7f);
      return;
    }
    this.pfx = slot;
    // DD/FD forms whose HL memory operand becomes (IX+d)/(IY+d) need a
    // displacement byte: INC/DEC/LD (HL),n; LD r,(HL) and LD (HL),r
    // (0x40-0x7F, excluding HALT 0x76); and ALU A,(HL) (0x86..0xBE).
    // Other x6 opcodes (LD r,n, ALU A,n, etc.) are NOT indexed forms and
    // must not consume a displacement byte.
    const memOperand = b === 0x34 || b === 0x35 || b === 0x36 ||
      (b >= 0x40 && b <= 0x7f && b !== 0x76 && ((b & 7) === 6 || ((b >> 3) & 7) === 6)) ||
      ((b & 0xc7) === 0x86);
    this.pfxMem = memOperand;
    if (memOperand) {
      const d = this.rd8(this.pc); this.pc = (this.pc + 1) & 0xffff; this.t += 3;
      this.disp = (d << 24) >> 24;
    } else {
      this.disp = 0;
    }
    EXEC[b](this);
    this.pfx = 0;
    this.pfxMem = false;
  }

  execED() {
    const b = this.rd8(this.pc); this.pc = (this.pc + 1) & 0xffff; this.t += 4;
    this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
    ED[b](this);
  }

  execCB(slot) {
    const b = this.rd8(this.pc); this.pc = (this.pc + 1) & 0xffff; this.t += 4;
    CB0[b](this);
  }

  interrupt() {
    this.halt = 0;
    if (!this.iff1) return 0;
    this.iff1 = 0; this.iff2 = 0;
    if (this.im === 2) {
      const v = this.rd16((this.i << 8) | 0xff);
      this.push(this.pc);
      this.pc = v;
      this.t = 19;
    } else {
      this.push(this.pc);
      this.pc = 0x38;
      this.t = 13;
    }
    return this.t;
  }
}

// =====================================================================
// Operand helpers (slot: 0=HL,1=IX,2=IY)
// =====================================================================
function idxAddr(cpu, slot) {
  const base = slot === 1 ? ((cpu.ixh << 8) | cpu.ixl) : slot === 2 ? ((cpu.iyh << 8) | cpu.iyl) : ((cpu.h << 8) | cpu.l);
  return (base + (slot === 0 ? 0 : cpu.disp)) & 0xffff;
}
function getR(cpu, r, slot) {
  switch (r) {
    case 0: return cpu.b;
    case 1: return cpu.c;
    case 2: return cpu.d;
    case 3: return cpu.e;
    case 4: return (!cpu.pfxMem && slot === 1) ? cpu.ixh : (!cpu.pfxMem && slot === 2) ? cpu.iyh : cpu.h;
    case 5: return (!cpu.pfxMem && slot === 1) ? cpu.ixl : (!cpu.pfxMem && slot === 2) ? cpu.iyl : cpu.l;
    case 6: return cpu.rd8(idxAddr(cpu, slot));
    default: return cpu.a;
  }
}
function setR(cpu, r, slot, v) {
  switch (r) {
    case 0: cpu.b = v; break;
    case 1: cpu.c = v; break;
    case 2: cpu.d = v; break;
    case 3: cpu.e = v; break;
    case 4: if (!cpu.pfxMem && slot === 1) cpu.ixh = v; else if (!cpu.pfxMem && slot === 2) cpu.iyh = v; else cpu.h = v; break;
    case 5: if (!cpu.pfxMem && slot === 1) cpu.ixl = v; else if (!cpu.pfxMem && slot === 2) cpu.iyl = v; else cpu.l = v; break;
    case 6: cpu.wr8(idxAddr(cpu, slot), v); break;
    default: cpu.a = v; break;
  }
}
function getPair(cpu, p, slot) {
  switch (p) {
    case 0: return (cpu.b << 8) | cpu.c;
    case 1: return (cpu.d << 8) | cpu.e;
    case 2: return slot === 1 ? ((cpu.ixh << 8) | cpu.ixl) : slot === 2 ? ((cpu.iyh << 8) | cpu.iyl) : ((cpu.h << 8) | cpu.l);
    default: return cpu.sp & 0xffff;
  }
}
function setPair(cpu, p, slot, v) {
  v &= 0xffff;
  switch (p) {
    case 0: cpu.b = v >> 8; cpu.c = v & 0xff; break;
    case 1: cpu.d = v >> 8; cpu.e = v & 0xff; break;
    case 2:
      if (slot === 1) { cpu.ixh = v >> 8; cpu.ixl = v & 0xff; }
      else if (slot === 2) { cpu.iyh = v >> 8; cpu.iyl = v & 0xff; }
      else { cpu.h = v >> 8; cpu.l = v & 0xff; }
      break;
    default: cpu.sp = v; break;
  }
}
// Non-HL pairs for ED group / PUSH / POP (BC,DE,HL,AF)
function getPairAlt(cpu, p) {
  switch (p) {
    case 0: return (cpu.b << 8) | cpu.c;
    case 1: return (cpu.d << 8) | cpu.e;
    case 2: return (cpu.h << 8) | cpu.l;
    default: return (cpu.a << 8) | cpu.f;
  }
}
function setPairAlt(cpu, p, v) {
  v &= 0xffff;
  switch (p) {
    case 0: cpu.b = v >> 8; cpu.c = v & 0xff; break;
    case 1: cpu.d = v >> 8; cpu.e = v & 0xff; break;
    case 2: cpu.h = v >> 8; cpu.l = v & 0xff; break;
    default: cpu.a = v >> 8; cpu.f = v & 0xff; break;
  }
}

// =====================================================================
// ALU
// =====================================================================
function ALU_ADD(cpu, v) {
  const a = cpu.a, r = a + v;
  cpu.f = ((r & 0x100) ? FLAG_C : 0) | (((a ^ v ^ r) & 0x10) ? FLAG_H : 0) |
    ((!((a ^ r) & 0x80) && ((a ^ v) & 0x80)) ? FLAG_V : 0) | ((r & 0x80) ? FLAG_S : 0) |
    (((r & 0xff) === 0) ? FLAG_Z : 0) | ((r & 0xff) & 0x28);
  cpu.a = r & 0xff;
}
function ALU_ADC(cpu, v) {
  const a = cpu.a, c = cpu.f & FLAG_C, r = a + v + c;
  cpu.f = ((r & 0x100) ? FLAG_C : 0) | (((a ^ v ^ r) & 0x10) ? FLAG_H : 0) |
    ((!((a ^ r) & 0x80) && ((a ^ v) & 0x80)) ? FLAG_V : 0) | ((r & 0x80) ? FLAG_S : 0) |
    (((r & 0xff) === 0) ? FLAG_Z : 0) | ((r & 0xff) & 0x28);
  cpu.a = r & 0xff;
}
function ALU_SUB(cpu, v) {
  const a = cpu.a, r = a - v;
  cpu.f = FLAG_N | ((r & 0x100) ? FLAG_C : 0) | (((a ^ v ^ r) & 0x10) ? FLAG_H : 0) |
    ((((a ^ v) & (a ^ r)) & 0x80) ? FLAG_V : 0) | ((r & 0x80) ? FLAG_S : 0) |
    (((r & 0xff) === 0) ? FLAG_Z : 0) | ((r & 0xff) & 0x28);
  cpu.a = r & 0xff;
}
function ALU_SBC(cpu, v) {
  const a = cpu.a, c = cpu.f & FLAG_C, r = a - v - c;
  cpu.f = FLAG_N | ((r & 0x100) ? FLAG_C : 0) | (((a ^ v ^ r) & 0x10) ? FLAG_H : 0) |
    ((((a ^ v) & (a ^ r)) & 0x80) ? FLAG_V : 0) | ((r & 0x80) ? FLAG_S : 0) |
    (((r & 0xff) === 0) ? FLAG_Z : 0) | ((r & 0xff) & 0x28);
  cpu.a = r & 0xff;
}
function ALU_AND(cpu, v) { cpu.a &= v; cpu.f = SZ5[cpu.a] | FLAG_H; }
function ALU_XOR(cpu, v) { cpu.a = (cpu.a ^ v) & 0xff; cpu.f = SZ5[cpu.a]; }
function ALU_OR(cpu, v) { cpu.a = (cpu.a | v) & 0xff; cpu.f = SZ5[cpu.a]; }
function ALU_CP(cpu, v) {
  const a = cpu.a, r = a - v;
  cpu.f = FLAG_N | ((r & 0x100) ? FLAG_C : 0) | (((a ^ v ^ r) & 0x10) ? FLAG_H : 0) |
    ((((a ^ v) & (a ^ r)) & 0x80) ? FLAG_V : 0) | ((r & 0x80) ? FLAG_S : 0) |
    (((r & 0xff) === 0) ? FLAG_Z : 0) | ((r & 0xff) & 0x28);
}
const ALUS = [ALU_ADD, ALU_ADC, ALU_SUB, ALU_SBC, ALU_AND, ALU_XOR, ALU_OR, ALU_CP];

function INC8(cpu, v) {
  const r = (v + 1) & 0xff;
  cpu.f = (cpu.f & FLAG_C) | (r === 0 ? FLAG_Z : 0) | (r & 0x80) | (v === 0x7f ? FLAG_V : 0) |
    ((v & 0x0f) === 0x0f ? FLAG_H : 0) | (r & 0x28);
  return r;
}
function DEC8(cpu, v) {
  const r = (v - 1) & 0xff;
  cpu.f = (cpu.f & FLAG_C) | FLAG_N | (r === 0 ? FLAG_Z : 0) | (r & 0x80) | (v === 0x80 ? FLAG_V : 0) |
    ((v & 0x0f) === 0 ? FLAG_H : 0) | (r & 0x28);
  return r;
}
function ADD16(cpu, a, b) {
  const r = a + b;
  cpu.f = (cpu.f & (FLAG_S | FLAG_Z | FLAG_P)) | (((a ^ b ^ r) & 0x1000) ? FLAG_H : 0) |
    ((r & 0x10000) ? FLAG_C : 0) | ((r >> 8) & 0x28);
  return r & 0xffff;
}
function ADC16(cpu, a, b) {
  const c = cpu.f & FLAG_C, r = a + b + c;
  cpu.f = ((r & 0x10000) ? FLAG_C : 0) |
    ((((a & 0x0fff) + (b & 0x0fff) + c) & 0x1000) ? FLAG_H : 0) |
    ((((a ^ b ^ 0x8000) & (a ^ r) & 0x8000)) ? FLAG_V : 0) |
    ((r & 0x8000) ? FLAG_S : 0) | (((r & 0xffff) === 0) ? FLAG_Z : 0) | ((r >> 8) & 0x28);
  return r & 0xffff;
}
function SBC16(cpu, a, b) {
  const c = cpu.f & FLAG_C, r = a - b - c;
  cpu.f = FLAG_N | ((r & 0x10000) ? FLAG_C : 0) |
    ((((a & 0x0fff) - (b & 0x0fff) - c) & 0x1000) ? FLAG_H : 0) |
    ((((a ^ b) & (a ^ r)) & 0x8000) ? FLAG_V : 0) |
    ((r & 0x8000) ? FLAG_S : 0) | (((r & 0xffff) === 0) ? FLAG_Z : 0) | ((r >> 8) & 0x28);
  return r & 0xffff;
}
function cbShift(cpu, op, v) {
  const c = cpu.f & FLAG_C;
  let r, cf;
  switch (op) {
    case 0: cf = (v >> 7) & 1; r = ((v << 1) | cf) & 0xff; break;
    case 1: cf = v & 1; r = ((v >> 1) | (cf << 7)) & 0xff; break;
    case 2: r = ((v << 1) | c) & 0xff; cf = (v >> 7) & 1; break;
    case 3: r = ((v >> 1) | (c << 7)) & 0xff; cf = v & 1; break;
    case 4: r = (v << 1) & 0xff; cf = (v >> 7) & 1; break;
    case 5: r = (v >> 1) | (v & 0x80); cf = v & 1; break;
    case 6: r = ((v << 1) | 1) & 0xff; cf = (v >> 7) & 1; break;
    default: r = v >> 1; cf = v & 1; break;
  }
  cpu.f = (r & 0x80) | (r === 0 ? FLAG_Z : 0) | PARITY[r] | (cf ? FLAG_C : 0) | (r & 0x28);
  return r;
}
function CB_BIT(cpu, bit, v) {
  const m = v & (1 << bit);
  cpu.f = (cpu.f & FLAG_C) | FLAG_H | (bit >= 5 ? 0x28 : 0) | (m ? 0 : (FLAG_Z | FLAG_P));
  if (bit === 7 && m) cpu.f |= FLAG_S;
}

// =====================================================================
// Tables
// =====================================================================
const EXEC = new Array(256);
const ED = new Array(256);
const CB0 = new Array(256);
const CBI = new Array(256);

// NOPs / undocumented
const NOP = function (cpu) { cpu.t += 4; };
for (let i = 0; i < 256; i++) EXEC[i] = NOP;
EXEC[0x10] = function (cpu) {
  const d = (cpu.fetch() << 24) >> 24;
  cpu.b = (cpu.b - 1) & 0xff;
  if (cpu.b !== 0) { cpu.pc = (cpu.pc + d) & 0xffff; cpu.t += 13; } else cpu.t += 8;
};
EXEC[0x08] = function (cpu) { const ta = cpu.a, tf = cpu.f; cpu.a = (cpu.exaf >> 8) & 0xff; cpu.f = cpu.exaf & 0xff; cpu.exaf = (ta << 8) | tf; cpu.t += 4; };
// JR e
EXEC[0x18] = function (cpu) { const d = (cpu.fetch() << 24) >> 24; cpu.pc = (cpu.pc + d) & 0xffff; cpu.t += 12; };
// JR cc,e
for (const [op, cc] of [[0x20, 1], [0x28, 1], [0x30, 0], [0x38, 1]]) {
  // placeholder replaced below
}
EXEC[0x20] = function (cpu) { const d = (cpu.fetch() << 24) >> 24; if (!(cpu.f & FLAG_Z)) { cpu.pc = (cpu.pc + d) & 0xffff; cpu.t += 12; } else cpu.t += 7; };
EXEC[0x28] = function (cpu) { const d = (cpu.fetch() << 24) >> 24; if (cpu.f & FLAG_Z) { cpu.pc = (cpu.pc + d) & 0xffff; cpu.t += 12; } else cpu.t += 7; };
EXEC[0x30] = function (cpu) { const d = (cpu.fetch() << 24) >> 24; if (!(cpu.f & FLAG_C)) { cpu.pc = (cpu.pc + d) & 0xffff; cpu.t += 12; } else cpu.t += 7; };
EXEC[0x38] = function (cpu) { const d = (cpu.fetch() << 24) >> 24; if (cpu.f & FLAG_C) { cpu.pc = (cpu.pc + d) & 0xffff; cpu.t += 12; } else cpu.t += 7; };

// 16-bit loads / ALU / INC/DEC / PUSH/POP (p = 0..3: BC, DE, HL/IX/IY, SP/AF)
for (let p = 0; p < 4; p++) {
  const pp = p;
  EXEC[0x01 | (p << 4)] = function (cpu) { const v = cpu.fetch16(); setPair(cpu, pp, cpu.pfx, v); cpu.t += 10; };
  EXEC[0x03 | (p << 4)] = function (cpu) { setPair(cpu, pp, cpu.pfx, (getPair(cpu, pp, cpu.pfx) + 1) & 0xffff); cpu.t += 6; };
  EXEC[0x0b | (p << 4)] = function (cpu) { setPair(cpu, pp, cpu.pfx, (getPair(cpu, pp, cpu.pfx) - 1) & 0xffff); cpu.t += 6; };
  EXEC[0x09 | (p << 4)] = function (cpu) {
    setPair(cpu, 2, cpu.pfx, ADD16(cpu, getPair(cpu, 2, cpu.pfx), getPair(cpu, pp, cpu.pfx)));
    cpu.t += 11;
  };
}
EXEC[0x02] = function (cpu) { cpu.wr8((cpu.b << 8) | cpu.c, cpu.a); cpu.t += 7; };
EXEC[0x12] = function (cpu) { cpu.wr8((cpu.d << 8) | cpu.e, cpu.a); cpu.t += 7; };
EXEC[0x22] = function (cpu) { const a = cpu.fetch16(); cpu.wr16(a, getPair(cpu, 2, cpu.pfx)); cpu.t += 16; };
EXEC[0x32] = function (cpu) { const a = cpu.fetch16(); cpu.wr8(a, cpu.a); cpu.t += 13; };
EXEC[0x0a] = function (cpu) { cpu.a = cpu.rd8((cpu.b << 8) | cpu.c); cpu.t += 7; };
EXEC[0x1a] = function (cpu) { cpu.a = cpu.rd8((cpu.d << 8) | cpu.e); cpu.t += 7; };
EXEC[0x2a] = function (cpu) { const a = cpu.fetch16(); setPair(cpu, 2, cpu.pfx, cpu.rd16(a)); cpu.t += 16; };
EXEC[0x3a] = function (cpu) { const a = cpu.fetch16(); cpu.a = cpu.rd8(a); cpu.t += 13; };

// INC r / DEC r / LD r,n
for (let r = 0; r < 8; r++) {
  if (r === 6) continue;
  const rr = r;
  EXEC[0x04 | (r << 3)] = function (cpu) { setR(cpu, rr, cpu.pfx, INC8(cpu, getR(cpu, rr, cpu.pfx))); cpu.t += (cpu.pfx !== 0) ? 8 : 4; };
  EXEC[0x05 | (r << 3)] = function (cpu) { setR(cpu, rr, cpu.pfx, DEC8(cpu, getR(cpu, rr, cpu.pfx))); cpu.t += (cpu.pfx !== 0) ? 8 : 4; };
  EXEC[0x06 | (r << 3)] = function (cpu) { const v = cpu.fetch(); setR(cpu, rr, cpu.pfx, v); cpu.t += (cpu.pfx !== 0) ? 11 : 7; };
}
EXEC[0x34] = function (cpu) { const slot = cpu.pfx; setR(cpu, 6, slot, INC8(cpu, getR(cpu, 6, slot))); cpu.t += slot === 0 ? 11 : 7; };
EXEC[0x35] = function (cpu) { const slot = cpu.pfx; setR(cpu, 6, slot, DEC8(cpu, getR(cpu, 6, slot))); cpu.t += slot === 0 ? 11 : 7; };
EXEC[0x36] = function (cpu) { const slot = cpu.pfx; const v = cpu.fetch(); setR(cpu, 6, slot, v); cpu.t += slot === 0 ? 10 : 4; };

// Rotate A / DAA / CPL / SCF / CCF
EXEC[0x07] = function (cpu) { const c = (cpu.a >> 7) & 1; cpu.a = ((cpu.a << 1) | c) & 0xff; cpu.f = (cpu.f & (FLAG_S | FLAG_Z | FLAG_P)) | (cpu.a & 0x28) | c; cpu.t += 4; };
EXEC[0x0f] = function (cpu) { const c = cpu.a & 1; cpu.a = ((cpu.a >> 1) | (c << 7)) & 0xff; cpu.f = (cpu.f & (FLAG_S | FLAG_Z | FLAG_P)) | (cpu.a & 0x28) | c; cpu.t += 4; };
EXEC[0x17] = function (cpu) { const c = cpu.f & FLAG_C; const nc = (cpu.a >> 7) & 1; cpu.a = ((cpu.a << 1) | c) & 0xff; cpu.f = (cpu.f & (FLAG_S | FLAG_Z | FLAG_P)) | (cpu.a & 0x28) | nc; cpu.t += 4; };
EXEC[0x1f] = function (cpu) { const c = cpu.f & FLAG_C; const nc = cpu.a & 1; cpu.a = ((cpu.a >> 1) | (c << 7)) & 0xff; cpu.f = (cpu.f & (FLAG_S | FLAG_Z | FLAG_P)) | (cpu.a & 0x28) | nc; cpu.t += 4; };
EXEC[0x27] = function (cpu) {
  const a = cpu.a, c = cpu.f & FLAG_C, n = cpu.f & FLAG_N, h = cpu.f & FLAG_H;
  let add = 0, cf = c;
  if (!n) {
    if ((a & 0x0f) > 9 || h) add |= 0x06;
    if (a > 0x99 || c) { add |= 0x60; cf = FLAG_C; }
    cpu.a = (a + add) & 0xff;
  } else {
    if ((a & 0x0f) > 9 || h) add |= 0x06;
    if (a > 0x99 || c) add |= 0x60;
    cpu.a = (a - add) & 0xff;
    cf = c ? FLAG_C : 0;
  }
  const hf = ((a ^ cpu.a) & 0x10) ? FLAG_H : 0;
  cpu.f = (cpu.f & FLAG_N) | cf | hf | (cpu.a & 0x80) | (cpu.a === 0 ? FLAG_Z : 0) | PARITY[cpu.a] | (cpu.a & 0x28);
  cpu.t += 4;
};
EXEC[0x2f] = function (cpu) { cpu.a = (~cpu.a) & 0xff; cpu.f = (cpu.f & (FLAG_S | FLAG_Z | FLAG_P | FLAG_C)) | FLAG_H | FLAG_N | (cpu.a & 0x28); cpu.t += 4; };
EXEC[0x37] = function (cpu) { cpu.f = (cpu.f & (FLAG_S | FLAG_Z | FLAG_P)) | FLAG_C | (cpu.a & 0x28); cpu.t += 4; };
EXEC[0x3f] = function (cpu) { const oldc = cpu.f & FLAG_C; cpu.f = (cpu.f & (FLAG_S | FLAG_Z | FLAG_P)) | (oldc ? FLAG_H : FLAG_C) | (cpu.a & 0x28); cpu.t += 4; };

// LD r,r' and ALU r
for (let dr = 0; dr < 8; dr++) {
  for (let sr = 0; sr < 8; sr++) {
    const b = 0x40 | (dr << 3) | sr;
    if (b === 0x76) continue;
    const ddr = dr, ssr = sr;
    EXEC[b] = function (cpu) {
      const slot = cpu.pfx;
      let t;
      if (slot !== 0) t = (ssr === 6 || ddr === 6) ? 15 : 8;
      else t = (ssr === 6 || ddr === 6) ? 7 : 4;
      const v = getR(cpu, ssr, slot);
      setR(cpu, ddr, slot, v);
      cpu.t += t;
    };
  }
  const alu = dr;
  for (let sr = 0; sr < 8; sr++) {
    const b = 0x80 | (alu << 3) | sr;
    const ssr = sr;
    EXEC[b] = function (cpu) {
      const slot = cpu.pfx;
      const t = ssr === 6 ? (slot === 0 ? 7 : 11) : (slot !== 0 && ssr >= 4 && ssr <= 5 ? 8 : 4);
      ALUS[alu](cpu, getR(cpu, ssr, slot));
      cpu.t += t;
    };
  }
}
EXEC[0x76] = function (cpu) { cpu.halt = 1; cpu.t += 4; };
for (let alu = 0; alu < 8; alu++) {
  const a = alu;
  EXEC[0xc6 | (alu << 3)] = function (cpu) { ALUS[a](cpu, cpu.fetch()); cpu.t += 7; };
}

// RET/JP/CALL cc, RET, JP, CALL, RST
for (let c = 0; c < 8; c++) {
  const cc = c;
  EXEC[0xc0 | (c << 3)] = function (cpu) { if (cpu.cc(cc)) { cpu.pc = cpu.pop(); cpu.t += 11; } else cpu.t += 5; };
  EXEC[0xc2 | (c << 3)] = function (cpu) { const v = cpu.fetch16(); if (cpu.cc(cc)) cpu.pc = v; cpu.t += 10; };
  EXEC[0xc4 | (c << 3)] = function (cpu) { const v = cpu.fetch16(); if (cpu.cc(cc)) { cpu.push(cpu.pc); cpu.pc = v; cpu.t += 17; } else cpu.t += 10; };
}
EXEC[0xc9] = function (cpu) { cpu.pc = cpu.pop(); cpu.t += 10; };
EXEC[0xc3] = function (cpu) { cpu.pc = cpu.fetch16(); cpu.t += 10; };
EXEC[0xcd] = function (cpu) { const v = cpu.fetch16(); cpu.push(cpu.pc); cpu.pc = v; cpu.t += 17; };
for (let i = 0; i < 8; i++) { const n = i * 8; EXEC[0xc7 | (i << 3)] = function (cpu) { cpu.push(cpu.pc); cpu.pc = n; cpu.t += 11; }; }

EXEC[0xd3] = function (cpu) { const p = cpu.fetch(); cpu.ioWr((cpu.a << 8) | p, cpu.a); cpu.t += 11; };
EXEC[0xdb] = function (cpu) { const p = cpu.fetch(); cpu.a = cpu.ioRd((cpu.a << 8) | p) & 0xff; cpu.t += 11; };
EXEC[0xd9] = function (cpu) { // EXX: swap BC, DE, HL with alternate set
  let t = (cpu.b << 8) | cpu.c; cpu.b = cpu.exbc >> 8; cpu.c = cpu.exbc & 0xff; cpu.exbc = t;
  t = (cpu.d << 8) | cpu.e; cpu.d = cpu.exde >> 8; cpu.e = cpu.exde & 0xff; cpu.exde = t;
  t = (cpu.h << 8) | cpu.l; cpu.h = cpu.exhl >> 8; cpu.l = cpu.exhl & 0xff; cpu.exhl = t;
  cpu.t += 4;
};
EXEC[0xe9] = function (cpu) { cpu.pc = getPair(cpu, 2, cpu.pfx); cpu.t += 4; };
EXEC[0xeb] = function (cpu) { const t = (cpu.d << 8) | cpu.e; cpu.d = cpu.h; cpu.e = cpu.l; cpu.h = t >> 8; cpu.l = t & 0xff; cpu.t += 4; };
EXEC[0xf3] = function (cpu) { cpu.iff1 = 0; cpu.iff2 = 0; cpu.t += 4; };
EXEC[0xfb] = function (cpu) { cpu.iff1 = 1; cpu.iff2 = 1; cpu.ei = 1; cpu.t += 4; };
EXEC[0xf9] = function (cpu) { cpu.sp = getPair(cpu, 2, cpu.pfx); cpu.t += 6; };
EXEC[0xe3] = function (cpu) {
  const lo = cpu.rd8(cpu.sp), hi = cpu.rd8((cpu.sp + 1) & 0xffff);
  const v = getPair(cpu, 2, cpu.pfx);
  cpu.wr8(cpu.sp, v & 0xff); cpu.wr8((cpu.sp + 1) & 0xffff, (v >> 8) & 0xff);
  setPair(cpu, 2, cpu.pfx, lo | (hi << 8));
  cpu.t += 19;
};
// PUSH/POP
for (let p = 0; p < 4; p++) {
  const pp = p;
  EXEC[0xc5 | (p << 4)] = function (cpu) { cpu.push(p === 2 ? getPair(cpu, 2, cpu.pfx) : getPairAlt(cpu, pp)); cpu.t += (p === 2 && cpu.pfx !== 0) ? 15 : 11; };
  EXEC[0xc1 | (p << 4)] = function (cpu) {
    const v = cpu.pop();
    if (p === 2) setPair(cpu, 2, cpu.pfx, v); else setPairAlt(cpu, pp, v);
    cpu.t += (p === 2 && cpu.pfx !== 0) ? 14 : 10;
  };
}
// DDCB etc not dispatched here.

// ED group
for (let i = 0; i < 256; i++) ED[i] = function (cpu) { cpu.t += 4; };
for (let r = 0; r < 8; r++) {
  const rr = r;
  ED[0x41 | (r << 3)] = function (cpu) { cpu.ioWr((cpu.b << 8) | cpu.c, getR(cpu, rr, 0)); cpu.t += 12; };
  ED[0x40 | (r << 3)] = function (cpu) { const v = cpu.ioRd((cpu.b << 8) | cpu.c) & 0xff; setR(cpu, rr, 0, v); cpu.f = (cpu.f & FLAG_C) | SZ5[v]; cpu.t += 12; };
}
ED[0x71] = function (cpu) { cpu.ioWr((cpu.b << 8) | cpu.c, 0); cpu.t += 12; };
for (let p = 0; p < 4; p++) {
  const pp = p;
  ED[0x42 | (p << 4)] = function (cpu) { setPair(cpu, 2, 0, SBC16(cpu, getPair(cpu, 2, 0), getPairAlt(cpu, pp))); cpu.t += 15; };
  ED[0x4a | (p << 4)] = function (cpu) { setPair(cpu, 2, 0, ADC16(cpu, getPair(cpu, 2, 0), getPairAlt(cpu, pp))); cpu.t += 15; };
  ED[0x43 | (p << 4)] = function (cpu) { const a = cpu.fetch16(); cpu.wr16(a, getPairAlt(cpu, pp)); cpu.t += 20; };
  ED[0x4b | (p << 4)] = function (cpu) { const a = cpu.fetch16(); setPairAlt(cpu, pp, cpu.rd16(a)); cpu.t += 20; };
}
// LD (nn),SP / LD SP,(nn): only these two opcodes exist (ED 73 / ED 7B)
ED[0x73] = function (cpu) { const a = cpu.fetch16(); cpu.wr16(a, cpu.sp & 0xffff); cpu.t += 20; };
ED[0x7b] = function (cpu) { const a = cpu.fetch16(); cpu.sp = cpu.rd16(a); cpu.t += 20; };
for (const b of [0x44, 0x4c, 0x54, 0x5c, 0x64, 0x6c, 0x74, 0x7c]) ED[b] = function (cpu) { const a = cpu.a; cpu.a = 0; ALU_SUB(cpu, a); cpu.t += 8; };
ED[0x45] = function (cpu) { cpu.pc = cpu.pop(); cpu.iff1 = cpu.iff2; cpu.t += 14; };
ED[0x4d] = function (cpu) { cpu.pc = cpu.pop(); cpu.iff1 = cpu.iff2; cpu.t += 14; };
ED[0x47] = function (cpu) { cpu.i = cpu.a; cpu.t += 9; };
ED[0x4f] = function (cpu) { cpu.r = cpu.a; cpu.t += 9; };
ED[0x57] = function (cpu) { const a = cpu.a; ALU_ADC(cpu, 0); cpu.f = (cpu.f & (FLAG_C | FLAG_Z | FLAG_S | FLAG_P)) | (a & (cpu.f & FLAG_C ? 0x28 : 0x20)); cpu.t += 9; }; // LD A,I (simplified F)
ED[0x5f] = function (cpu) { cpu.a = cpu.r; cpu.f = (cpu.f & FLAG_C) | SZ5[cpu.a] | (cpu.iff2 ? FLAG_P : 0); cpu.t += 9; };
ED[0x67] = function (cpu) {
  const hl = (cpu.h << 8) | cpu.l, m = cpu.rd8(hl);
  cpu.a = (cpu.a & 0xf0) | (m & 0x0f);
  cpu.wr8(hl, ((cpu.a & 0x0f) << 4) ^ 0 ? 0 : 0); // placeholder overwritten below
  cpu.a = cpu.a; // no-op
  cpu.t += 18;
};
ED[0x67] = function (cpu) { // RRD
  const hl = (cpu.h << 8) | cpu.l, m = cpu.rd8(hl);
  const lo = cpu.a & 0x0f;
  cpu.a = (cpu.a & 0xf0) | (m & 0x0f);
  cpu.wr8(hl, ((lo << 4) | (m >> 4)) & 0xff);
  cpu.f = (cpu.f & FLAG_C) | SZ5[cpu.a]; cpu.t += 18;
};
ED[0x6f] = function (cpu) { // RLD
  const hl = (cpu.h << 8) | cpu.l, m = cpu.rd8(hl);
  const lo = cpu.a & 0x0f;
  cpu.a = (cpu.a & 0xf0) | (m >> 4);
  cpu.wr8(hl, ((m << 4) | lo) & 0xff);
  cpu.f = (cpu.f & FLAG_C) | SZ5[cpu.a]; cpu.t += 18;
};
// Block ops
ED[0xa0] = function (cpu) {
  cpu.wr8(cpu.getDE(), cpu.rd8(cpu.getHL())); cpu.setHL((cpu.getHL() + 1) & 0xffff); cpu.setDE((cpu.getDE() + 1) & 0xffff); cpu.setBC((cpu.getBC() - 1) & 0xffff);
  cpu.f = (cpu.f & (FLAG_S | FLAG_Z | FLAG_C)) | ((cpu.getBC() !== 0) ? FLAG_P : 0); cpu.f |= (cpu.a & 0x08) | (((cpu.a + cpu.rd8((cpu.getHL() - 1) & 0xffff)) & 2) << 2);
  cpu.t += 16;
};
ED[0xa8] = function (cpu) {
  cpu.wr8(cpu.getDE(), cpu.rd8(cpu.getHL())); cpu.setHL((cpu.getHL() - 1) & 0xffff); cpu.setDE((cpu.getDE() - 1) & 0xffff); cpu.setBC((cpu.getBC() - 1) & 0xffff);
  cpu.f = (cpu.f & (FLAG_S | FLAG_Z | FLAG_C)) | ((cpu.getBC() !== 0) ? FLAG_P : 0);
  cpu.t += 16;
};
ED[0xb0] = function (cpu) { ED[0xa0](cpu); if (cpu.getBC() !== 0) { cpu.pc = (cpu.pc - 2) & 0xffff; cpu.t += 5; } };
ED[0xb8] = function (cpu) { ED[0xa8](cpu); if (cpu.getBC() !== 0) { cpu.pc = (cpu.pc - 2) & 0xffff; cpu.t += 5; } };
function cpiCore(cpu, dir) {
  const hl = cpu.getHL(), v = cpu.rd8(hl), a = cpu.a;
  const r = (a - v) & 0xff;
  cpu.setHL((hl + dir) & 0xffff);
  cpu.setBC((cpu.getBC() - 1) & 0xffff);
  cpu.f = (cpu.f & FLAG_C) | FLAG_N | ((r & 0x80) ? FLAG_S : 0) | (r === 0 ? FLAG_Z : 0) |
    (((a ^ v ^ r) & 0x10) ? FLAG_H : 0) | ((cpu.getBC() !== 0) ? FLAG_P : 0) | ((cpu.getBC() - 1) & 0x28);
  cpu.t += 16;
}
ED[0xa1] = function (cpu) { cpiCore(cpu, 1); };
ED[0xa9] = function (cpu) { cpiCore(cpu, -1); };
ED[0xb1] = function (cpu) { cpiCore(cpu, 1); if ((cpu.f & FLAG_P) && !(cpu.f & FLAG_Z)) { cpu.pc = (cpu.pc - 2) & 0xffff; cpu.t += 5; } };
ED[0xb9] = function (cpu) { cpiCore(cpu, -1); if ((cpu.f & FLAG_P) && !(cpu.f & FLAG_Z)) { cpu.pc = (cpu.pc - 2) & 0xffff; cpu.t += 5; } };
ED[0xa2] = function (cpu) { const v = cpu.ioRd((cpu.b << 8) | cpu.c) & 0xff; cpu.wr8(cpu.getHL(), v); cpu.b = (cpu.b - 1) & 0xff; cpu.setHL((cpu.getHL() + 1) & 0xffff); cpu.f = (cpu.f & FLAG_C) | FLAG_N | (cpu.b === 0 ? FLAG_Z : 0) | (v & 0x80) | (v & 0x28); cpu.t += 16; };
ED[0xaa] = function (cpu) { const v = cpu.ioRd((cpu.b << 8) | cpu.c) & 0xff; cpu.wr8(cpu.getHL(), v); cpu.b = (cpu.b - 1) & 0xff; cpu.setHL((cpu.getHL() - 1) & 0xffff); cpu.f = (cpu.f & FLAG_C) | FLAG_N | (cpu.b === 0 ? FLAG_Z : 0) | (v & 0x80) | (v & 0x28); cpu.t += 16; };
ED[0xb2] = function (cpu) { ED[0xa2](cpu); if (cpu.b !== 0) { cpu.pc = (cpu.pc - 2) & 0xffff; cpu.t += 5; } };
ED[0xba] = function (cpu) { ED[0xaa](cpu); if (cpu.b !== 0) { cpu.pc = (cpu.pc - 2) & 0xffff; cpu.t += 5; } };
ED[0xa3] = function (cpu) { const v = cpu.rd8(cpu.getHL()); cpu.b = (cpu.b - 1) & 0xff; cpu.ioWr((cpu.b << 8) | cpu.c, v); cpu.setHL((cpu.getHL() + 1) & 0xffff); cpu.f = (cpu.f & FLAG_C) | FLAG_N | (cpu.b === 0 ? FLAG_Z : 0) | (v & 0x80) | (v & 0x28); cpu.t += 16; };
ED[0xab] = function (cpu) { const v = cpu.rd8(cpu.getHL()); cpu.b = (cpu.b - 1) & 0xff; cpu.ioWr((cpu.b << 8) | cpu.c, v); cpu.setHL((cpu.getHL() - 1) & 0xffff); cpu.f = (cpu.f & FLAG_C) | FLAG_N | (cpu.b === 0 ? FLAG_Z : 0) | (v & 0x80) | (v & 0x28); cpu.t += 16; };
ED[0xb3] = function (cpu) { ED[0xa3](cpu); if (cpu.b !== 0) { cpu.pc = (cpu.pc - 2) & 0xffff; cpu.t += 5; } };
ED[0xbb] = function (cpu) { ED[0xab](cpu); if (cpu.b !== 0) { cpu.pc = (cpu.pc - 2) & 0xffff; cpu.t += 5; } };

// CB group
for (let x = 0; x < 256; x++) {
  const g = x >> 6, y = (x >> 3) & 7, r = x & 7;
  CB0[x] = (function (g, y, r) {
    const isMem = r === 6;
    return function (cpu) {
      const v = isMem ? cpu.rd8((cpu.h << 8) | cpu.l) : getR(cpu, r, 0);
      let nv = 0;
      if (g === 0) nv = cbShift(cpu, y, v);
      else if (g === 1) { CB_BIT(cpu, y, v); if (isMem) cpu.f |= ((((cpu.h << 8) | cpu.l) >> 8) & 0x28); cpu.t += 4 + (isMem ? 8 : 0); return; }
      else if (g === 2) nv = v & ~(1 << y);
      else nv = v | (1 << y);
      if (isMem) { cpu.wr8((cpu.h << 8) | cpu.l, nv); cpu.t += 4 + 7 + 4 + 4 + 4; }
      else { setR(cpu, r, 0, nv); cpu.t += 8; }
    };
  })(g, y, r);
  // Indexed CB (DD CB d op): operand is always (IX+d); register copy for shifts/res/set
  CBI[x] = (function (g, y, r) {
    return function (cpu, slot) {
      const addr = idxAddr(cpu, slot);
      const v = cpu.rd8(addr);
      if (g === 1) { CB_BIT(cpu, y, v); cpu.f |= (addr >> 8) & 0x28; cpu.t += 4 + 3 + 4 + 4; return; }
      let nv;
      if (g === 0) nv = cbShift(cpu, y, v);
      else if (g === 2) nv = v & ~(1 << y);
      else nv = v | (1 << y);
      cpu.wr8(addr, nv);
      if (r !== 6) setR(cpu, r, 0, nv);
      cpu.t += 4 + 3 + 4 + 4 + 4;
    };
  })(g, y, r);
}

export { Z80, FLAG_C, FLAG_N, FLAG_P, FLAG_V, FLAG_X, FLAG_H, FLAG_Y, FLAG_Z, FLAG_S, PARITY, SZ5 };
