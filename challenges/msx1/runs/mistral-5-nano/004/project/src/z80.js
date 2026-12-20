export const FLAG = {
  C: 0x01,
  N: 0x02,
  P: 0x04,
  X3: 0x08,
  H: 0x10,
  X5: 0x20,
  Z: 0x40,
  S: 0x80,
};

const MASK16 = 0xffff;
const signed8 = (value) => (value << 24) >> 24;
const parity8 = (value) => {
  let x = value;
  x ^= x >>> 4;
  x ^= x >>> 2;
  x ^= x >>> 1;
  return (x & 1) ^ 1;
};

export class Z80 {
  constructor(machine) {
    this.machine = machine;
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
    this.a2 = 0;
    this.f2 = 0;
    this.b2 = 0;
    this.c2 = 0;
    this.d2 = 0;
    this.e2 = 0;
    this.h2 = 0;
    this.l2 = 0;
    this.ix = 0;
    this.iy = 0;
    this.sp = 0;
    this.pc = 0;
    this.i = 0;
    this.r = 0;
    this.iff1 = false;
    this.iff2 = false;
    this.interruptMode = 0;
    this.halted = false;
    this.eiDelay = 0;
    this.interruptPending = false;
    this.index = null;
    this.displacement = null;
    this.unknownOpcodes = new Set();
    this.instructions = 0;
  }

  read8(address) {
    return this.machine.read8(address & MASK16);
  }

  write8(address, value) {
    this.machine.write8(address & MASK16, value & 0xff);
  }

  read16(address) {
    const low = this.read8(address);
    const high = this.read8((address + 1) & MASK16);
    return low | (high << 8);
  }

  write16(address, value) {
    this.write8(address, value);
    this.write8(address + 1, value >>> 8);
  }

  fetch8() {
    const value = this.read8(this.pc);
    this.pc = (this.pc + 1) & MASK16;
    return value;
  }

  fetchOpcode() {
    const value = this.fetch8();
    this.r = (this.r + 1) & 0xff;
    return value;
  }

  fetch16() {
    const low = this.fetch8();
    const high = this.fetch8();
    return low | (high << 8);
  }

  getBC() { return (this.b << 8) | this.c; }
  getDE() { return (this.d << 8) | this.e; }
  getHL() { return (this.h << 8) | this.l; }
  getAF() { return (this.a << 8) | this.f; }
  setBC(value) { this.b = (value >>> 8) & 0xff; this.c = value & 0xff; }
  setDE(value) { this.d = (value >>> 8) & 0xff; this.e = value & 0xff; }
  setHL(value) { this.h = (value >>> 8) & 0xff; this.l = value & 0xff; }
  setAF(value) { this.a = (value >>> 8) & 0xff; this.f = value & 0xff; }

  flag(mask) { return (this.f & mask) !== 0; }
  setFlag(mask, enabled) {
    if (enabled) this.f |= mask;
    else this.f &= ~mask;
    this.f &= 0xff;
  }

  updateSZ53(value) {
    this.f = (this.f & ~0xe8) | (value & 0xa8) | (value === 0 ? FLAG.Z : 0);
    this.f &= 0xff;
  }

  set8Flags(value, carry, half, overflow, subtract = false) {
    this.f = (value & 0xa8) |
      (value === 0 ? FLAG.Z : 0) |
      (carry ? FLAG.C : 0) |
      (half ? FLAG.H : 0) |
      (overflow ? FLAG.P : 0) |
      (subtract ? FLAG.N : 0);
    this.f &= 0xff;
  }

  setLogicFlags(value, half = false, preserveCarry = false) {
    const carry = preserveCarry && this.flag(FLAG.C);
    this.f = (value & 0xa8) |
      (value === 0 ? FLAG.Z : 0) |
      (parity8(value) ? FLAG.P : 0) |
      (half ? FLAG.H : 0) |
      (carry ? FLAG.C : 0);
    this.f &= 0xff;
  }

  set16Flags(value, carry, half, overflow, subtract = false) {
    const result = value & MASK16;
    this.f = ((result >>> 8) & 0x28) |
      (result === 0 ? FLAG.Z : 0) |
      ((result & 0x8000) ? FLAG.S : 0) |
      (carry ? FLAG.C : 0) |
      (half ? FLAG.H : 0) |
      (overflow ? FLAG.P : 0) |
      (subtract ? FLAG.N : 0);
    this.f &= 0xff;
  }

  getIndex() { return this.index === 'iy' ? this.iy : this.ix; }
  setIndex(value) {
    value &= MASK16;
    if (this.index === 'iy') this.iy = value;
    else this.ix = value;
  }

  memoryAddress() {
    if (this.index && this.displacement === null) {
      this.displacement = signed8(this.fetch8());
    }
    if (this.index) return (this.getIndex() + this.displacement) & MASK16;
    return this.getHL();
  }

  getR(register, indexed = false) {
    switch (register & 7) {
      case 0: return this.b;
      case 1: return this.c;
      case 2: return this.d;
      case 3: return this.e;
      case 4: return indexed && this.index ? (this.getIndex() >>> 8) & 0xff : this.h;
      case 5: return indexed && this.index ? this.getIndex() & 0xff : this.l;
      case 6: return this.read8(this.memoryAddress());
      default: return this.a;
    }
  }

  setR(register, value, indexed = false) {
    value &= 0xff;
    switch (register & 7) {
      case 0: this.b = value; break;
      case 1: this.c = value; break;
      case 2: this.d = value; break;
      case 3: this.e = value; break;
      case 4:
        if (indexed && this.index) this.setIndex((this.getIndex() & 0x00ff) | (value << 8));
        else this.h = value;
        break;
      case 5:
        if (indexed && this.index) this.setIndex((this.getIndex() & 0xff00) | value);
        else this.l = value;
        break;
      case 6: this.write8(this.memoryAddress(), value); break;
      default: this.a = value; break;
    }
  }

  getPair(pair, indexed = false, af = false) {
    switch (pair & 3) {
      case 0: return this.getBC();
      case 1: return this.getDE();
      case 2: return indexed && this.index ? this.getIndex() : this.getHL();
      default: return af ? this.getAF() : this.sp;
    }
  }

  setPair(pair, value, indexed = false, af = false) {
    value &= MASK16;
    switch (pair & 3) {
      case 0: this.setBC(value); break;
      case 1: this.setDE(value); break;
      case 2:
        if (indexed && this.index) this.setIndex(value);
        else this.setHL(value);
        break;
      default:
        if (af) this.setAF(value);
        else this.sp = value;
        break;
    }
  }

  push(value) {
    this.sp = (this.sp - 1) & MASK16;
    this.write8(this.sp, value >>> 8);
    this.sp = (this.sp - 1) & MASK16;
    this.write8(this.sp, value);
  }

  pop() {
    const low = this.read8(this.sp);
    this.sp = (this.sp + 1) & MASK16;
    const high = this.read8(this.sp);
    this.sp = (this.sp + 1) & MASK16;
    return low | (high << 8);
  }

  alu(operation, value) {
    const a = this.a;
    const carry = this.flag(FLAG.C) ? 1 : 0;
    let result = 0;
    let half = false;
    let overflow = false;
    let subtract = false;
    switch (operation) {
      case 0: { // ADD
        result = (a + value) & 0xff;
        half = ((a & 15) + (value & 15)) > 15;
        overflow = ((~(a ^ value) & (a ^ result) & 0x80) !== 0);
        this.set8Flags(result, a + value > 255, half, overflow);
        break;
      }
      case 1: { // ADC
        result = (a + value + carry) & 0xff;
        half = ((a & 15) + (value & 15) + carry) > 15;
        overflow = ((~(a ^ value) & (a ^ result) & 0x80) !== 0);
        this.set8Flags(result, a + value + carry > 255, half, overflow);
        break;
      }
      case 2: // SUB
      case 7: { // CP
        result = (a - value) & 0xff;
        half = (a & 15) < (value & 15);
        overflow = (((a ^ value) & (a ^ result) & 0x80) !== 0);
        subtract = true;
        this.set8Flags(result, a < value, half, overflow, true);
        if (operation === 7) {
          this.f = (this.f & ~0x28) | (value & 0x28);
        } else {
          this.a = result;
        }
        return;
      }
      case 3: { // SBC
        result = (a - value - carry) & 0xff;
        half = (a & 15) < ((value & 15) + carry);
        overflow = (((a ^ value) & (a ^ result) & 0x80) !== 0);
        subtract = true;
        this.set8Flags(result, a - value - carry < 0, half, overflow, true);
        break;
      }
      case 4:
        this.a = a & value;
        this.setLogicFlags(this.a, true);
        return;
      case 5:
        this.a = a ^ value;
        this.setLogicFlags(this.a);
        return;
      case 6:
        this.a = a | value;
        this.setLogicFlags(this.a);
        return;
    }
    this.a = result;
  }

  inc8(value) {
    const result = (value + 1) & 0xff;
    this.f = (this.f & FLAG.C) | (result & 0xa8) |
      (result === 0 ? FLAG.Z : 0) |
      ((value & 15) === 15 ? FLAG.H : 0) |
      (value === 0x7f ? FLAG.P : 0);
    return result;
  }

  dec8(value) {
    const result = (value - 1) & 0xff;
    this.f = (this.f & FLAG.C) | (result & 0xa8) | FLAG.N |
      (result === 0 ? FLAG.Z : 0) |
      ((value & 15) === 0 ? FLAG.H : 0) |
      (value === 0x80 ? FLAG.P : 0);
    return result;
  }

  add16(left, right, carry = 0, subtract = false) {
    const wide = subtract ? left - right - carry : left + right + carry;
    const result = wide & MASK16;
    const half = subtract
      ? (left & 0x0fff) < ((right & 0x0fff) + carry)
      : (left & 0x0fff) + (right & 0x0fff) + carry > 0x0fff;
    const overflow = subtract
      ? ((left ^ right) & (left ^ result) & 0x8000) !== 0
      : (~(left ^ right) & (left ^ result) & 0x8000) !== 0;
    this.set16Flags(result, wide < 0 || wide > 0xffff, half, overflow, subtract);
    return result;
  }

  rotateLeft(value, throughCarry = false) {
    const carry = this.flag(FLAG.C) ? 1 : 0;
    const result = throughCarry ? ((value << 1) | carry) & 0xff : ((value << 1) | (value >>> 7)) & 0xff;
    this.setFlag(FLAG.C, (value & 0x80) !== 0);
    return result;
  }

  rotateRight(value, throughCarry = false) {
    const carry = this.flag(FLAG.C) ? 1 : 0;
    const result = throughCarry ? ((value >>> 1) | (carry << 7)) & 0xff : ((value >>> 1) | (value << 7)) & 0xff;
    this.setFlag(FLAG.C, (value & 1) !== 0);
    return result;
  }

  daa() {
    let correction = 0;
    let carry = this.flag(FLAG.C);
    if (this.flag(FLAG.H) || (this.a & 15) > 9) correction |= 0x06;
    if (carry || this.a > 0x99) {
      correction |= 0x60;
      carry = true;
    }
    const oldA = this.a;
    this.a = this.flag(FLAG.N) ? (this.a - correction) & 0xff : (this.a + correction) & 0xff;
    const half = this.flag(FLAG.N)
      ? (this.flag(FLAG.H) && (oldA & 15) < 6)
      : ((oldA & 15) + (correction & 15) > 15);
    this.f = (this.f & FLAG.N) | (this.a & 0xa8) |
      (this.a === 0 ? FLAG.Z : 0) |
      (parity8(this.a) ? FLAG.P : 0) |
      (half ? FLAG.H : 0) |
      (carry ? FLAG.C : 0);
  }

  execCB(opcode, indexed = false, address = null) {
    const register = opcode & 7;
    const group = opcode >>> 6;
    const operation = (opcode >>> 3) & 7;
    let value = indexed ? this.read8(address) : this.getR(register, false);
    let result = value;
    let cycles = indexed ? 23 : (register === 6 ? 15 : 8);
    if (group === 0) {
      switch (operation) {
        case 0: result = this.rotateLeft(value); break;
        case 1: result = this.rotateRight(value); break;
        case 2: result = this.rotateLeft(value, true); break;
        case 3: result = this.rotateRight(value, true); break;
        case 4:
          result = (value << 1) & 0xff;
          this.setFlag(FLAG.C, (value & 0x80) !== 0);
          break;
        case 5:
          result = ((value >>> 1) | (value & 0x80)) & 0xff;
          this.setFlag(FLAG.C, (value & 1) !== 0);
          break;
        case 6:
          result = ((value << 1) | 1) & 0xff;
          this.setFlag(FLAG.C, (value & 0x80) !== 0);
          break;
        case 7:
          result = (value >>> 1) & 0xff;
          this.setFlag(FLAG.C, (value & 1) !== 0);
          break;
      }
      this.setLogicFlags(result, false, true);
      if (!indexed) this.setR(register, result, false);
      else this.write8(address, result);
    } else if (group === 1) { // BIT
      const bit = operation;
      const enabled = (value & (1 << bit)) !== 0;
      this.f = (this.f & FLAG.C) | FLAG.H |
        (!enabled ? (FLAG.Z | FLAG.P) : 0) |
        (bit === 7 && enabled ? FLAG.S : 0) |
        (value & 0x28);
      cycles = indexed ? 20 : (register === 6 ? 12 : 8);
    } else if (group === 2) { // RES
      result = value & ~(1 << operation);
      if (!indexed) this.setR(register, result, false);
      else this.write8(address, result);
      cycles = indexed ? 23 : (register === 6 ? 15 : 8);
    } else { // SET
      result = value | (1 << operation);
      if (!indexed) this.setR(register, result, false);
      else this.write8(address, result);
      cycles = indexed ? 23 : (register === 6 ? 15 : 8);
    }
    if (indexed && group !== 1 && (opcode & 7) !== 6) {
      // The undocumented indexed form also copies the result to a register.
      const target = opcode & 7;
      if (target <= 5 || target === 7) this.setR(target, result, false);
    }
    return cycles;
  }

  execIndexedCB(index, displacement, opcode) {
    const address = (this.getIndexFor(index) + displacement) & MASK16;
    return this.execCB(opcode, true, address);
  }

  getIndexFor(index) { return index === 'iy' ? this.iy : this.ix; }

  execED() {
    const opcode = this.fetchOpcode();
    if (opcode >= 0x40 && opcode <= 0x7f) {
      const register = (opcode >>> 3) & 7;
      const operation = opcode & 7;
      if (operation === 0) { // IN r,(C)
        const value = this.machine.readPort(this.getBC());
        if (register !== 6) this.setR(register, value, false);
        this.f = (this.f & FLAG.C) | (value & 0xa8) |
          (value === 0 ? FLAG.Z : 0) | (parity8(value) ? FLAG.P : 0);
        return 12;
      }
      if (operation === 1) { // OUT (C),r
        const value = register === 6 ? 0 : this.getR(register, false);
        this.machine.writePort(this.getBC(), value);
        return 12;
      }
      if ((opcode & 0xcf) === 0x42 || (opcode & 0xcf) === 0x4a) { // SBC/ADC HL,rr
        const pair = (opcode >>> 4) & 3;
        const right = this.getPair(pair, false, false);
        const left = this.getHL();
        const carry = this.flag(FLAG.C) ? 1 : 0;
        const subtract = (opcode & 0x08) === 0;
        const result = this.add16(left, right, carry, subtract);
        this.setHL(result);
        return 15;
      }
    }
    switch (opcode) {
      case 0x43: case 0x53: case 0x63: case 0x73: {
        const pair = (opcode >>> 4) & 3;
        const address = this.fetch16();
        this.write16(address, this.getPair(pair, false, false));
        return 20;
      }
      case 0x4b: case 0x5b: case 0x6b: case 0x7b: {
        const pair = (opcode >>> 4) & 3;
        const address = this.fetch16();
        this.setPair(pair, this.read16(address), false, false);
        return 20;
      }
      case 0x44: case 0x4c: case 0x54: case 0x5c:
      case 0x64: case 0x6c: case 0x74: case 0x7c: {
        const value = this.a;
        this.a = 0;
        this.alu(2, value);
        return 8;
      }
      case 0x45: case 0x4d: case 0x55: case 0x5d:
      case 0x65: case 0x6d: case 0x75: case 0x7d:
        this.pc = this.pop();
        this.iff1 = this.iff2;
        return 14;
      case 0x46: case 0x4e: case 0x66: case 0x6e:
        this.interruptMode = 0;
        return 8;
      case 0x56: case 0x76:
        this.interruptMode = 1;
        return 8;
      case 0x5e: case 0x7e:
        this.interruptMode = 2;
        return 8;
      case 0x47: this.i = this.a; return 9;
      case 0x4f: this.r = this.a; return 9;
      case 0x57: case 0x5f: {
        const value = opcode === 0x57 ? this.i : this.r;
        this.a = value;
        this.f = (this.f & FLAG.C) | (value & 0xa8) |
          (value === 0 ? FLAG.Z : 0) | (this.iff2 ? FLAG.P : 0);
        return 9;
      }
      case 0x67: { // RRD
        const memory = this.read8(this.getHL());
        const newMemory = (this.a << 4) | (memory >>> 4);
        this.a = (this.a & 0xf0) | (memory & 15);
        this.write8(this.getHL(), newMemory);
        this.setLogicFlags(this.a, false, true);
        return 18;
      }
      case 0x6f: { // RLD
        const memory = this.read8(this.getHL());
        const newMemory = (memory << 4) | (this.a & 15);
        this.a = (this.a & 0xf0) | (memory >>> 4);
        this.write8(this.getHL(), newMemory);
        this.setLogicFlags(this.a, false, true);
        return 18;
      }
      case 0xa0: case 0xa8: case 0xb0: case 0xb8: { // LDI/LDD/LDIR/LDDR
        const value = this.read8(this.getHL());
        this.write8(this.getDE(), value);
        this.setBC((this.getBC() - 1) & MASK16);
        const forward = (opcode & 8) === 0;
        this.setHL((this.getHL() + (forward ? 1 : -1)) & MASK16);
        this.setDE((this.getDE() + (forward ? 1 : -1)) & MASK16);
        this.f = (this.f & (FLAG.S | FLAG.Z | FLAG.C)) |
          (this.getBC() !== 0 ? FLAG.P : 0);
        const repeat = (opcode & 0x10) && this.getBC() !== 0;
        if (repeat) this.pc = (this.pc - 2) & MASK16;
        return repeat ? 21 : 16;
      }
      case 0xa1: case 0xa9: case 0xb1: case 0xb9: { // CPI/CPD/CPIR/CPDR
        const value = this.read8(this.getHL());
        const result = (this.a - value) & 0xff;
        const half = (this.a & 15) < (value & 15);
        this.setBC((this.getBC() - 1) & MASK16);
        const forward = (opcode & 8) === 0;
        this.setHL((this.getHL() + (forward ? 1 : -1)) & MASK16);
        this.f = (this.f & FLAG.C) | FLAG.N | (result & 0xa8) |
          (result === 0 ? FLAG.Z : 0) |
          (half ? FLAG.H : 0) | (this.getBC() !== 0 ? FLAG.P : 0);
        const repeat = (opcode & 0x10) && result !== 0 && this.getBC() !== 0;
        if (repeat) this.pc = (this.pc - 2) & MASK16;
        return repeat ? 21 : 16;
      }
      case 0xa2: case 0xaa: case 0xb2: case 0xba: { // INI/IND/INIR/INDR
        const value = this.machine.readPort(this.getBC());
        this.write8(this.getHL(), value);
        this.b = (this.b - 1) & 0xff;
        const forward = (opcode & 8) === 0;
        this.setHL((this.getHL() + (forward ? 1 : -1)) & MASK16);
        this.setFlag(FLAG.Z, this.b === 0);
        this.setFlag(FLAG.N, (value & 0x80) !== 0);
        return (opcode & 0x10) && this.b !== 0 ? (this.pc = (this.pc - 2) & MASK16, 21) : 16;
      }
      case 0xa3: case 0xab: case 0xb3: case 0xbb: { // OUTI/OUTD/OTIR/OTDR
        const value = this.read8(this.getHL());
        this.machine.writePort(this.getBC(), value);
        this.b = (this.b - 1) & 0xff;
        const forward = (opcode & 8) === 0;
        this.setHL((this.getHL() + (forward ? 1 : -1)) & MASK16);
        this.setFlag(FLAG.Z, this.b === 0);
        this.setFlag(FLAG.N, (value & 0x80) !== 0);
        return (opcode & 0x10) && this.b !== 0 ? (this.pc = (this.pc - 2) & MASK16, 21) : 16;
      }
      default:
        this.unknownOpcodes.add(`ED ${opcode.toString(16).padStart(2, '0')}`);
        return 4;
    }
  }

  conditionForOpcode(opcode) {
    const condition = ((opcode >>> 3) & 3) | ((opcode & 0x20) ? 4 : 0);
    switch (condition) {
      case 0: return !this.flag(FLAG.Z);
      case 1: return this.flag(FLAG.Z);
      case 2: return !this.flag(FLAG.C);
      case 3: return this.flag(FLAG.C);
      case 4: return !this.flag(FLAG.P);
      case 5: return this.flag(FLAG.P);
      case 6: return !this.flag(FLAG.S);
      default: return this.flag(FLAG.S);
    }
  }

  execMain(opcode) {
    const index = this.index;
    const indexed = index !== null;
    if (opcode >= 0x40 && opcode <= 0x7f) {
      if (opcode === 0x76) {
        this.halted = true;
        return 4;
      }
      const destination = (opcode >>> 3) & 7;
      const source = opcode & 7;
      const memoryOperand = destination === 6 || source === 6;
      const value = this.getR(source, indexed && !memoryOperand);
      this.setR(destination, value, indexed && !memoryOperand);
      return destination === 6 || source === 6 ? (indexed ? 19 : 7) : (indexed ? 8 : 4);
    }
    if (opcode >= 0x80 && opcode <= 0xbf) {
      const source = opcode & 7;
      const operation = (opcode >>> 3) & 7;
      const value = this.getR(source, indexed);
      this.alu(operation, value);
      return source === 6 ? (indexed ? 19 : 7) : (indexed ? 8 : 4);
    }
    if ((opcode & 0xc7) === 0x04) { // INC r
      const register = (opcode >>> 3) & 7;
      const value = this.getR(register, indexed);
      this.setR(register, this.inc8(value), indexed);
      return register === 6 ? (indexed ? 23 : 11) : (indexed ? 8 : 4);
    }
    if ((opcode & 0xc7) === 0x05) { // DEC r
      const register = (opcode >>> 3) & 7;
      const value = this.getR(register, indexed);
      this.setR(register, this.dec8(value), indexed);
      return register === 6 ? (indexed ? 23 : 11) : (indexed ? 8 : 4);
    }
    if ((opcode & 0xc7) === 0x06) { // LD r,n
      const register = (opcode >>> 3) & 7;
      if (register === 6 && indexed) {
        const address = this.memoryAddress();
        const value = this.fetch8();
        this.write8(address, value);
        return 19;
      }
      const value = this.fetch8();
      this.setR(register, value, indexed);
      return register === 6 ? (indexed ? 19 : 10) : (indexed ? 11 : 7);
    }
    if ((opcode & 0xcf) === 0x01) { // LD rr,nn
      const pair = (opcode >>> 4) & 3;
      const value = this.fetch16();
      this.setPair(pair, value, indexed, false);
      return indexed && pair === 2 ? 14 : 10;
    }
    if ((opcode & 0xcf) === 0x03) { // INC rr
      const pair = (opcode >>> 4) & 3;
      this.setPair(pair, this.getPair(pair, indexed, false) + 1, indexed, false);
      return indexed && pair === 2 ? 10 : 6;
    }
    if ((opcode & 0xcf) === 0x0b) { // DEC rr
      const pair = (opcode >>> 4) & 3;
      this.setPair(pair, this.getPair(pair, indexed, false) - 1, indexed, false);
      return indexed && pair === 2 ? 10 : 6;
    }
    if ((opcode & 0xcf) === 0x09) { // ADD HL,rr / ADD IX,rr
      const pair = (opcode >>> 4) & 3;
      const left = indexed && index ? this.getIndex() : this.getHL();
      const right = this.getPair(pair, indexed && pair === 2, false);
      const preservedFlags = this.f & (FLAG.S | FLAG.Z | FLAG.P);
      const result = this.add16(left, right);
      this.f = (this.f & ~(FLAG.S | FLAG.Z | FLAG.P)) | preservedFlags;
      if (indexed && index) this.setIndex(result);
      else this.setHL(result);
      return indexed && index ? 15 : 11;
    }
    if ((opcode & 0xcf) === 0xc1) { // POP rr
      const pair = (opcode >>> 4) & 3;
      this.setPair(pair, this.pop(), indexed, true);
      return indexed && pair === 2 ? 14 : 10;
    }
    if ((opcode & 0xcf) === 0xc5) { // PUSH rr
      const pair = (opcode >>> 4) & 3;
      this.push(this.getPair(pair, indexed, true));
      return indexed && pair === 2 ? 15 : 11;
    }
    if ((opcode & 0xc7) === 0xc7) { // RST
      this.push(this.pc);
      this.pc = opcode & 0x38;
      return 11;
    }

    switch (opcode) {
      case 0x00: return 4;
      case 0x08:
        [this.a, this.a2] = [this.a2, this.a];
        [this.f, this.f2] = [this.f2, this.f];
        return 4;
      case 0x10: {
        const displacement = signed8(this.fetch8());
        this.b = (this.b - 1) & 0xff;
        if (this.b !== 0) {
          this.pc = (this.pc + displacement) & MASK16;
          return 13;
        }
        return 8;
      }
      case 0x18: {
        const displacement = signed8(this.fetch8());
        this.pc = (this.pc + displacement) & MASK16;
        return 12;
      }
      case 0x20: case 0x28: case 0x30: case 0x38: {
        const displacement = signed8(this.fetch8());
        const condition = opcode === 0x20 ? !this.flag(FLAG.Z) : opcode === 0x28 ? this.flag(FLAG.Z) : opcode === 0x30 ? !this.flag(FLAG.C) : this.flag(FLAG.C);
        if (condition) {
          this.pc = (this.pc + displacement) & MASK16;
          return 12;
        }
        return 7;
      }
      case 0x02: this.write8(this.getBC(), this.a); return 7;
      case 0x12: this.write8(this.getDE(), this.a); return 7;
      case 0x0a: this.a = this.read8(this.getBC()); return 7;
      case 0x1a: this.a = this.read8(this.getDE()); return 7;
      case 0x07:
        this.a = this.rotateLeft(this.a);
        this.f = (this.f & (FLAG.S | FLAG.Z | FLAG.P | FLAG.C)) | (this.a & 0x28);
        return 4;
      case 0x0f:
        this.a = this.rotateRight(this.a);
        this.f = (this.f & (FLAG.S | FLAG.Z | FLAG.P | FLAG.C)) | (this.a & 0x28);
        return 4;
      case 0x17:
        this.a = this.rotateLeft(this.a, true);
        this.f = (this.f & (FLAG.S | FLAG.Z | FLAG.P | FLAG.C)) | (this.a & 0x28);
        return 4;
      case 0x1f:
        this.a = this.rotateRight(this.a, true);
        this.f = (this.f & (FLAG.S | FLAG.Z | FLAG.P | FLAG.C)) | (this.a & 0x28);
        return 4;
      case 0x22: {
        const address = this.fetch16();
        this.write16(address, indexed && index ? this.getIndex() : this.getHL());
        return indexed && index ? 20 : 16;
      }
      case 0x2a: {
        const address = this.fetch16();
        const value = this.read16(address);
        if (indexed && index) this.setIndex(value);
        else this.setHL(value);
        return indexed && index ? 20 : 16;
      }
      case 0x32: this.write8(this.fetch16(), this.a); return 13;
      case 0x3a: this.a = this.read8(this.fetch16()); return 13;
      case 0x27: this.daa(); return 4;
      case 0x2f:
        this.a ^= 0xff;
        this.setFlag(FLAG.H, true);
        this.setFlag(FLAG.N, true);
        return 4;
      case 0x37:
        this.setFlag(FLAG.C, true);
        this.setFlag(FLAG.H, false);
        this.setFlag(FLAG.N, false);
        return 4;
      case 0x3f: {
        const carry = this.flag(FLAG.C);
        this.setFlag(FLAG.C, !carry);
        this.setFlag(FLAG.H, carry);
        this.setFlag(FLAG.N, false);
        return 4;
      }
      case 0xc3: this.pc = this.fetch16(); return 10;
      case 0xc2: case 0xca: case 0xd2: case 0xda:
      case 0xe2: case 0xea: case 0xf2: case 0xfa: {
        const address = this.fetch16();
        if (this.conditionForOpcode(opcode)) this.pc = address;
        return 10;
      }
      case 0xc9: this.pc = this.pop(); return 10;
      case 0xc0: case 0xc8: case 0xd0: case 0xd8:
      case 0xe0: case 0xe8: case 0xf0: case 0xf8: {
        if (this.conditionForOpcode(opcode)) {
          this.pc = this.pop();
          return 11;
        }
        return 5;
      }
      case 0xcd: {
        const address = this.fetch16();
        this.push(this.pc);
        this.pc = address;
        return 17;
      }
      case 0xc4: case 0xcc: case 0xd4: case 0xdc:
      case 0xe4: case 0xec: case 0xf4: case 0xfc: {
        const address = this.fetch16();
        if (this.conditionForOpcode(opcode)) {
          this.push(this.pc);
          this.pc = address;
          return 17;
        }
        return 10;
      }
      case 0xc6: case 0xce: case 0xd6: case 0xde:
      case 0xe6: case 0xee: case 0xf6: case 0xfe: {
        const operation = (opcode >>> 3) & 7;
        this.alu(operation, this.fetch8());
        return 7;
      }
      case 0xd9:
        [this.b, this.b2] = [this.b2, this.b];
        [this.c, this.c2] = [this.c2, this.c];
        [this.d, this.d2] = [this.d2, this.d];
        [this.e, this.e2] = [this.e2, this.e];
        [this.h, this.h2] = [this.h2, this.h];
        [this.l, this.l2] = [this.l2, this.l];
        return 4;
      case 0xd3: {
        const value = this.a;
        const port = ((value << 8) | this.fetch8()) & MASK16;
        this.machine.writePort(port, value);
        return 11;
      }
      case 0xdb: {
        const port = ((this.a << 8) | this.fetch8()) & MASK16;
        this.a = this.machine.readPort(port);
        return 11;
      }
      case 0xe9: this.pc = indexed && index ? this.getIndex() : this.getHL(); return indexed ? 8 : 4;
      case 0xeb:
        [this.d, this.h] = [this.h, this.d];
        [this.e, this.l] = [this.l, this.e];
        return 4;
      case 0xe3: {
        const value = this.pop();
        this.push(indexed && index ? this.getIndex() : this.getHL());
        if (indexed && index) this.setIndex(value);
        else this.setHL(value);
        return indexed && index ? 23 : 19;
      }
      case 0xf3:
        this.iff1 = false;
        this.iff2 = false;
        this.eiDelay = 0;
        return 4;
      case 0xfb:
        this.eiDelay = 2;
        return 4;
      case 0xf9:
        this.sp = indexed && index ? this.getIndex() : this.getHL();
        return indexed && index ? 10 : 6;
      case 0xdd: case 0xfd: case 0xed: case 0xcb:
        this.unknownOpcodes.add(`unexpected ${opcode.toString(16)}`);
        return 4;
      default:
        this.unknownOpcodes.add(opcode.toString(16).padStart(2, '0'));
        return 4;
    }
  }

  step() {
    if (this.halted) {
      if (this.interruptPending && this.iff1) return this.serviceInterrupt();
      this.r = (this.r + 1) & 0xff;
      return 4;
    }
    if (this.interruptPending && this.iff1 && this.eiDelay === 0) {
      return this.serviceInterrupt();
    }

    let opcode = this.fetchOpcode();
    let index = null;
    if (opcode === 0xdd || opcode === 0xfd) {
      index = opcode === 0xdd ? 'ix' : 'iy';
      opcode = this.fetchOpcode();
      while (opcode === 0xdd || opcode === 0xfd) {
        index = opcode === 0xdd ? 'ix' : 'iy';
        opcode = this.fetchOpcode();
      }
    }
    this.index = opcode === 0xed ? null : index;
    this.displacement = null;
    let cycles;
    if (opcode === 0xcb && index) {
      const displacement = signed8(this.fetch8());
      const cbOpcode = this.fetchOpcode();
      cycles = this.execIndexedCB(index, displacement, cbOpcode);
    } else if (opcode === 0xcb) {
      cycles = this.execCB(this.fetchOpcode(), false);
    } else if (opcode === 0xed) {
      cycles = this.execED();
    } else {
      cycles = this.execMain(opcode);
    }
    this.index = null;
    this.displacement = null;
    this.instructions++;
    if (this.eiDelay > 0) {
      this.eiDelay--;
      if (this.eiDelay === 0) {
        this.iff1 = true;
        this.iff2 = true;
      }
    }
    return cycles;
  }

  serviceInterrupt() {
    this.interruptPending = false;
    this.halted = false;
    this.iff1 = false;
    this.iff2 = false;
    this.eiDelay = 0;
    this.push(this.pc);
    if (this.interruptMode === 2) {
      const vector = ((this.i << 8) | 0xff) & MASK16;
      this.pc = this.read16(vector);
      return 19;
    }
    this.pc = 0x0038;
    return 13;
  }
}
