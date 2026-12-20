import { Z80 } from './z80.js';
import { VDP, CYCLES_PER_LINE, LINES_PER_FRAME, SCREEN_WIDTH, SCREEN_HEIGHT } from './vdp.js';
import { Cartridge } from './cartridge.js';

const ROW_MASKS = [
  [7, 6, 5, 4, 3, 2, 1, 0],
  [8, 9, 10, 11, 12, 13, 14, 15],
  [16, 17, 18, 19, 20, 21, 22, 23],
  [24, 25, 26, 27, 28, 29, 30, 31],
  [32, 33, 34, 35, 36, 37, 38, 39],
  [40, 41, 42, 43, 44, 45, 46, 47],
  [48, 49, 50, 51, 52, 53, 54, 55],
  [56, 57, 58, 59, 60, 61, 62, 63],
  [64, 65, 66, 67, 68, 69, 70, 71],
  [72, 73, 74, 75, 76, 77, 78, 79],
  [80, 81, 82, 83, 84, 85, 86, 87],
];

const KEY_NAMES = [
  ['Escape', 'F1', 'F2', 'F3', 'F4', 'F5', 'Backspace', 'Stop'],
  ['F6', 'F7', 'F8', 'F9', 'F10', 'Tab', 'CapsLock', 'Graph'],
  ['1', '2', '3', '4', '5', '6', '7', '8'],
  ['9', '0', '-', '^', '\\', '@', '[', ']'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I'],
  ['O', 'P', 'Alt', 'LeftBracket', 'RightBracket', 'Backspace2', 'Enter', 'Select'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K'],
  ['L', 'Semicolon', 'Colon', 'Comma', 'Period', 'Slash', 'Shift', 'Control'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M', 'Space'],
  ['Up', 'Down', 'Left', 'Right', 'Home', 'Insert', 'Delete', 'Numpad0'],
  ['Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'Numpad5', 'Numpad6', 'Numpad7', 'Numpad8'],
];

const KEY_ALIASES = {
  Esc: 'Escape', ESC: 'Escape', Return: 'Enter', ENTER: 'Enter',
  Spacebar: 'Space', ' ': 'Space', Space: 'Space',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Backspace: 'Backspace', BS: 'Backspace', Tab: 'Tab',
  Shift: 'Shift', Control: 'Control', Ctrl: 'Control',
};

export class Keyboard {
  constructor() {
    this.pressed = new Set();
    this.rows = Array.from({ length: 11 }, () => new Uint8Array(8));
    this.buildMatrix();
  }

  buildMatrix() {
    for (let row = 0; row < 11; row++) {
      for (let column = 0; column < 8; column++) {
        const bit = ROW_MASKS[row][column];
        this.rows[row][column] = bit;
      }
    }
  }

  normalize(key) {
    if (typeof key !== 'string') return key;
    if (KEY_ALIASES[key]) return KEY_ALIASES[key];
    if (key.length === 1) return key.toUpperCase();
    return key;
  }

  setKey(key, down) {
    const normalized = this.normalize(key);
    if (down) this.pressed.add(normalized);
    else this.pressed.delete(normalized);
  }

  clear() {
    this.pressed.clear();
  }

  rowBits(row) {
    let bits = 0xff;
    for (const key of this.pressed) {
      for (let column = 0; column < 8; column++) {
        if (KEY_NAMES[row][column] === key) bits &= ~(1 << (7 - column));
      }
    }
    return bits;
  }

  readRow(row) {
    if (row < 0 || row >= 11) return 0xff;
    return this.rowBits(row);
  }

  readColumns(rowSelect) {
    let result = 0xff;
    for (let row = 0; row < 11; row++) {
      if ((rowSelect & (1 << row)) === 0) result &= this.rowBits(row);
    }
    return result;
  }

  snapshot() {
    return {
      pressed: Array.from(this.pressed),
      rows: this.rows.map((row) => Array.from(row)),
    };
  }
}

export class PSG {
  constructor() {
    this.registers = new Uint8Array(16);
    this.registers[14] = 0xff;
    this.registers[15] = 0xff;
    this.selected = 0;
  }

  readPort(port) {
    if (port === 0xa1 || port === 0xa2 || port === 0xa3) {
      return this.registers[this.selected & 0x0f];
    }
    if (port === 0xa0) return this.selected;
    return 0xff;
  }

  writePort(port, value) {
    value &= 0xff;
    if (port === 0xa0 || port === 0xa2) this.selected = value & 0x0f;
    else if (port === 0xa1 || port === 0xa3) this.registers[this.selected] = value;
  }
}

export class MSXMachine {
  constructor({ bios, cartridge = null, traceLimit = 2048 } = {}) {
    if (!bios) throw new Error('A BIOS image is required');
    this.bios = bios instanceof Uint8Array ? new Uint8Array(bios) : new Uint8Array(bios);
    this.ram = new Uint8Array(0x10000);
    this.cartridge = cartridge ? (cartridge instanceof Cartridge ? cartridge : new Cartridge(cartridge)) : null;
    this.vdp = new VDP();
    this.keyboard = new Keyboard();
    this.psg = new PSG();
    this.traceLimit = traceLimit;
    this.trace = [];
    this.cpu = new Z80(this, this);
    this.reset();
  }

  reset() {
    this.ram.fill(0);
    this.vdp.reset();
    this.keyboard.clear();
    this.psg = new PSG();
    this.primarySlots = [0, 0, 0, 0];
    this.expandedSlots = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    this.slotRegister = 0;
    this.mapperPorts = [0, 0, 0, 0];
    this.ppiA = 0x0f;
    this.ppiB = 0;
    this.ppiC = 0;
    this.ppiControl = 0;
    this.cpu.reset();
    this.trace.length = 0;
    this.totalCycles = 0;
    this.frameCycles = 0;
    this.lastException = null;
  }

  setBIOS(bios) {
    this.bios = bios instanceof Uint8Array ? new Uint8Array(bios) : new Uint8Array(bios);
    this.reset();
  }

  setCartridge(cartridge) {
    this.cartridge = cartridge ? (cartridge instanceof Cartridge ? cartridge : new Cartridge(cartridge)) : null;
    this.reset();
  }

  biosPages() {
    return Math.ceil(this.bios.length / 0x4000);
  }

  isExpanded(slot, page) {
    return slot === 1 && this.cartridge && this.cartridge.expanded === true;
  }

  mappedSlot(address) {
    const page = address >> 14;
    const primary = this.primarySlots[page] & 3;
    const expanded = this.isExpanded(primary, page);
    const secondary = expanded ? (this.expandedSlots[primary][page] & 3) : null;
    return { page, primary, secondary, slot: secondary === null ? primary : secondary };
  }

  read8(address) {
    address &= 0xffff;
    if (address === 0xffff) return (this.slotRegister ^ 0xff) & 0xff;
    const { page, slot } = this.mappedSlot(address);
    if (slot === 0) {
      const pageCount = this.biosPages();
      return page < pageCount ? this.bios[page * 0x4000 + (address & 0x3fff)] : 0xff;
    }
    if (slot === 1 && this.cartridge) return this.cartridge.read8(address);
    if (slot === 3 && page === 3) return this.ram[address];
    return 0xff;
  }

  write8(address, value) {
    address &= 0xffff;
    value &= 0xff;
    if (address === 0xffff) {
      const page = 3;
      const primary = this.primarySlots[page] & 3;
      if (this.isExpanded(primary, page)) this.expandedSlots[primary][page] = value & 3;
      else {
        this.slotRegister = value;
        this.primarySlots = [
          value & 3,
          (value >> 2) & 3,
          (value >> 4) & 3,
          (value >> 6) & 3,
        ];
      }
      return;
    }
    const { page, slot } = this.mappedSlot(address);
    if (slot === 1 && this.cartridge) {
      this.cartridge.write8(address, value);
      return;
    }
    if (slot === 3 && page === 3) this.ram[address] = value;
  }

  readPort(port, address = port) {
    port &= 0xff;
    if (port === 0x98 || port === 0x9a) return this.vdp.readData();
    if (port === 0x99 || port === 0x9b) return this.vdp.readStatus();
    if (port >= 0xa8 && port <= 0xab) {
      if (port === 0xa8) return this.ppiA;
      if (port === 0xa9) return this.keyboard.readRow(this.ppiC & 0x0f);
      if (port === 0xaa) return this.ppiC;
      return this.ppiControl;
    }
    if (port >= 0xa0 && port <= 0xa3) return this.psg.readPort(port);
    if (port >= 0xfc && port <= 0xff) return this.mapperPorts[port - 0xfc];
    return 0xff;
  }

  writePort(port, value, address = port) {
    port &= 0xff;
    value &= 0xff;
    if (port === 0x98 || port === 0x9a) {
      this.vdp.writeData(value);
      return;
    }
    if (port === 0x99 || port === 0x9b) {
      this.vdp.writeAddress(value);
      return;
    }
    if (port === 0xa8) {
      this.ppiA = value;
      return;
    }
    if (port === 0xa9) {
      this.ppiB = value;
      return;
    }
    if (port === 0xaa) {
      this.ppiC = value;
      return;
    }
    if (port === 0xab) {
      this.ppiControl = value;
      return;
    }
    if (port >= 0xa0 && port <= 0xa3) {
      this.psg.writePort(port, value);
      return;
    }
    if (port >= 0xfc && port <= 0xff) {
      this.mapperPorts[port - 0xfc] = value;
      return;
    }
  }

  stepInstruction() {
    this.cpu.irqPending = this.vdp.irq;
    const beforePC = this.cpu.pc;
    const cycles = this.cpu.step();
    this.vdp.tick(cycles);
    this.totalCycles += cycles;
    this.frameCycles += cycles;
    if (this.trace.length < this.traceLimit) {
      this.trace.push({
        pc: beforePC,
        nextPC: this.cpu.pc,
        opcode: this.read8(beforePC),
        cycles,
        sp: this.cpu.sp,
        af: this.cpu.af,
        bc: this.cpu.bc,
        de: this.cpu.de,
        hl: this.cpu.hl,
        slots: this.primarySlots.slice(),
      });
    }
    return cycles;
  }

  runCycles(cycles) {
    let remaining = cycles;
    let instructions = 0;
    while (remaining > 0) {
      const used = this.stepInstruction();
      remaining -= used;
      instructions++;
      if (instructions > 10000000) throw new Error('CPU runaway in runCycles');
    }
    return instructions;
  }

  runFrame() {
    const target = CYCLES_PER_LINE * LINES_PER_FRAME;
    const start = this.totalCycles;
    while (this.totalCycles - start < target) this.stepInstruction();
    return this.vdp.consumeFrame();
  }

  key(key, down) {
    this.keyboard.setKey(key, down);
  }

  getState() {
    return {
      pc: this.cpu.pc,
      sp: this.cpu.sp,
      af: this.cpu.af,
      bc: this.cpu.bc,
      de: this.cpu.de,
      hl: this.cpu.hl,
      ix: this.cpu.ix,
      iy: this.cpu.iy,
      iff1: this.cpu.iff1,
      iff2: this.cpu.iff2,
      im: this.cpu.im,
      halted: this.cpu.halted,
      instructionCount: this.cpu.instructionCount,
      totalCycles: this.totalCycles,
      slots: this.primarySlots.slice(),
      slotRegister: this.slotRegister,
      ppiA: this.ppiA,
      ppiB: this.ppiB,
      ppiC: this.ppiC,
      ppiControl: this.ppiControl,
      vdp: this.vdp.snapshot(),
      cartridge: this.cartridge ? this.cartridge.info() : null,
      keyboard: this.keyboard.snapshot(),
      lastException: this.lastException,
    };
  }
}

export { SCREEN_WIDTH, SCREEN_HEIGHT, CYCLES_PER_LINE, LINES_PER_FRAME };
