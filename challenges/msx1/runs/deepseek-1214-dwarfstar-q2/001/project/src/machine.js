// MSX1 machine glue: slot-based memory map, PPI 8255, keyboard matrix, VDP, PSG,
// interrupts, cartridge handling.
'use strict';

const { Z80 } = require('./cpu.js');
const { VDP } = require('./vdp.js');
const { PSG } = require('./psg.js');

// MSX1 keyboard matrix (8 rows x 8 bits, active low).
// Row selected via PPI port C bits 0-2 (write to 0xA2); read via PPI port B (0xA1).
// Each entry: [key, bitMask].
const MSX_KEYS = [
  // row 0
  [['0', 0x01], ['1', 0x02], ['2', 0x04], ['3', 0x08], ['4', 0x10], ['5', 0x20], ['6', 0x40], ['7', 0x80]],
  // row 1
  [['8', 0x01], ['9', 0x02], ['-', 0x04], ['^', 0x08], ['=', 0x10], ['[', 0x20], [']', 0x40], [';', 0x80]],
  // row 2
  [[',', 0x01], ['"', 0x02], ['.', 0x04], ['/', 0x08], ['\\', 0x10], ['@', 0x20], ['?', 0x40], [':', 0x80]],
  // row 3
  [['a', 0x01], ['b', 0x02], ['c', 0x04], ['d', 0x08], ['e', 0x10], ['f', 0x20], ['g', 0x40], ['h', 0x80]],
  // row 4
  [['i', 0x01], ['j', 0x02], ['k', 0x04], ['l', 0x08], ['m', 0x10], ['n', 0x20], ['o', 0x40], ['p', 0x80]],
  // row 5
  [['q', 0x01], ['r', 0x02], ['s', 0x04], ['t', 0x08], ['u', 0x10], ['v', 0x20], ['w', 0x40], ['x', 0x80]],
  // row 6
  [['y', 0x01], ['z', 0x02], ['`', 0x04], [' ', 0x08], ['esc', 0x10], ['tab', 0x20], ['bs', 0x40], ['enter', 0x80]],
  // row 7
  [['left', 0x01], ['right', 0x02], ['up', 0x04], ['down', 0x08], ['ctrl', 0x10], ['shift', 0x20], ['del', 0x40], ['ins', 0x80]],
];
const KEY_LOOKUP = new Map();
for (let r = 0; r < 8; r++) {
  for (let i = 0; i < 8; i++) {
    KEY_LOOKUP.set(MSX_KEYS[r][i][0], [r, MSX_KEYS[r][i][1]]);
  }
}

class Cartridge {
  constructor(rom, mapperType) {
    this.rom = rom;
    this.mapperType = mapperType || 'plain';
    this.size = rom.length;
    this.reset();
  }
  reset() { this.bank = 0; }
  // MSX cartridge address space: 0x4000-0x7FFF (page 2) and 0x8000-0xBFFF (page 3)
  // and 0xC000-0xFFFF (page 4) depending on slot wiring.
  // Most MSX1 carts: 16K at 0x4000 (or 0x8000), 32K at 0x4000+0x8000, 64K full.
  read(addr) {
    addr &= 0xFFFF;
    const size = this.rom.length;
    if (size === 0) return 0xFF;
    // map page 2 (0x4000-0x7FFF) to ROM offset 0 (for <=32K carts)
    if (size <= 16384) {
      if (addr >= 0x4000 && addr < 0x8000) return this.rom[addr - 0x4000];
      if (addr >= 0x8000 && addr < 0xC000) return this.rom[addr - 0x8000];
      return 0xFF;
    }
    if (size <= 32768) {
      if (addr >= 0x4000 && addr < 0x8000) return this.rom[addr - 0x4000];
      if (addr >= 0x8000 && addr < 0xC000) return this.rom[addr - 0x8000 + 0x4000];
      return 0xFF;
    }
    if (size <= 65536) {
      // 64K: pages 2,3,4 = 0x4000-0xFFFF
      if (addr >= 0x4000) return this.rom[(addr - 0x4000) % size];
      return 0xFF;
    }
    // Larger (128K+): ASCII16 / Konami-like simple banking
    if (this.mapperType === 'ascii16') {
      if (addr >= 0x6000 && addr < 0x8000) return 0xFF;
      const bank = this.bank & 0xFF;
      const off = (addr >= 0x4000) ? ((addr - 0x4000) & 0x7FFF) : (addr & 0x3FFF);
      return this.rom[(bank * 0x8000 + off) % size] ?? 0xFF;
    }
    return this.rom[(addr - 0x4000) % size] ?? 0xFF;
  }
  write(addr, v) {
    if (this.mapperType === 'ascii16' && addr >= 0x6000 && addr < 0x8000) this.bank = v & 0xFF;
  }
}

class Machine {
  constructor(opts) {
    this.opts = opts || {};
    this.ram = new Uint8Array(65536);
    this.vdp = new VDP();
    this.psg = new PSG();
    this.bios = null;
    this.rom = null;
    // Provide mem/io adapters before constructing the CPU, since Z80 captures them.
    const self = this;
    this.mem = {
      read(a) { return self.read8(a); },
      write(a, v) { self.write8(a, v); },
    };
    this.io = {
      read(p) { return self.read(p); },
      write(p, v) { self.write(p, v); },
    };
    this.cpu = new Z80(this);
    this.reset();
  }

  reset() {
    this.ram.fill(0);
    this.vdp.reset();
    this.psg.reset();
    this.cpu.reset();
    // MSX1: BIOS in slot 0 pages 0-1 (0x0000-0x7FFF), RAM in slot 1 pages 2-3?
    // Standard MSX1 memory: slot 0 = BIOS (0x0000-0x7FFF), slot 1 = RAM (all pages),
    // slot 2 = cartridge, slot 3 = unused.
    // PPI port A (0xA0) bits: page select per 2 bits -> slot number
    this.slotSelect = 0x00;
    this.ppiPortA = 0x00;
    this.ppiPortB = 0xFF;
    this.ppiPortC = 0x00;
    this.ppiCtrl = 0;
    this.keyRow = 0;
    this.keyState = new Uint8Array(8);
    this.keyState.fill(0xFF); // all released (active low)
    this.joyState = 0xFF;
    this.frame = 0;
    this.cycles = 0;
    this.vdpInterrupt = false;
  }

  // ---- slot decode ----
  // PPI port A (0xA0) write selects slots per page; bits (page*2) = slot.
  // MSX1 default: slot 0 = BIOS, slot 1 = RAM, slot 2 = cartridge.
  slotForPage(page) {
    const sel = this.ppiPortA;
    return (sel >> (page * 2)) & 3;
  }
  setSlot(page, slot) {
    this.ppiPortA = (this.ppiPortA & ~(3 << (page * 2))) | ((slot & 3) << (page * 2));
  }

  read8(addr) {
    addr &= 0xFFFF;
    const page = addr >> 14;
    const slot = this.slotForPage(page);
    if (slot === 0) return this.bios ? (this.bios[addr] ?? 0xFF) : 0xFF;
    if (slot === 1) return this.ram[addr];
    if (slot === 2) return this.rom ? this.rom.read(addr) : 0xFF;
    return 0xFF;
  }

  write8(addr, v) {
    addr &= 0xFFFF; v &= 0xFF;
    const page = addr >> 14;
    const slot = this.slotForPage(page);
    if (slot === 1) this.ram[addr] = v;
    else if (slot === 2 && this.rom) this.rom.write(addr, v);
  }


  // ---- I/O ----
  // MSX1 port map (C-BIOS MSX1 wiring):
  //   0x98 = VDP data, 0x99 = VDP address/status
  //   0xA0 = PSG register data (write), 0xA1 = PSG register select (write)
  //   0xA8 = PPI port A (slot select), 0xA9 = PPI port B (keyboard read),
  //   0xAA = PPI port C (keyboard row select), 0xAB = PPI control
  read(port) {
    port &= 0xFF;
    if (port === 0x98) return this.vdp.read(0);
    if (port === 0x99) return this.vdp.read(1);
    if (port === 0xA0) return this.psg.read(port);
    if (port === 0xA1) return this.psg.read(port);
    if (port === 0xA8) return this.ppiPortA;
    if (port === 0xA9) return this.readKeyboard();
    if (port === 0xAA) return this.ppiPortC;
    if (port === 0xAB) return this.ppiCtrl;
    // MSX2-style VDP aliases
    if (port === 0xBE) return this.vdp.read(0);
    if (port === 0xBF) return this.vdp.read(1);
    return 0xFF;
  }

  write(port, v) {
    port &= 0xFF; v &= 0xFF;
    if (port === 0x98) { this.vdp.write(0, v); return; }
    if (port === 0x99) { this.vdp.write(1, v); return; }
    if (port === 0xA0 || port === 0xA1) { this.psg.write(port, v); return; }
    if (port === 0xA8) { this.ppiPortA = v; return; }
    if (port === 0xA9) { this.ppiPortB = v; return; }
    if (port === 0xAA) {
      this.ppiPortC = v;
      this.keyRow = v & 0x07;
      return;
    }
    if (port === 0xAB) { this.ppiCtrl = v; return; }
    if (port === 0xBE) { this.vdp.write(0, v); return; }
    if (port === 0xBF) { this.vdp.write(1, v); return; }
  }

  readKeyboard() {
    // PPI port B: keyboard row bits, active low; also joystick bits on port 0xA9
    return this.keyState[this.keyRow] & 0xFF;
  }

  // ---- Keyboard ----
  setKey(key, pressed) {
    const k = KEY_LOOKUP.get(key);
    if (!k) return;
    const [row, bit] = k;
    if (pressed) this.keyState[row] &= ~bit;
    else this.keyState[row] |= bit;
  }
  setJoystick(pressedBits) { this.joyState = pressedBits & 0xFF; }
  clearKeys() { this.keyState.fill(0xFF); }

  // ---- Interrupts ----
  interruptVector() { return 0x0038; }

  runFrame(maxCycles) {
    const limit = maxCycles || 59780;
    let executed = 0;
    while (executed < limit) {
      if (this.cpu.halted) {
        this.cpu.cycles += 4;
        executed += 4;
        this.vdp.tick(4);
        this.checkInterrupts();
        if (!this.cpu.halted) continue;
        // fast-forward: if halted and no interrupt possible, break
        break;
      }
      const c = this.cpu.step();
      executed += c;
      this.vdp.tick(c);
      this.checkInterrupts();
    }
    this.frame++;
    return executed;
  }

  checkInterrupts() {
    if (this.vdp.interrupt && this.cpu.iff1) {
      this.vdp.interrupt = false;
      this.cpu.interrupt();
    }
  }

  loadBIOS(biosBytes) { this.bios = biosBytes; }
  loadROM(romBytes, mapperType) { this.rom = new Cartridge(romBytes, mapperType); }
}

module.exports = { Machine, Cartridge, MSX_KEYS, KEY_LOOKUP };
