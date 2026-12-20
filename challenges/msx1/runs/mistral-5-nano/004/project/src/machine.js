import { Z80 } from './z80.js';
import { TMS9918, VDP_CYCLES_PER_LINE, VDP_LINES } from './vdp.js';
import { BIOSROM, createCartridge } from './cartridge.js';

export const CPU_FREQUENCY = 3579545;
export const FRAME_CYCLES = CPU_FREQUENCY / 60;

const KEY_MAP = {
  Digit7: [0, 7], Digit6: [0, 6], Digit5: [0, 5], Digit4: [0, 4],
  Digit3: [0, 3], Digit2: [0, 2], Digit1: [0, 1], Digit0: [0, 0],
  Semicolon: [1, 7], BracketRight: [1, 6], BracketLeft: [1, 5], Backslash: [1, 4],
  Equal: [1, 3], Minus: [1, 2], Digit9: [1, 1], Digit8: [1, 0],
  KeyB: [2, 7], KeyA: [2, 6], Slash: [2, 4], Period: [2, 3], Comma: [2, 2],
  Backquote: [2, 1], Quote: [2, 0],
  KeyJ: [3, 7], KeyI: [3, 6], KeyH: [3, 5], KeyG: [3, 4],
  KeyF: [3, 3], KeyE: [3, 2], KeyD: [3, 1], KeyC: [3, 0],
  KeyR: [4, 7], KeyQ: [4, 6], KeyP: [4, 5], KeyO: [4, 4],
  KeyN: [4, 3], KeyM: [4, 2], KeyL: [4, 1], KeyK: [4, 0],
  KeyZ: [5, 7], KeyY: [5, 6], KeyX: [5, 5], KeyW: [5, 4],
  KeyV: [5, 3], KeyU: [5, 2], KeyT: [5, 1], KeyS: [5, 0],
  F3: [6, 7], F2: [6, 6], F1: [6, 5], Code: [6, 4], CapsLock: [6, 3],
  Graph: [6, 2], ControlLeft: [6, 1], ControlRight: [6, 1], ShiftLeft: [6, 0], ShiftRight: [6, 0],
  Enter: [7, 7], Select: [7, 6], Backspace: [7, 5], Stop: [7, 4], Tab: [7, 3],
  Escape: [7, 2], F5: [7, 1], F4: [7, 0],
  ArrowRight: [8, 7], ArrowDown: [8, 6], ArrowUp: [8, 5], ArrowLeft: [8, 4],
  Delete: [8, 3], Insert: [8, 2], Home: [8, 1], Space: [8, 0],
  Numpad4: [9, 7], Numpad3: [9, 6], Numpad2: [9, 5], Numpad1: [9, 4],
  Numpad0: [9, 3], NumpadDivide: [9, 2], NumpadAdd: [9, 1], NumpadMultiply: [9, 0],
  NumpadDecimal: [10, 7], NumpadComma: [10, 6], NumpadSubtract: [10, 5],
  Numpad9: [10, 4], Numpad8: [10, 3], Numpad7: [10, 2], Numpad6: [10, 1], Numpad5: [10, 0],
};

export class Keyboard {
  constructor() {
    this.pressed = new Set();
    this.keyMap = KEY_MAP;
  }

  keyDown(code) {
    if (this.keyMap[code]) this.pressed.add(code);
  }

  keyUp(code) {
    this.pressed.delete(code);
  }

  releaseAll() { this.pressed.clear(); }

  readRow(row) {
    let value = 0xff;
    for (const code of this.pressed) {
      const mapping = this.keyMap[code];
      if (mapping && mapping[0] === row) value &= ~(1 << mapping[1]);
    }
    return value & 0xff;
  }
}

class PSG {
  constructor() {
    this.registers = new Uint8Array(16);
    this.selected = 0;
  }

  reset() {
    this.registers.fill(0);
    this.selected = 0;
  }

  write(port, value) {
    if ((port & 0xff) === 0xa0) this.selected = value & 15;
    else if ((port & 0xff) === 0xa1) this.registers[this.selected] = value & 0xff;
  }

  read(port) {
    if ((port & 0xff) === 0xa1) return this.registers[this.selected];
    return 0xff;
  }
}

export class MSXMachine {
  constructor({ bios, rom = null, onFrame = null, expandedSlots = null } = {}) {
    if (!bios || !bios.data) throw new Error('A BIOS image is required');
    this.onFrame = onFrame;
    this.ram = new Uint8Array(0x10000);
    this.bios = new BIOSROM(bios.data, bios.name || 'bios.rom');
    this.cartridge = rom && rom.data ? createCartridge(rom.data, rom.name || 'game.rom') : null;
    this.keyboard = new Keyboard();
    this.psg = new PSG();
    this.vdp = new TMS9918();
    this.cpu = new Z80(this);
    this.expandedSlots = expandedSlots || [true, true, false, true];
    this.subslotRegisters = [0, 0, 0, 0];
    this.slotDevices = [
      [this.bios, this.bios, null, null],
      [this.cartridge, null, null, null],
      [null, null, null, null],
      [this.ramDevice(), this.ramDevice(), this.ramDevice(), this.ramDevice()],
    ];
    this.reset();
  }

  ramDevice() {
    const machine = this;
    return {
      read(address) { return machine.ram[address]; },
      write(address, value) { machine.ram[address] = value & 0xff; },
    };
  }

  reset() {
    this.ram.fill(0);
    this.psg.reset();
    this.vdp.reset();
    this.keyboard.releaseAll();
    this.subslotRegisters.fill(0);
    this.ppiA8 = 0xc0;
    this.ppiAA = 0;
    this.totalCycles = 0;
    this.frames = 0;
    this.lastFrameCycle = 0;
    this.cpu.reset();
  }

  primarySlot(page) {
    return (this.ppiA8 >>> (page * 2)) & 3;
  }

  isExpanded(primary) {
    return this.expandedSlots[primary] === true;
  }

  subslotFor(primary, page) {
    if (!this.isExpanded(primary)) return 0;
    return (this.subslotRegisters[primary] >>> (page * 2)) & 3;
  }

  deviceForAddress(address) {
    const page = (address >>> 14) & 3;
    const primary = this.primarySlot(page);
    const subslot = this.subslotFor(primary, page);
    return this.slotDevices[primary][subslot] || null;
  }

  read8(address) {
    address &= 0xffff;
    if (address === 0xffff) {
      const primary = this.primarySlot(3);
      if (this.isExpanded(primary)) return (~this.subslotRegisters[primary]) & 0xff;
    }
    const device = this.deviceForAddress(address);
    return device ? device.read(address) : 0xff;
  }

  write8(address, value) {
    address &= 0xffff;
    value &= 0xff;
    if (address === 0xffff) {
      const primary = this.primarySlot(3);
      if (this.isExpanded(primary)) {
        this.subslotRegisters[primary] = value;
        return;
      }
    }
    const device = this.deviceForAddress(address);
    if (device) device.write(address, value);
  }

  readPort(port) {
    const p = port & 0xff;
    if (p >= 0x98 && p <= 0x9b) {
      const value = this.vdp.readPort(p);
      if (p === 0x99) this.cpu.interruptPending = this.vdp.irq;
      return value;
    }
    if (p === 0xa9) return this.keyboard.readRow(this.ppiAA & 0x0f);
    if (p === 0xa8) return this.ppiA8;
    if (p === 0xaa) return this.ppiAA;
    if (p === 0xa0 || p === 0xa1) return this.psg.read(p);
    return 0xff;
  }

  writePort(port, value) {
    const p = port & 0xff;
    value &= 0xff;
    if (p >= 0x98 && p <= 0x9b) {
      this.vdp.writePort(p, value);
      return;
    }
    if (p === 0xa8) {
      this.ppiA8 = value;
      return;
    }
    if (p === 0xaa) {
      this.ppiAA = value;
      return;
    }
    if (p === 0xab) {
      // Bit 7 selects 8255 mode-set rather than a port-C bit operation.
      if ((value & 0x80) !== 0) return;
      const bit = (value >>> 1) & 7;
      if ((value & 1) !== 0) this.ppiAA |= 1 << bit;
      else this.ppiAA &= ~(1 << bit);
      return;
    }
    if (p === 0xa0 || p === 0xa1) {
      this.psg.write(p, value);
      return;
    }
    // Cartridge mapper registers are memory-mapped, not I/O-mapped.
  }

  keyDown(code) { this.keyboard.keyDown(code); }
  keyUp(code) { this.keyboard.keyUp(code); }

  step() {
    let cycles = this.cpu.step();
    this.vdp.tick(cycles);
    this.cpu.interruptPending = this.vdp.irq;
    this.totalCycles += cycles;
    if (this.vdp.consumeFrame()) {
      this.frames++;
      this.lastFrameCycle = this.totalCycles;
      if (this.onFrame) this.onFrame(this.vdp.getImageData(), this);
    }
    return cycles;
  }

  runForCycles(cycles) {
    let remaining = cycles;
    let guard = 0;
    while (remaining > 0 && guard++ < 2000000) {
      const used = this.step();
      remaining -= used;
    }
    return guard;
  }

  runFrames(frames) {
    const start = this.frames;
    let guard = 0;
    while (this.frames - start < frames && guard++ < frames * 100000) this.step();
    return this.frames - start;
  }

  state() {
    let vramHash = 0;
    for (let i = 0; i < this.vdp.vram.length; i++) vramHash = (vramHash * 31 + this.vdp.vram[i]) >>> 0;
    let frameHash = 0;
    let nonzero = 0;
    for (let i = 0; i < this.vdp.frame.length; i += 4) {
      frameHash = (frameHash * 31 + this.vdp.frame[i] + this.vdp.frame[i + 1] * 3 + this.vdp.frame[i + 2] * 7) >>> 0;
      if (this.vdp.frame[i] || this.vdp.frame[i + 1] || this.vdp.frame[i + 2]) nonzero++;
    }
    return {
      pc: this.cpu.pc,
      sp: this.cpu.sp,
      af: this.cpu.getAF(),
      bc: this.cpu.getBC(),
      de: this.cpu.getDE(),
      hl: this.cpu.getHL(),
      ix: this.cpu.ix,
      iy: this.cpu.iy,
      iff1: this.cpu.iff1,
      halted: this.cpu.halted,
      interruptMode: this.cpu.interruptMode,
      instructions: this.cpu.instructions,
      totalCycles: this.totalCycles,
      frames: this.frames,
      ppiA8: this.ppiA8,
      ppiAA: this.ppiAA,
      subslots: this.subslotRegisters.slice(),
      vdpMode: this.vdp.getMode(),
      vdpRegisters: Array.from(this.vdp.registers),
      vramHash,
      frameHash,
      nonzeroPixels: nonzero,
      unknownOpcodes: Array.from(this.cpu.unknownOpcodes),
      cartridge: this.cartridge ? this.cartridge.name : null,
      mapperWrites: this.cartridge && this.cartridge.registerWrites ? this.cartridge.registerWrites.slice(-16) : [],
    };
  }
}

export { VDP_CYCLES_PER_LINE, VDP_LINES };
