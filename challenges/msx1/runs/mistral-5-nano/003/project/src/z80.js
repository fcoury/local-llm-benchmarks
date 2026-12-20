const MASK8 = 0xff;
const MASK16 = 0xffff;

const FLAG_S = 0x80;
const FLAG_Z = 0x40;
const FLAG_Y = 0x20;
const FLAG_H = 0x10;
const FLAG_X = 0x08;
const FLAG_PV = 0x04;
const FLAG_N = 0x02;
const FLAG_C = 0x01;

const INDEXED_MEMORY = new Set([
  0x34, 0x35, 0x36,
  0x46, 0x4e, 0x56, 0x5e, 0x66, 0x6e, 0x7e,
  0x70, 0x71, 0x72, 0x73, 0x74, 0x75, 0x77,
  0x86, 0x8e, 0x96, 0x9e, 0xa6, 0xae, 0xb6, 0xbe,
]);

const Pair = {
  BC: 'bc',
  DE: 'de',
  HL: 'hl',
  SP: 'sp',
  AF: 'af',
};

function parityEven(value) {
  let v = value & MASK8;
  v ^= v >> 4;
  v ^= v >> 2;
  v ^= v >> 1;
  return (v & 1) === 0 ? FLAG_PV : 0;
}

function sign8(value) {
  return (value & 0x80) ? value - 0x100 : value;
}

function low(byte) {
  return byte & MASK8;
}

export class Z80 {
  constructor(memory, io) {
    this.mem = memory;
    this.io = io;
    this.reset();
  }

  reset() {
    this.a = 0;
    this.f = 0;
    this.b = 0;
    this.c = 0;
    this.d = 0;
    this.e = 0;
    this.h = 0;
    this.l = 0;
    this.aAlt = 0;
    this.fAlt = 0;
    this.bAlt = 0;
    this.cAlt = 0;
    this.dAlt = 0;
    this.eAlt = 0;
    this.hAlt = 0;
    this.lAlt = 0;
    this.ix = 0;
    this.iy = 0;
    this.sp = 0;
    this.pc = 0;
    this.i = 0;
    this.r = 0;
    this.im = 0;
    this.iff1 = false;
    this.iff2 = false;
    this.halted = false;
    this.irqPending = false;
    this.nmiPending = false;
    this.eiDelay = 0;
    this.lastCycles = 0;
    this.instructionCount = 0;
  }

  get bc() { return ((this.b << 8) | this.c) & MASK16; }
  set bc(v) { this.b = (v >> 8) & MASK8; this.c = v & MASK8; }
  get de() { return ((this.d << 8) | this.e) & MASK16; }
  set de(v) { this.d = (v >> 8) & MASK8; this.e = v & MASK8; }
  get hl() { return ((this.h << 8) | this.l) & MASK16; }
  set hl(v) { this.h = (v >> 8) & MASK8; this.l = v & MASK8; }
  get af() { return ((this.a << 8) | this.f) & MASK16; }
  set af(v) { this.a = (v >> 8) & MASK8; this.f = v & MASK8; }

  getIndex(prefix) {
    return prefix === 0xdd ? this.ix : this.iy;
  }

  setIndex(prefix, value) {
    if (prefix === 0xdd) this.ix = value & MASK16;
    else this.iy = value & MASK16;
  }

  read8(address) {
    return this.mem.read8(address & MASK16) & MASK8;
  }

  write8(address, value) {
    this.mem.write8(address & MASK16, value & MASK8);
  }

  read16(address) {
    const lowValue = this.read8(address);
    const highValue = this.read8((address + 1) & MASK16);
    return lowValue | (highValue << 8);
  }

  write16(address, value) {
    this.write8(address, value);
    this.write8((address + 1) & MASK16, value >> 8);
  }

  push16(value) {
    this.sp = (this.sp - 1) & MASK16;
    this.write8(this.sp, value >> 8);
    this.sp = (this.sp - 1) & MASK16;
    this.write8(this.sp, value & MASK8);
  }

  pop16() {
    const value = this.read16(this.sp);
    this.sp = (this.sp + 2) & MASK16;
    return value;
  }

  fetch8() {
    const value = this.read8(this.pc);
    this.pc = (this.pc + 1) & MASK16;
    return value;
  }

  fetch16() {
    const value = this.read8(this.pc);
    const highValue = this.read8((this.pc + 1) & MASK16);
    this.pc = (this.pc + 2) & MASK16;
    return value | (highValue << 8);
  }

  fetchOpcode() {
    const value = this.read8(this.pc);
    this.pc = (this.pc + 1) & MASK16;
    this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
    return value;
  }

  requestInterrupt() {
    this.irqPending = true;
  }

  requestNMI() {
    this.nmiPending = true;
  }

  setFlag(flag, enabled) {
    if (enabled) this.f |= flag;
    else this.f &= ~flag;
    this.f &= MASK8;
  }

  setSZXP(value, includeParity = true) {
    value &= MASK8;
    this.f = (this.f & (FLAG_C | FLAG_H | FLAG_N)) |
      ((value & 0x80) ? FLAG_S : 0) |
      (value === 0 ? FLAG_Z : 0) |
      (value & FLAG_Y) |
      (value & FLAG_X) |
      (includeParity ? parityEven(value) : 0);
  }

  getPair(pair, prefix = 0, forPush = false) {
    if (pair === Pair.BC) return this.bc;
    if (pair === Pair.DE) return this.de;
    if (pair === Pair.SP) return this.sp;
    if (pair === Pair.AF) return this.af;
    return (prefix === 0xdd || prefix === 0xfd) ? this.getIndex(prefix) : this.hl;
  }

  setPair(pair, value, prefix = 0) {
    value &= MASK16;
    if (pair === Pair.BC) this.bc = value;
    else if (pair === Pair.DE) this.de = value;
    else if (pair === Pair.SP) this.sp = value;
    else if (pair === Pair.AF) this.af = value;
    else if (prefix === 0xdd || prefix === 0xfd) this.setIndex(prefix, value);
    else this.hl = value;
  }

  condition(code) {
    switch (code) {
      case 0: return (this.f & FLAG_Z) === 0;
      case 1: return (this.f & FLAG_Z) !== 0;
      case 2: return (this.f & FLAG_C) === 0;
      case 3: return (this.f & FLAG_C) !== 0;
      case 4: return (this.f & FLAG_PV) === 0;
      case 5: return (this.f & FLAG_PV) !== 0;
      case 6: return (this.f & FLAG_S) === 0;
      default: return (this.f & FLAG_S) !== 0;
    }
  }

  add8(value, carry = 0, store = true) {
    const old = this.a;
    const result = (old + value + carry) & 0x1ff;
    const byte = result & MASK8;
    let flags = (byte & (FLAG_S | FLAG_Y | FLAG_X)) |
      (byte === 0 ? FLAG_Z : 0) |
      (((old & 0x0f) + (value & 0x0f) + carry) > 0x0f ? FLAG_H : 0) |
      ((~(old ^ value) & (old ^ byte) & 0x80) ? FLAG_PV : 0) |
      (result > 0xff ? FLAG_C : 0);
    if (store) this.a = byte;
    this.f = flags;
    return byte;
  }

  sub8(value, carry = 0, store = true) {
    const old = this.a;
    const result = (old - value - carry) & 0x1ff;
    const byte = result & MASK8;
    const flags = (byte & (FLAG_S | FLAG_Y | FLAG_X)) |
      (byte === 0 ? FLAG_Z : 0) |
      (((old & 0x0f) - (value & 0x0f) - carry) < 0 ? FLAG_H : 0) |
      (((old ^ value) & (old ^ byte) & 0x80) ? FLAG_PV : 0) |
      FLAG_N |
      ((old < value + carry) ? FLAG_C : 0);
    if (store) this.a = byte;
    this.f = flags;
    return byte;
  }

  alu(operation, value) {
    switch (operation) {
      case 0: this.add8(value); break;
      case 1: this.add8(value, (this.f & FLAG_C) ? 1 : 0); break;
      case 2: this.sub8(value); break;
      case 3: this.sub8(value, (this.f & FLAG_C) ? 1 : 0); break;
      case 4:
        this.a &= value;
        this.f = (this.f & FLAG_C) | FLAG_H | ((this.a & (FLAG_S | FLAG_Y | FLAG_X)) |
          (this.a === 0 ? FLAG_Z : 0) | parityEven(this.a));
        break;
      case 5:
        this.a ^= value;
        this.f = (this.f & FLAG_C) | ((this.a & (FLAG_S | FLAG_Y | FLAG_X)) |
          (this.a === 0 ? FLAG_Z : 0) | parityEven(this.a));
        break;
      case 6:
        this.a |= value;
        this.f = (this.f & FLAG_C) | ((this.a & (FLAG_S | FLAG_Y | FLAG_X)) |
          (this.a === 0 ? FLAG_Z : 0) | parityEven(this.a));
        break;
      default: this.sub8(value, 0, false); break;
    }
    this.a &= MASK8;
    this.f &= MASK8;
  }

  add16(left, right, carry = 0, store = true) {
    const result = left + right + carry;
    const value = result & MASK16;
    const flags = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) |
      (((left & 0x0fff) + (right & 0x0fff) + carry) > 0x0fff ? FLAG_H : 0) |
      ((value & 0x8000) ? FLAG_S : 0) |
      (value === 0 ? FLAG_Z : 0) |
      ((~(left ^ right) & (left ^ value) & 0x8000) ? FLAG_PV : 0) |
      ((value >> 8) & FLAG_Y) |
      ((value >> 8) & FLAG_X) |
      (result > 0xffff ? FLAG_C : 0);
    if (store) {
      if (this.f & FLAG_N) this.f = flags | FLAG_N;
      else this.f = flags;
    }
    return value;
  }

  adc16(right) {
    const left = this.hl;
    const result = left + right + ((this.f & FLAG_C) ? 1 : 0);
    const value = result & MASK16;
    this.hl = value;
    this.f = ((value & 0x8000) ? FLAG_S : 0) |
      (value === 0 ? FLAG_Z : 0) |
      (((value >> 8) & FLAG_Y)) |
      (((value >> 8) & FLAG_X)) |
      ((((left & 0x0fff) + (right & 0x0fff) + ((this.f & FLAG_C) ? 1 : 0)) > 0x0fff) ? FLAG_H : 0) |
      ((~(left ^ right) & (left ^ value) & 0x8000) ? FLAG_PV : 0) |
      (result > 0xffff ? FLAG_C : 0);
  }

  sbc16(right) {
    const left = this.hl;
    const carry = (this.f & FLAG_C) ? 1 : 0;
    const result = (left - right - carry) & 0x1ffff;
    const value = result & MASK16;
    this.hl = value;
    this.f = ((value & 0x8000) ? FLAG_S : 0) |
      (value === 0 ? FLAG_Z : 0) |
      (((value >> 8) & FLAG_Y)) |
      (((value >> 8) & FLAG_X)) |
      ((((left & 0x0fff) - (right & 0x0fff) - carry) < 0) ? FLAG_H : 0) |
      (((left ^ right) & (left ^ value) & 0x8000) ? FLAG_PV : 0) |
      FLAG_N |
      ((left < right + carry) ? FLAG_C : 0);
  }

  inc8(value) {
    const result = (value + 1) & MASK8;
    this.f = (this.f & FLAG_C) |
      ((result & (FLAG_S | FLAG_Y | FLAG_X))) |
      (result === 0 ? FLAG_Z : 0) |
      ((result & 0x0f) === 0 ? FLAG_H : 0) |
      (result === 0x80 ? FLAG_PV : 0);
    return result;
  }

  dec8(value) {
    const result = (value - 1) & MASK8;
    this.f = (this.f & FLAG_C) | FLAG_N |
      ((result & (FLAG_S | FLAG_Y | FLAG_X))) |
      (result === 0 ? FLAG_Z : 0) |
      ((result & 0x0f) === 0x0f ? FLAG_H : 0) |
      (result === 0x7f ? FLAG_PV : 0);
    return result;
  }

  daa() {
    const oldA = this.a;
    const oldF = this.f;
    let correction = 0;
    let carry = (oldF & FLAG_C) !== 0;
    if ((oldF & FLAG_H) || (oldA & 0x0f) > 9) correction |= 0x06;
    if (carry || (oldA > 0x99)) {
      correction |= 0x60;
      carry = true;
    }
    let result;
    let halfCarry = false;
    if (oldF & FLAG_N) {
      result = (oldA - correction) & MASK8;
      halfCarry = (oldF & FLAG_H) !== 0 && (oldA & 0x0f) < 0x06;
    } else {
      result = (oldA + correction) & MASK8;
      halfCarry = (oldA & 0x0f) + (correction & 0x0f) > 0x0f;
    }
    this.a = result;
    this.f = (oldF & FLAG_N) |
      (result & (FLAG_S | FLAG_Y | FLAG_X)) |
      (result === 0 ? FLAG_Z : 0) |
      (halfCarry ? FLAG_H : 0) |
      (parityEven(result)) |
      (carry ? FLAG_C : 0);
  }

  serviceInterrupt(nmi = false) {
    this.halted = false;
    if (nmi) {
      this.iff2 = this.iff1;
      this.iff1 = false;
      this.nmiPending = false;
    } else {
      this.iff1 = false;
      this.iff2 = false;
      this.irqPending = false;
    }
    this.push16(this.pc);
    if (nmi) {
      this.pc = 0x66;
      return 11;
    }
    if (this.im === 2) {
      const vector = ((this.i << 8) | 0xff) & MASK16;
      this.pc = this.read16(vector);
      return 19;
    }
    this.pc = 0x38;
    return this.im === 0 ? 12 : 13;
  }

  step() {
    this.instructionCount++;
    if (this.nmiPending) return (this.lastCycles = this.serviceInterrupt(true));
    if (this.irqPending && this.iff1 && this.eiDelay === 0) {
      return (this.lastCycles = this.serviceInterrupt(false));
    }
    if (this.halted) {
      this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f);
      return (this.lastCycles = 4);
    }

    let opcode = this.fetchOpcode();
    let prefix = 0;
    let prefixCount = 0;
    while (opcode === 0xdd || opcode === 0xfd) {
      prefix = opcode;
      prefixCount++;
      opcode = this.fetchOpcode();
    }

    let cycles;
    if (opcode === 0xcb) cycles = this.executeCB(prefix);
    else if (opcode === 0xed) cycles = this.executeED();
    else cycles = this.executeBase(opcode, prefix);

    cycles += prefixCount * 4;
    if (this.eiDelay > 0) {
      this.eiDelay--;
      if (this.eiDelay === 0) {
        this.iff1 = true;
        this.iff2 = true;
      }
    }
    return (this.lastCycles = cycles & 0xffff);
  }

  executeCB(prefix) {
    let displacement = 0;
    let address = this.hl;
    const indexed = prefix === 0xdd || prefix === 0xfd;
    if (indexed) {
      displacement = this.fetch8();
      address = (this.getIndex(prefix) + sign8(displacement)) & MASK16;
    }
    const opcode = this.fetchOpcode();
    const operation = (opcode >> 3) & 7;
    const register = opcode & 7;
    const indexedOperation = indexed;
    const targetAddress = indexedOperation ? address : this.hl;
    const targetRegister = register;
    const value = indexedOperation || register === 6 ? this.read8(targetAddress) : this.getRegularRegister(targetRegister);
    let result = value;
    const isBit = opcode >= 0x40 && opcode <= 0x7f;
    let cycles = indexedOperation
      ? (isBit ? 16 : 19)
      : (register === 6 ? (isBit ? 12 : 15) : 8);

    if (opcode < 0x40) {
      let carry = 0;
      switch (operation) {
        case 0: carry = (value >> 7) & 1; result = ((value << 1) | carry) & MASK8; break;
        case 1: carry = value & 1; result = ((value >> 1) | (carry << 7)) & MASK8; break;
        case 2: carry = (value >> 7) & 1; result = ((value << 1) | ((this.f & FLAG_C) ? 1 : 0)) & MASK8; break;
        case 3: carry = value & 1; result = ((value >> 1) | (((this.f & FLAG_C) ? 1 : 0) << 7)) & MASK8; break;
        case 4: carry = (value >> 7) & 1; result = (value << 1) & MASK8; break;
        case 5: carry = value & 1; result = ((value >> 1) | (value & 0x80)) & MASK8; break;
        case 6: carry = (value >> 7) & 1; result = ((value << 1) | 1) & MASK8; break;
        case 7: carry = value & 1; result = (value >> 1) & MASK8; break;
      }
      this.f = (result & (FLAG_S | FLAG_Y | FLAG_X)) |
        (result === 0 ? FLAG_Z : 0) | parityEven(result) | (carry ? FLAG_C : 0);
    }

    if (opcode >= 0x40 && opcode <= 0x7f) {
      const bit = (opcode >> 3) & 7;
      const zero = (value & (1 << bit)) === 0;
      this.f = (this.f & FLAG_C) | FLAG_H |
        (zero ? (FLAG_Z | FLAG_PV) : 0) |
        ((bit === 7 && !zero) ? FLAG_S : 0) |
        (indexedOperation ? 0 : (value & (FLAG_Y | FLAG_X)));
      result = value;
    } else if (opcode >= 0x80 && opcode <= 0xbf) {
      result = value & ~(1 << ((opcode >> 3) & 7));
    } else if (opcode >= 0xc0) {
      result = value | (1 << ((opcode >> 3) & 7));
    }

    if (isBit) return cycles;

    if (indexedOperation) {
      this.write8(address, result);
      if (register !== 6) this.setRegularRegister(register, result);
    } else if (register === 6) {
      this.write8(this.hl, result);
    } else {
      this.setRegularRegister(register, result);
    }
    return cycles;
  }

  getRegularRegister(index) {
    switch (index) {
      case 0: return this.b;
      case 1: return this.c;
      case 2: return this.d;
      case 3: return this.e;
      case 4: return this.h;
      case 5: return this.l;
      case 6: return this.read8(this.hl);
      default: return this.a;
    }
  }

  setRegularRegister(index, value) {
    value &= MASK8;
    switch (index) {
      case 0: this.b = value; break;
      case 1: this.c = value; break;
      case 2: this.d = value; break;
      case 3: this.e = value; break;
      case 4: this.h = value; break;
      case 5: this.l = value; break;
      case 6: this.write8(this.hl, value); break;
      default: this.a = value; break;
    }
  }

  executeBase(opcode, prefix) {
    const indexed = prefix === 0xdd || prefix === 0xfd;
    const indexedMemory = indexed && INDEXED_MEMORY.has(opcode);
    const index = indexed ? this.getIndex(prefix) : this.hl;
    const displacement = indexedMemory ? this.fetch8() : 0;
    const indexedAddress = (index + sign8(displacement)) & MASK16;
    const regularHL = this.hl;

    const getRegister = (register) => {
      if (indexed && !indexedMemory && (register === 4 || register === 5)) {
        return register === 4 ? (index >> 8) & MASK8 : index & MASK8;
      }
      return this.getRegularRegister(register);
    };
    const setRegister = (register, value) => {
      if (indexed && !indexedMemory && (register === 4 || register === 5)) {
        const next = register === 4 ? ((value & MASK8) << 8) | (index & 0xff) : (index & 0xff00) | (value & MASK8);
        this.setIndex(prefix, next);
      } else {
        this.setRegularRegister(register, value);
      }
    };
    const getRM = (register) => register === 6 ? this.read8(indexedMemory ? indexedAddress : regularHL) : getRegister(register);
    const setRM = (register, value) => {
      if (register === 6) this.write8(indexedMemory ? indexedAddress : regularHL, value);
      else setRegister(register, value);
    };
    const memoryAccess = indexedMemory ? (opcode === 0x36 ? 5 : 8) : 0;

    if (opcode <= 0x3f) {
      if ((opcode & 0xcf) === 0x01) {
        const pair = (opcode >> 4) & 3;
        const value = this.fetch16();
        this.setPair(pair === 3 ? Pair.SP : pair === 2 ? Pair.HL : pair === 1 ? Pair.DE : Pair.BC, value, prefix);
        return 10;
      }
      if ((opcode & 0xcf) === 0x03) {
        const pair = (opcode >> 4) & 3;
        const target = pair === 3 ? Pair.SP : pair === 2 ? Pair.HL : pair === 1 ? Pair.DE : Pair.BC;
        this.setPair(target, this.getPair(target, prefix) + 1, prefix);
        return 6;
      }
      if ((opcode & 0xcf) === 0x0b) {
        const pair = (opcode >> 4) & 3;
        const target = pair === 3 ? Pair.SP : pair === 2 ? Pair.HL : pair === 1 ? Pair.DE : Pair.BC;
        this.setPair(target, this.getPair(target, prefix) - 1, prefix);
        return 6;
      }
      if ((opcode & 0xcf) === 0x09) {
        const pair = (opcode >> 4) & 3;
        const target = pair === 2 ? Pair.HL : pair === 1 ? Pair.DE : pair === 0 ? Pair.BC : Pair.SP;
        const left = indexed ? index : regularHL;
        const right = this.getPair(target, prefix);
        const result = left + right;
        this.setPair(Pair.HL, result & MASK16, prefix);
        this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) |
          (((left & 0x0fff) + (right & 0x0fff)) > 0x0fff ? FLAG_H : 0) |
          (((result >> 8) & FLAG_Y)) | (((result >> 8) & FLAG_X)) |
          (result > 0xffff ? FLAG_C : 0);
        return 11;
      }
      if ((opcode & 0xc7) === 0x04) {
        const register = (opcode >> 3) & 7;
        setRM(register, this.inc8(getRM(register)));
        return (register === 6 ? 11 : 4) + memoryAccess;
      }
      if ((opcode & 0xc7) === 0x05) {
        const register = (opcode >> 3) & 7;
        setRM(register, this.dec8(getRM(register)));
        return (register === 6 ? 11 : 4) + memoryAccess;
      }
      if ((opcode & 0xc7) === 0x06) {
        const register = (opcode >> 3) & 7;
        const value = this.fetch8();
        setRM(register, value);
        return (register === 6 ? 10 : 7) + memoryAccess;
      }

      switch (opcode) {
        case 0x00: return 4;
        case 0x02: this.write8(this.bc, this.a); return 7;
        case 0x07: {
          const carry = (this.a >> 7) & 1;
          this.a = ((this.a << 1) | carry) & MASK8;
          this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | (this.a & (FLAG_Y | FLAG_X)) | (carry ? FLAG_C : 0);
          return 4;
        }
        case 0x08: {
          const a = this.a; this.a = this.aAlt; this.aAlt = a;
          const f = this.f; this.f = this.fAlt; this.fAlt = f;
          return 4;
        }
        case 0x0a: this.a = this.read8(this.bc); return 7;
        case 0x0f: {
          const carry = this.a & 1;
          this.a = ((this.a >> 1) | (carry << 7)) & MASK8;
          this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | (this.a & (FLAG_Y | FLAG_X)) | (carry ? FLAG_C : 0);
          return 4;
        }
        case 0x10: {
          const displacement = sign8(this.fetch8());
          this.b = (this.b - 1) & MASK8;
          if (this.b !== 0) { this.pc = (this.pc + displacement) & MASK16; return 13; }
          return 8;
        }
        case 0x12: this.write8(this.de, this.a); return 7;
        case 0x17: {
          const carry = (this.a >> 7) & 1;
          this.a = ((this.a << 1) | ((this.f & FLAG_C) ? 1 : 0)) & MASK8;
          this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | (this.a & (FLAG_Y | FLAG_X)) | (carry ? FLAG_C : 0);
          return 4;
        }
        case 0x18: {
          const displacement = sign8(this.fetch8());
          this.pc = (this.pc + displacement) & MASK16;
          return 12;
        }
        case 0x1a: this.a = this.read8(this.de); return 7;
        case 0x1f: {
          const carry = this.a & 1;
          this.a = ((this.a >> 1) | (((this.f & FLAG_C) ? 1 : 0) << 7)) & MASK8;
          this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | (this.a & (FLAG_Y | FLAG_X)) | (carry ? FLAG_C : 0);
          return 4;
        }
        case 0x22: {
          const address = this.fetch16();
          this.write16(address, indexed ? index : regularHL);
          return 16;
        }
        case 0x27: this.daa(); return 4;
        case 0x2a: {
          const address = this.fetch16();
          const value = this.read16(address);
          if (indexed) this.setIndex(prefix, value); else this.hl = value;
          return 16;
        }
        case 0x2f:
          this.a = (~this.a) & MASK8;
          this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV | FLAG_C)) | FLAG_H | FLAG_N | (this.a & (FLAG_Y | FLAG_X));
          return 4;
        case 0x32: {
          const address = this.fetch16();
          this.write8(address, this.a);
          return 13;
        }
        case 0x37:
          this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | FLAG_C | (this.a & (FLAG_Y | FLAG_X));
          return 4;
        case 0x3a: {
          const address = this.fetch16();
          this.a = this.read8(address);
          return 13;
        }
        case 0x3f: {
          const oldCarry = (this.f & FLAG_C) ? FLAG_H : 0;
          this.f = (this.f & (FLAG_S | FLAG_Z | FLAG_PV)) | oldCarry |
            ((this.f & FLAG_C) ? 0 : FLAG_C) | (this.a & (FLAG_Y | FLAG_X));
          return 4;
        }
        case 0x20: case 0x28: case 0x30: case 0x38: {
          const displacement = sign8(this.fetch8());
          const condition = (opcode >> 3) & 3;
          if (this.condition(condition)) {
            this.pc = (this.pc + displacement) & MASK16;
            return 12;
          }
          return 7;
        }
        default: break;
      }
    }

    if (opcode >= 0x40 && opcode <= 0x7f) {
      if (opcode === 0x76) {
        this.halted = true;
        return 4;
      }
      const destination = (opcode >> 3) & 7;
      const source = opcode & 7;
      const value = getRM(source);
      setRM(destination, value);
      return (destination === 6 || source === 6 ? 7 : 4) + memoryAccess;
    }

    if (opcode >= 0x80 && opcode <= 0xbf) {
      const operation = (opcode >> 3) & 7;
      const source = opcode & 7;
      this.alu(operation, getRM(source));
      return (source === 6 ? 7 : 4) + memoryAccess;
    }

    switch (opcode) {
      case 0xc0: case 0xc8: case 0xd0: case 0xd8:
      case 0xe0: case 0xe8: case 0xf0: case 0xf8: {
        const condition = (opcode >> 3) & 7;
        if (this.condition(condition)) { this.pc = this.pop16(); return 11; }
        return 5;
      }
      case 0xc1: case 0xd1: case 0xe1: case 0xf1: {
        const pair = (opcode >> 4) & 3;
        const target = pair === 3 ? Pair.AF : pair === 2 ? Pair.HL : pair === 1 ? Pair.DE : Pair.BC;
        this.setPair(target, this.pop16(), prefix);
        return 10;
      }
      case 0xc2: case 0xca: case 0xd2: case 0xda:
      case 0xe2: case 0xea: case 0xf2: case 0xfa: {
        const address = this.fetch16();
        const condition = (opcode >> 3) & 7;
        if (this.condition(condition)) { this.pc = address; return 10; }
        return 10;
      }
      case 0xc3: this.pc = this.fetch16(); return 10;
      case 0xc4: case 0xcc: case 0xd4: case 0xdc:
      case 0xe4: case 0xec: case 0xf4: case 0xfc: {
        const address = this.fetch16();
        const condition = (opcode >> 3) & 7;
        if (this.condition(condition)) {
          this.push16(this.pc);
          this.pc = address;
          return 17;
        }
        return 10;
      }
      case 0xc5: case 0xd5: case 0xe5: case 0xf5: {
        const pair = (opcode >> 4) & 3;
        const target = pair === 3 ? Pair.AF : pair === 2 ? Pair.HL : pair === 1 ? Pair.DE : Pair.BC;
        this.push16(this.getPair(target, prefix, true));
        return 11;
      }
      case 0xc6: case 0xce: case 0xd6: case 0xde:
      case 0xe6: case 0xee: case 0xf6: case 0xfe: {
        const operation = (opcode >> 3) & 7;
        this.alu(operation, this.fetch8());
        return 7;
      }
      case 0xc9: this.pc = this.pop16(); return 10;
      case 0xcd: {
        const address = this.fetch16();
        this.push16(this.pc);
        this.pc = address;
        return 17;
      }
      case 0xd3: {
        const port = this.fetch8();
        this.io.writePort(port, this.a, (this.a << 8) | port);
        return 12;
      }
      case 0xdb: {
        const port = this.fetch8();
        this.a = this.io.readPort(port, (this.a << 8) | port) & MASK8;
        return 11;
      }
      case 0xd9: {
        let t = this.b; this.b = this.bAlt; this.bAlt = t;
        t = this.c; this.c = this.cAlt; this.cAlt = t;
        t = this.d; this.d = this.dAlt; this.dAlt = t;
        t = this.e; this.e = this.eAlt; this.eAlt = t;
        t = this.h; this.h = this.hAlt; this.hAlt = t;
        t = this.l; this.l = this.lAlt; this.lAlt = t;
        return 4;
      }
      case 0xe3: {
        const target = indexed ? index : regularHL;
        const stack = this.read16(this.sp);
        this.write16(this.sp, target);
        if (indexed) this.setIndex(prefix, stack); else this.hl = stack;
        return 19;
      }
      case 0xe9: this.pc = indexed ? index : regularHL; return 4;
      case 0xeb: {
        if (indexed) {
          const de = this.de;
          this.de = regularHL;
          this.hl = de;
        } else {
          const de = this.de;
          this.de = this.hl;
          this.hl = de;
        }
        return 4;
      }
      case 0xf3:
        this.iff1 = false;
        this.iff2 = false;
        this.eiDelay = 0;
        return 4;
      case 0xfb:
        this.eiDelay = 2;
        return 4;
      case 0xf9: this.sp = indexed ? index : regularHL; return 6;
      default:
        if ((opcode & 0xc7) === 0xc7) {
          this.push16(this.pc);
          this.pc = opcode & 0x38;
          return 11;
        }
        return 4;
    }
  }

  executeED() {
    const opcode = this.fetchOpcode();
    if ((opcode & 0xc7) === 0x40) {
      const register = (opcode >> 3) & 7;
      if (register !== 6) {
        const value = this.io.readPort(this.bc, this.bc) & MASK8;
        this.setRegularRegister(register, value);
        this.f = (this.f & FLAG_C) | (value & (FLAG_S | FLAG_Y | FLAG_X)) |
          (value === 0 ? FLAG_Z : 0) | parityEven(value);
        return 12;
      }
    }
    if (opcode === 0x70) {
      const value = this.io.readPort(this.bc, this.bc) & MASK8;
      this.f = (this.f & FLAG_C) | (value & (FLAG_S | FLAG_Y | FLAG_X)) |
        (value === 0 ? FLAG_Z : 0) | parityEven(value);
      return 12;
    }
    if ((opcode & 0xc7) === 0x41) {
      const register = (opcode >> 3) & 7;
      const value = register === 6 ? 0 : this.getRegularRegister(register);
      this.io.writePort(this.bc, value, this.bc);
      return 12;
    }

    switch (opcode) {
      case 0x42: case 0x52: case 0x62: case 0x72: {
        const pair = (opcode >> 4) & 3;
        const right = pair === 0 ? this.bc : pair === 1 ? this.de : pair === 2 ? this.hl : this.sp;
        this.sbc16(right);
        return 15;
      }
      case 0x4a: case 0x5a: case 0x6a: case 0x7a: {
        const pair = (opcode >> 4) & 3;
        const right = pair === 0 ? this.bc : pair === 1 ? this.de : pair === 2 ? this.hl : this.sp;
        this.adc16(right);
        return 15;
      }
      case 0x43: case 0x53: case 0x63: case 0x73: {
        const address = this.fetch16();
        const pair = (opcode >> 4) & 3;
        const value = pair === 0 ? this.bc : pair === 1 ? this.de : pair === 2 ? this.hl : this.sp;
        this.write16(address, value);
        return 20;
      }
      case 0x4b: case 0x5b: case 0x6b: case 0x7b: {
        const address = this.fetch16();
        const pair = (opcode >> 4) & 3;
        const value = this.read16(address);
        if (pair === 0) this.bc = value;
        else if (pair === 1) this.de = value;
        else if (pair === 2) this.hl = value;
        else this.sp = value;
        return 20;
      }
      case 0x44: case 0x4c: case 0x54: case 0x5c:
      case 0x64: case 0x6c: case 0x74: case 0x7c: {
        const old = this.a;
        this.a = 0;
        this.sub8(old);
        return 8;
      }
      case 0x45: case 0x4d: case 0x55: case 0x5d:
      case 0x65: case 0x6d: case 0x75: case 0x7d:
        this.pc = this.pop16();
        if ((opcode & 0x27) === 0x05 || (opcode & 0x27) === 0x21) {
          this.iff1 = this.iff2;
        }
        return 14;
      case 0x46: case 0x4e: case 0x56: case 0x5e:
      case 0x66: case 0x6e: case 0x76: case 0x7e: {
        if (opcode === 0x56 || opcode === 0x76) this.im = 1;
        else if (opcode === 0x5e || opcode === 0x7e) this.im = 2;
        else this.im = 0;
        return 8;
      }
      case 0x47: this.i = this.a; return 9;
      case 0x4f: this.r = this.a; return 9;
      case 0x57: case 0x5f: {
        this.a = opcode === 0x57 ? this.i : this.r;
        this.f = (this.f & FLAG_C) | (this.a & (FLAG_S | FLAG_Y | FLAG_X)) |
          (this.a === 0 ? FLAG_Z : 0) | (this.iff2 ? FLAG_PV : 0);
        return 9;
      }
      case 0x67: {
        const memory = this.read8(this.hl);
        const a = this.a;
        this.write8(this.hl, ((memory >> 4) | (a << 4)) & MASK8);
        this.a = (a & 0xf0) | (memory & 0x0f);
        this.f = (this.f & FLAG_C) | (this.a & (FLAG_S | FLAG_Y | FLAG_X)) |
          (this.a === 0 ? FLAG_Z : 0) | parityEven(this.a);
        return 18;
      }
      case 0x6f: {
        const memory = this.read8(this.hl);
        const a = this.a;
        this.write8(this.hl, ((memory << 4) | (a & 0x0f)) & MASK8);
        this.a = (a & 0xf0) | (memory >> 4);
        this.f = (this.f & FLAG_C) | (this.a & (FLAG_S | FLAG_Y | FLAG_X)) |
          (this.a === 0 ? FLAG_Z : 0) | parityEven(this.a);
        return 18;
      }
      case 0xa0: case 0xa1: case 0xa8: case 0xa9:
      case 0xb0: case 0xb1: case 0xb8: case 0xb9:
        return this.blockInstruction(opcode);
      case 0xa2: case 0xa3: case 0xaa: case 0xab:
      case 0xb2: case 0xb3: case 0xba: case 0xbb:
        return this.blockIOInstruction(opcode);
      default:
        return 8;
    }
  }

  blockInstruction(opcode) {
    const repeat = (opcode & 0x10) !== 0;
    const decrement = (opcode & 0x08) !== 0;
    const compare = (opcode & 3) === 1;
    const delta = decrement ? -1 : 1;
    let cycles = 16;

    if (!compare) {
      const value = this.read8(this.hl);
      this.write8(this.de, value);
      this.hl = (this.hl + delta) & MASK16;
      this.de = (this.de + delta) & MASK16;
      this.bc = (this.bc - 1) & MASK16;
      const n = (value + this.a) & MASK8;
      this.f = (this.f & (FLAG_C | FLAG_S | FLAG_Z)) |
        ((n & 0x08) << 2) | ((n & 0x02) << 2) |
        (this.bc !== 0 ? FLAG_PV : 0);
    } else {
      const value = this.read8(this.hl);
      const result = (this.a - value) & MASK8;
      const halfCarry = (this.a & 0x0f) < (value & 0x0f);
      this.hl = (this.hl + delta) & MASK16;
      this.bc = (this.bc - 1) & MASK16;
      const n = (result - (halfCarry ? 1 : 0)) & MASK8;
      this.f = (this.f & FLAG_C) | FLAG_N |
        (result & FLAG_S) | (result === 0 ? FLAG_Z : 0) |
        (halfCarry ? FLAG_H : 0) |
        ((n & 0x08) << 2) | ((n & 0x02) << 2) |
        (this.bc !== 0 ? FLAG_PV : 0);
    }

    if (repeat && this.bc !== 0 && (!compare || (this.f & FLAG_Z) === 0)) {
      this.pc = (this.pc - 2) & MASK16;
      cycles += 5;
    }
    return cycles;
  }

  blockIOInstruction(opcode) {
    const repeat = (opcode & 0x10) !== 0;
    const decrement = (opcode & 0x08) !== 0;
    const output = (opcode & 3) === 3;
    const delta = decrement ? -1 : 1;
    let value;
    if (output) {
      value = this.read8(this.hl);
      this.io.writePort(this.bc, value, this.bc);
    } else {
      value = this.io.readPort(this.bc, this.bc) & MASK8;
      this.write8(this.hl, value);
    }
    this.hl = (this.hl + delta) & MASK16;
    this.b = (this.b - 1) & MASK8;
    let flags = (this.b === 0 ? FLAG_Z : 0);
    if (value & 0x80) flags |= FLAG_N;
    this.f = flags;
    if (repeat && this.b !== 0) {
      this.pc = (this.pc - 2) & MASK16;
      return 21;
    }
    return 16;
  }
}

export const Flags = { FLAG_S, FLAG_Z, FLAG_Y, FLAG_H, FLAG_X, FLAG_PV, FLAG_N, FLAG_C };
