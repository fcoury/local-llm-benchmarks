// MSX1 machine: Z80 bus, 4 primary slots (16K pages) with cartridge mappers,
// PPI8255 (ports A8-AB), VDP (98/99), PSG (A0/A1), keyboard matrix, video timing.
'use strict';

import { Z80 } from './z80.js';
import { VDP, COLORS, PAL } from './vdp.js';
import { PSG } from './psg.js';

export { COLORS, PAL };

export const CPU_CLOCK = 3579545;
export const CYCLES_PER_LINE = 228;
export const LINES_PER_FRAME = 262;
export const CYCLES_PER_FRAME = CYCLES_PER_LINE * LINES_PER_FRAME; // 59736
export const FPS = CPU_CLOCK / CYCLES_PER_FRAME; // ~59.92

// =====================================================================
// Mappers: operate on CPU addresses 0x0000-0xFFFF (only called for cart slot pages).
// =====================================================================
class Mapper {
  constructor(rom) { this.rom = rom; this.ioRead = null; this.ioWrite = null; }
  read(addr) { return 0xff; }
  write(addr, v) {}
}

// Linear: cartridge pages are fixed: 4000-7FFF = rom[0..0x3FFF], 8000-BFFF = rom[0x4000..0x7FFF],
// C000-FFFF mirrors the first page; 0000-3FFF mirrors it too.
export class LinearMapper extends Mapper {
  _b(i) { return i >= 0 && i < this.rom.length ? this.rom[i] : 0xff; }
  read(addr) {
    const a = addr & 0xffff;
    if (a < 0x4000) return this.rom[a] ?? 0xff;
    if (a < 0x8000) return this.rom[a - 0x4000] ?? 0xff;
    if (a < 0xc000) return this.rom[0x4000 + (a - 0x8000)] ?? 0xff;
    return this.rom[0x4000 + (a - 0xc000)] ?? 0xff;
  }
}

// "Simple" / MSX 16K bank mapper: writes in 6000-7FFF change bank at 4000-7FFF; 8000-BFFF? 
export class Simple16KMapper extends Mapper {
  constructor(rom) { super(rom); this.bank = 0; }
  read(addr) {
    const a = addr & 0xffff;
    if (a < 0x8000) {
      const off = this.bank * 0x4000 + (a & 0x3fff);
      return off < this.rom.length ? this.rom[off] : 0xff;
    }
    const off = (this.bank + 1) * 0x4000 + (a & 0x3fff);
    return off < this.rom.length ? this.rom[off] : 0xff;
  }
  write(addr, v) { if ((addr & 0xffff) >= 0x6000 && (addr & 0xffff) < 0x8000) this.bank = v; }
  write(addr, v) { if ((addr & 0xffff) >= 0x6000 && (addr & 0xffff) < 0x8000) this.bank = v; }
}

// Konami (SCC style): bank0 at 4000-7FFF (write 6000-7FFF), bank1 at 8000-BFFF (write 8000-9FFF)
export class KonamiMapper extends Mapper {
  constructor(rom) { super(rom); this.b0 = 0; this.b1 = 1; }
  _r(i) { return i < this.rom.length ? this.rom[i] : 0xff; }
  read(addr) {
    const a = addr & 0xffff;
    if (a < 0x8000) return this._r(this.b0 * 0x4000 + (a & 0x3fff));
    return this._r(this.b1 * 0x4000 + (a & 0x3fff));
  }
  write(addr, v) {
    const a = addr & 0xffff;
    if (a >= 0x6000 && a < 0x8000) this.b0 = v;
    else if (a >= 0x8000 && a < 0xc000) this.b1 = v;
  }
}

// ASCII8: 8K banks at 4000-5FFF,6000-7FFF,8000-9FFF,A000-BFFF; writes 6000/6800/7000/7800
export class ASCII8Mapper extends Mapper {
  constructor(rom) { super(rom); this.b = [0, 0, 0, 0]; }
  _r(i) { return i < this.rom.length ? this.rom[i] : 0xff; }
  read(addr) {
    const a = addr & 0xffff;
    if (a >= 0x4000 && a < 0xc000) {
      const idx = (a - 0x4000) >> 13;
      return this._r(this.b[idx] * 0x2000 + (a & 0x1fff));
    }
    return this._r(a & 0x3fff);
  }
  write(addr, v) {
    const a = addr & 0xffff;
    if (a >= 0x6000 && a < 0x6800) this.b[0] = v;
    else if (a >= 0x6800 && a < 0x7000) this.b[1] = v;
    else if (a >= 0x7000 && a < 0x7800) this.b[2] = v;
    else if (a >= 0x7800 && a < 0x8000) this.b[3] = v;
  }
}

// ASCII16: two 16K banks, writes 6000-67FF -> bank0, 7000-77FF -> bank1
export class ASCII16Mapper extends Mapper {
  constructor(rom) { super(rom); this.b0 = 0; this.b1 = 1; }
  _r(i) { return i < this.rom.length ? this.rom[i] : 0xff; }
  read(addr) {
    const a = addr & 0xffff;
    if (a < 0x8000) return this._r(this.b0 * 0x4000 + (a & 0x3fff));
    return this._r(this.b1 * 0x4000 + (a & 0x3fff));
  }
  write(addr, v) {
    const a = addr & 0xffff;
    if (a >= 0x6000 && a < 0x6800) this.b0 = v;
    else if (a >= 0x7000 && a < 0x7800) this.b1 = v;
  }
}
// "16K" type (linear)

export function createMapper(rom, name) {
  switch (String(name || '').toLowerCase()) {
    case 'linear':
    case '16k': return new LinearMapper(rom);
    case 'simple16k': return new Simple16KMapper(rom);
    case 'konami': return new KonamiMapper(rom);
    case 'ascii8': return new ASCII8Mapper(rom);
    case 'ascii16': return new ASCII16Mapper(rom);
    default: return new LinearMapper(rom);
  }
}

// =====================================================================
// Keyboard
// =====================================================================
export class Keyboard {
  constructor() { this.rows = new Uint8Array(12); } // bit=1 pressed
  releaseAll() { this.rows.fill(0); }
  setKey(row, bit, down) {
    if (row < 0 || row > 11) return;
    if (down) this.rows[row] |= (1 << bit); else this.rows[row] &= ~(1 << bit);
  }
  // active low: pressed = 0
  readRow(row) { if (row < 0 || row > 11) return 0xff; return (~this.rows[row]) & 0xff; }
}

class Slot { constructor() { this.bios = null; this.logo = null; this.cart = null; this.mapper = null; } }

// =====================================================================
// MSX machine
// =====================================================================
export class MSX {
  constructor() {
    this.cpu = new Z80();
    this.vdp = new VDP();
    this.psg = new PSG();
    this.ram = new Uint8Array(0x10000);
    this.slots = [new Slot(), new Slot(), new Slot(), new Slot()];
    this.primarySlotReg = 0;   // 2 bits per 16K page
    this.ppi = { a: 0, b: 0, c: 0, ctrl: 0x82 };
    this.keyboard = new Keyboard();
    this.frameCount = 0;
    this.totalCycles = 0;
    this.irqPending = 0;
    this.cartSlot = 1;
    this.psgTicks = 0;
    this.audioFrac = 0;
    this._bind();
    this.primarySlotReg = 0xc0; // default: pg0-2 slot0 (BIOS), pg3 slot3 (RAM)
    this.ppi.a = 0xc0;
  }
  _bind() {
    const cpu = this.cpu;
    cpu.rd = (a) => this.readMem(a & 0xffff);
    cpu.wr = (a, v) => this.writeMem(a & 0xffff, v & 0xff);
    cpu.ioRd = (p) => this.ioRead(p & 0xffff);
    cpu.ioWr = (p, v) => this.ioWrite(p & 0xffff, v & 0xff);
    cpu.mem = null;
  }
  reset() {
    this.cpu.reset(); this.vdp.reset(); this.psg.reset(); this.ram.fill(0);
    this.ppi.a = 0xc0; this.ppi.b = 0; this.ppi.c = 0; this.ppi.ctrl = 0x82;
    this.primarySlotReg = 0xc0;
    this.frameCount = 0; this.totalCycles = 0; this.irqPending = 0; this.psgTicks = 0;
    this.keyboard.releaseAll();
  }
  // Install BIOS: 32K at 0000-7FFF (bios[0..0x7FFF]) and optional 16K logo at 8000-BFFF (bios[0x8000..0xBFFF]).
  installBios(bios, logo) {
    this.slots[0].bios = bios;
    this.slots[0].logo = logo || ((bios && bios.length >= 0xc000) ? bios.subarray(0x8000, 0xc000) : null);
    this.primarySlotReg = (this.primarySlotReg & 0xc0) | 0x00;
    this.ppi.a = this.primarySlotReg;
    // Pages 0 and 1 -> slot 0; page 2 -> slot 0 if logo else slot 3 (RAM); page 3 -> slot 3
    this.primarySlotReg = 0x00 | (this.slots[0].logo ? 0x00 : 0x30) | 0xc0;
    this.ppi.a = this.primarySlotReg;
  }
  // Install a cartridge in a slot; it will be selected for pages 1 and 2.
  installCart(rom, mapper, slot = 1) {
    this.slots[slot].cart = rom;
    this.slots[slot].mapper = mapper;
    this.cartSlot = slot;
  }
  // Primary slot register helpers
  setSlotForPage(pg, slot) {
    this.primarySlotReg = (this.primarySlotReg & ~(3 << (pg * 2))) | ((slot & 3) << (pg * 2));
    this.ppi.a = this.primarySlotReg;
  }
  // map cartridge (page1,2) and RAM (page3) and BIOS (page0,1)
  bootWithCart() {
    this.primarySlotReg = 0;
    this.setSlotForPage(0, 0); // BIOS
    this.setSlotForPage(1, this.cartSlot); // cart page 1
    this.setSlotForPage(2, this.cartSlot); // cart page 2
    this.setSlotForPage(3, 3); // RAM
    if (!this.slots[this.cartSlot].cart) this.setSlotForPage(1, 0);
  }
  bootWithoutCart() {
    this.primarySlotReg = 0;
    this.setSlotForPage(0, 0);
    this.setSlotForPage(1, 0);
    this.setSlotForPage(2, 0); // bios slot: logo or RAM fallback handled in readMem
    this.setSlotForPage(3, 3);
  }

  // ---- memory ----
  readMem(addr) {
    const pg = addr >> 14;
    const slot = (this.primarySlotReg >> (pg * 2)) & 3;
    const off = addr & 0x3fff;
    if (slot === 0) {
      const s = this.slots[0];
      if (pg < 2) return s.bios ? (addr < s.bios.length ? s.bios[addr] : 0xff) : 0xff;
      if (pg === 2) {
        if (s.logo) return s.logo[off] ?? 0xff;
        return this.ram[addr];
      }
      return this.ram[addr];
    }
    if (slot === 3) return this.ram[addr];
    const s = this.slots[slot];
    if (s.mapper) return s.mapper.read(addr);
    return 0xff;
  }
  writeMem(addr, v) {
    const pg = addr >> 14;
    const slot = (this.primarySlotReg >> (pg * 2)) & 3;
    if (slot === 3) { this.ram[addr] = v; return; }
    if (slot === 0) {
      // BIOS area writes: slot 0 page 2 with no logo -> RAM (32K RAM config)
      if (pg === 2 && !this.slots[0].logo) this.ram[addr] = v;
      return;
    }
    const s = this.slots[slot];
    if (s.mapper) s.mapper.write(addr, v);
  }

  // ---- I/O ----
  ioRead(port) {
    const lo = port & 0xff;
    switch (lo) {
      case 0xa8: return this.ppi.a;
      case 0xa9: return this._readPortB();
      case 0xaa: return this.ppi.c;
      case 0xab: return this.ppi.ctrl;
      case 0x98: return this.vdp.readData();
      case 0x99: return this.vdp.readControl();
      case 0xa0: return this.psg.readAddr();
      case 0xa1: return this.psg.readData();
    }
    const mp = this.slots[this.cartSlot].mapper;
    if (mp && mp.ioRead) { const r = mp.ioRead(port); if (r !== null && r !== undefined) return r & 0xff; }
    return 0xff;
  }
  ioWrite(port, v) {
    const lo = port & 0xff; v &= 0xff;
    switch (lo) {
      case 0xa8: this.ppi.a = v; this.primarySlotReg = v; return;
      case 0xa9: this.ppi.b = v; return;
      case 0xaa: this.ppi.c = v; return;
      case 0xab: this.ppi.ctrl = v; return;
      case 0x98: this.vdp.writeData(v); return;
      case 0x99: this.vdp.writeControl(v); return;
      case 0xa0: this.psg.writeAddr(v); return;
      case 0xa1: this.psg.writeData(v); return;
    }
    const mp = this.slots[this.cartSlot].mapper;
    if (mp && mp.ioWrite) mp.ioWrite(port, v);
  }
  _readPortB() {
    // PPI port B: keyboard column data of currently selected row (port C low nibble).
    // Bits 0-7: key matrix columns (active low). Bit 7 unused (always 1)? Standard MSX keyboard read
    // uses bits 0-6? We return all 8 bits from matrix, with unused columns 0.
    const row = this.ppi.c & 0x0f;
    // Keyboard data is read on port B; some docs: port B bits 0-5? Use 8-bit for now.
    return this.keyboard.readRow(row);
  }

  // ---- timing: one full frame ----
  runFrame() {
    const cpu = this.cpu, v = this.vdp;
    let line = 0, lc = 0;
    v.tickLine(0);
    if (this._vdpIrq()) this.irqPending = 1;
    let haltedT = 0;
    while (line < LINES_PER_FRAME) {
      while (lc < CYCLES_PER_LINE) {
        // Z80 EI delay: interrupts are enabled only after the instruction that
        // follows EI has executed.  cpu.ei is set by EXEC[0xfb] and consumed here.
        if (this.irqPending && cpu.iff1 && !cpu.ei) {
          cpu.interrupt();
          this.irqPending = 0;
          lc += cpu.t;
          this.psgTicks += cpu.t;
          continue;
        }
        if (cpu.halt) {
          // stay halted until an interrupt line appears
          lc += 4;
          this.psgTicks += 4;
          continue;
        }
        if (cpu.ei) cpu.ei = 0;   // delay elapsed: the next instruction may take the IRQ
        cpu.step();
        lc += cpu.t;
        this.psgTicks += cpu.t;
      }
      lc -= CYCLES_PER_LINE;
      line++;
      if (line < LINES_PER_FRAME) {
        v.tickLine(line);
        if (this._vdpIrq()) this.irqPending = 1;
      }
    }
    this.frameCount++;
    this.totalCycles += CYCLES_PER_FRAME;
    // PSG register clock is CPU/16; advance by whole register ticks once per frame.
    const pt = (this.psgTicks / 16) | 0;
    if (pt > 0) { this.psg.advance(pt); this.psgTicks -= pt * 16; }
    v.render();
  }
  _vdpIrq() { return ((this.vdp.regs[1] & 0x20) && (this.vdp.frameIrq || this.vdp.lineIrq)) ? 1 : 0; }
}
