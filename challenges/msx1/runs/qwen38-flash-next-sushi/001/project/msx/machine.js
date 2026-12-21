// MSX1 machine: Z80, TMS9918/28 VDP, AY-3-8910 PSG, 8255 PPI, keyboard matrix,
// 64 kB RAM and the four-slot memory system.
//
// Clocks (master crystal = 14.31818 MHz / 4):
//   master  3.579545 MHz  -> VDP and SCC
//   CPU     1.789772 MHz  -> Z80, PSG (master / 2)
// so one scan line (228 master cycles) is 114 T-states and a 60 Hz frame of
// 262 lines is 29868 T-states.

import { Z80 } from './z80.js';
import { Vdp, TMS9918, TMS9928, PALETTE } from './vdp.js';
import { Psg, AudioFifo, STEP_TSTATES } from './psg.js';
import { Keyboard } from './keyboard.js';
import { createMapper, Plain, PAGE_SHIFT, PAGE_SIZE } from './mappers.js';

export const MASTER_CLOCK = 3579545;
export const CPU_CLOCK = MASTER_CLOCK / 2;
export const LINE_TSTATES = 114;                 // 228 master cycles
export const PSG_RATE = CPU_CLOCK / STEP_TSTATES; // chip steps per second

const RAM = 0;
const ROM = 1;
const NONE = 2;

export class Machine {
  constructor(options = {}) {
    this.masterClock = options.masterClock || MASTER_CLOCK;
    this.vdpChip = options.vdp === TMS9928 ? TMS9928 : TMS9918;
    this.kbd = new Keyboard();
    this.audio = new AudioFifo();
    this.ram = new Uint8Array(0x10000);

    // Slot table: [primary][secondary][page] -> mapper | 'ram' | null
    this.table = [];
    for (let s = 0; s < 4; s++) {
      const subs = [];
      for (let u = 0; u < 4; u++) subs.push(new Array(8).fill(null));
      this.table.push(subs);
    }
    // PPI port A assigns a primary slot to each 16 kB pair, $FFFF the same
    // way for sub-slots; both are 2 bits per page pair.
    this.expander = [false, false, false, false];
    this.slotSel = new Uint8Array(4);
    this.subSel = new Uint8Array(4);

    this.kind = new Uint8Array(8);
    this.src = new Array(8).fill(null);
    this.base = new Int32Array(8);
    this.map = new Array(8).fill(null);

    this.t = 0;
    this.irq = false;
    this.nmi = false;
    this.vdpIrq = false;
    this.sccDiv = 0;
    this.frames = 0;
    this.kernelSeed = null;
    this.audioSamples = new Float32Array(4096);
    // Joystick ports, active low, bit order as on the MSX connector:
    // 0 up, 1 down, 2 left, 3 right, 4 trigger A, 5 trigger B, 6-7 spare.
    this.joy = [0xff, 0xff];


    this.vdp = new Vdp(this);
    this.ppi = new Ppi8255(this);
    this.psg = new Psg(this, this.audio);
    this.cpu = new Z80(this);

    this.palette = this.vdp.pal;              // $9A/$9B writes go to the VDP
    this.paletteIndex = 0;
    this.psg.registers = this.psg.r;          // alias used by debug tools

    this.onCapsLed = null;
    this.onMotor = null;
    this.onFrame = null;

    this.attachRam(3, 0);
    this.powerUp();
  }

  // ---- configuration ----------------------------------------------------
  attachRam(slot, sub = 0) {
    for (let p = 0; p < 8; p++) this.table[slot][sub][p] = 'ram';
    this.updatePages();
  }

  attachMapper(slot, mapper, sub = 0, pages = null) {
    for (let p = 0; p < 8; p++) {
      if (pages && !pages.includes(p)) continue;
      if (mapper.pages[p] < 0) continue;                 // device does not cover it
      this.table[slot][sub][p] = mapper;
    }
    this.updatePages();
  }

  detachSlot(slot, sub = 0) {
    this.table[slot][sub].fill(null);
    this.updatePages();
  }

  setSecondarySlotEnabled(slot, on) { this.expander[slot] = !!on; this.updatePages(); }

  /**
   * Map a BIOS image into slot 0: up to 32 kB at $0000, anything beyond that
   * as an extension ROM at $8000 (this is how the C-BIOS main + logo pair is
   * shipped as one file).  Pages that the image does not cover stay unmapped,
   * so a 32 kB BIOS leaves $8000-$FFFF without a ROM, exactly like a real MSX1
   * that has no BASIC ROM plugged in.
   */
  loadBios(bytes, name = 'bios') {
    this.detachSlot(0);
    const main = bytes.length > 0x8000 ? bytes.subarray(0, 0x8000) : bytes;
    this.bios = new Plain(main, 0x0000, false, name);
    this.attachMapper(0, this.bios);
    if (bytes.length > 0x8000) {
      this.biosExt = new Plain(bytes.subarray(0x8000), 0x8000, false, name + '/ext');
      this.attachMapper(0, this.biosExt);
    } else this.biosExt = null;
    return this.bios;
  }

  loadLogo(bytes, name = 'logo') {
    this.logo = new Plain(bytes, 0x8000, false, name);
    this.attachMapper(0, this.logo);
    return this.logo;
  }

  loadCart(bytes, type = 'auto', name = 'cart') {
    const m = createMapper(type, bytes, name);
    this.detachSlot(1);
    this.cart = m;
    this.attachMapper(1, m);
    this.updatePages();
    this.kernelSeed = m;
    return m;
  }

  ejectCart() { this.detachSlot(1); this.cart = null; this.kernelSeed = null; this.updatePages(); }

  get hz() { return this.vdpChip; }
  set hz(v) { this.vdpChip = v === TMS9928 ? TMS9928 : TMS9918; this.vdp.setChip(this.vdpChip); }

  // ---- power on ---------------------------------------------------------
  powerUp() {
    this.ram.fill(0);                       // openMSX randomises this; zeros are fine
    this.t = 0;
    this.frames = 0;
    this.irq = false;
    this.nmi = false;
    this.vdpIrq = false;
    this.ppi.reset();
    this.slotSel.fill(0);
    this.subSel.fill(0);
    this.setPrimarySlots(0xf0);        // BIOS + logo at $0000-$BFFF, RAM at $C000+
    this.palette.set(PALETTE);
    this.audio.clear();
    this.vdp.setChip(this.vdpChip);
    this.vdp.reset();
    this.ppi.reset();
    this.psg.reset();
    if (this.cart && this.cart.reset) this.cart.reset();
    this.updatePages();
    this.kernelSeed = this.cart || null;
    this.cpu.reset();
  }

  softReset() {
    this.nmi = true;
    this.cpu.nmiQueued = true;
    this.ppi.reset();
    this.vdp.reset();
    this.psg.reset();
    if (this.cart && this.cart.reset) this.cart.reset();
    this.updatePages();
    this.kernelSeed = this.cart || null;
    this.nmi = false;
  }

  // ---- page resolution --------------------------------------------------
  /** PPI port A: two bits per 16 kB page pair pick the primary slot. */
  setPrimarySlots(v) {
    v &= 0xff;
    const s = this.slotSel;
    if (s[0] === (v & 3) && s[1] === ((v >> 2) & 3) &&
        s[2] === ((v >> 4) & 3) && s[3] === ((v >> 6) & 3)) return;
    s[0] = v & 3; s[1] = (v >> 2) & 3; s[2] = (v >> 4) & 3; s[3] = (v >> 6) & 3;
    this.updatePages();
  }

  updatePages() {
    let scc = null;
    for (let p = 0; p < 8; p++) {
      const pair = p >> 1;
      const slot = this.slotSel[pair] & 3;
      const sub = this.expander[slot] ? this.subSel[pair] & 3 : 0;
      const e = this.table[slot][sub][p];
      if (!e) { this.kind[p] = NONE; this.src[p] = null; this.map[p] = null; continue; }
      if (e === 'ram') {
        this.kind[p] = RAM; this.src[p] = this.ram; this.base[p] = 0; this.map[p] = null;
        continue;
      }
      this.map[p] = e;
      const b = e.pages[p];
      if (b < 0) { this.kind[p] = NONE; this.src[p] = null; }
      else { this.kind[p] = ROM; this.src[p] = e.rom; this.base[p] = (b - p) << PAGE_SHIFT; }
      if (e.scc && e.sccEnabled) scc = e.scc;
    }
    this.scc = scc;
  }

  // ---- memory -----------------------------------------------------------
  read(addr) {
    addr &= 0xffff;
    const p = addr >> PAGE_SHIFT;
    const k = this.kind[p];
    if (k <= ROM) {
      if (k === ROM && this.scc && p === 4 && addr >= 0x9800) return this.scc.read(addr & 0xff);
      return this.src[p][addr + this.base[p]];
    }
    return 0xff;
  }

  peek(addr) { return this.read(addr); }

  write(addr, v) {
    addr &= 0xffff; v &= 0xff;
    if (addr >= 0xfff8) {
      for (let i = 0; i < 4; i++) {
        const slot = this.slotSel[i] & 3;
        if (this.expander[slot]) {
          this.subSel[i] = (v >> (i * 2)) & 3;
          this.updatePages();
          return;
        }
      }
    }
    const p = addr >> PAGE_SHIFT;
    const k = this.kind[p];
    if (k === RAM) { this.ram[addr] = v; return; }
    if (k === NONE) return;
    if (k === ROM && this.scc && p === 4 && addr >= 0x9800) { this.scc.write(addr & 0xff, v); return; }
    const m = this.map[p];
    if (!m) return;
    m.write(addr, v);
    if (m.switchable) this.updatePages();
  }

  // ---- I/O --------------------------------------------------------------
  ioRead(port) {
    port &= 0xff;
    switch (port) {
      case 0x98: return this.vdp.readData();
      case 0x99: return this.vdp.readStatus();
      case 0xa1: case 0xa2: return this.psg.readData();
      case 0xa8: return this.ppi.readA();
      case 0xa9: return this.ppi.readB();
      case 0xaa: case 0xab: return this.ppi.readC();
      default: return 0xff;
    }
  }

  /**
   * The byte the PSG sees on port A.  PPI port C bit 5 (SELJS) picks which
   * joystick connector feeds the chip; both read 0xff when nothing is pressed.
   */
  joyPort() { return (this.ppi.c & 0x20) ? this.joy[1] : this.joy[0]; }


  ioWrite(port, v) {
    port &= 0xff; v &= 0xff;
    switch (port) {
      case 0x98: this.vdp.writeData(v); return;
      case 0x99: this.vdp.writeControl(v); return;
      case 0x9a: this.paletteIndex = v & 0x0f; return;
      case 0x9b: this.vdp.writePalette(this.paletteIndex, PALETTE[v & 0x0f]); return;
      case 0xa0: this.psg.selectRegister(v); return;
      case 0xa1: this.psg.writeData(v); return;
      case 0xa2: this.psg.writeData(v); return;     // YM2149: the read port takes writes too
      case 0xfc: case 0xfd: case 0xfe: case 0xff: return;   // no memory mapper on MSX1
      default: break;
    }
    if (port >= 0xa8 && port <= 0xaf) this.ppi.write(port & 3, v);
  }

  // ---- timing -----------------------------------------------------------
  /** Run until the VDP starts a new frame; returns the number of frames run. */
  runFrame(maxTStates = LINE_TSTATES * 400) {
    const start = this.t;
    const before = this.vdp.frames;
    while (this.vdp.frames === before && this.t - start < maxTStates) {
      this.runSlice();
    }
    this.psg.flush();
    this.frames++;
    if (this.onFrame) this.onFrame(this);
    return this.vdp.frames - before;
  }

  /**
   * Run the CPU for about `slice` T-states, then let the video and audio
   * hardware catch up with the time the CPU actually used. The CPU stops at
   * instruction boundaries, so a slice can overshoot slightly.
   */
  runSlice(slice = 32) {
    const seed = this.kernelSeed;
    if (seed && this.map[this.cpu.pc >> 13] === seed) {
      this.kernelSeed = null;
      // A real MSX kernel leaves CSRSW set: POST ends with INITMS(1), "show
      // the cursor".  C-BIOS clears the whole variable block and never calls
      // it, and cartridges that only read CSRSW then spin forever inside the
      // BIOS cursor blink, so restore the documented value as the cartridge
      // takes the CPU - after the BIOS cleared it, before anything reads it.
      this.ram[0xfca9] = 1;
    }
    const t0 = this.t;
    this.cpu.run(slice);
    const used = this.t - t0;
    this.vdp.step(used);
    this.irq = this.vdpIrq;
    this.stepAudio();
  }

  stepAudio() {
    const psg = this.psg, fifo = this.audio;
    const t = this.t;
    let steps = Math.floor((t - psg.lastT) / STEP_TSTATES);
    if (steps <= 0) return;
    if (steps > 8192) steps = 8192;
    psg.lastT += steps * STEP_TSTATES;
    const scc = this.scc;
    if (!scc) { for (let i = 0; i < steps; i++) fifo.push(psg.tick()); return; }
    for (let i = 0; i < steps; i++) {
      if ((this.sccDiv = (this.sccDiv + 1) & 3) === 0) scc.tick();
      fifo.push(psg.tick() + scc.value());
    }
  }

  /**
   * Resample the chip-rate audio of the last frame into `out` at `outRate`
   * using linear interpolation. Returns the number of frames written.
   */
  collectAudio(out, outRate) {
    const step = PSG_RATE / outRate;
    const fifo = this.audio;
    let produced = 0;
    while (fifo.n > 1 && produced * 2 + 1 < out.length) {
      const j0 = fifo.r, j1 = (fifo.r + 1) & fifo.mask;
      const a = fifo.buf[j0], b = fifo.buf[j1];
      const frac = fifo.frac || 0;
      const v = a + (b - a) * frac;
      out[produced * 2] = v * 0.35;
      out[produced * 2 + 1] = v * 0.35;
      produced++;
      fifo.frac = frac + step;
      while (fifo.frac >= 1) {
        fifo.frac -= 1;
        fifo.r = (fifo.r + 1) & fifo.mask;
        fifo.n--;
      }
    }
    return produced;
  }

  // ---- input ------------------------------------------------------------
  keyDown(code) { return this.kbd.press(code); }
  keyUp(code) { return this.kbd.release(code); }
  clearKeys() { this.kbd.clear(); }

  /** bit: 0 up, 1 down, 2 left, 3 right, 4 trigger A, 5 trigger B (active low). */
  setJoystick(player, bit, down) {
    const j = this.joy[player & 1];
    this.joy[player & 1] = down ? (j & ~(1 << bit)) & 0xff : (j | (1 << bit)) & 0xff;
  }

  clearJoystick() { this.joy[0] = this.joy[1] = 0xff; }


  // ---- state ------------------------------------------------------------
  getState() {
    return {
      v: 1, t: this.t, frames: this.frames, slotSel: Array.from(this.slotSel), subSel: Array.from(this.subSel),
      cpu: this.cpu.getState(), vdp: this.vdp.getState(), psg: this.psg.getState(),
      ppi: this.ppi.getState(), ram: Array.from(this.ram),
      cart: this.cart ? this.cart.getState() : null,
      cartType: this.cart ? this.cart.title : null,
      palette: Array.from(this.palette),
    };
  }

  setState(s) {
    this.slotSel = Uint8Array.from(s.slotSel); this.subSel = Uint8Array.from(s.subSel);
    this.ram.set(Uint8Array.from(s.ram));
    this.vdp.setState(s.vdp);
    this.psg.setState(s.psg);
    this.ppi.setState(s.ppi);
    this.palette.set(s.palette);
    this.t = s.t; this.frames = s.frames || 0;
    this.updatePages();
    if (this.cart && s.cart) this.cart.setState(s.cart);
    this.cpu.setState(s.cpu);
    this.irq = this.vdpIrq;
  }
}

// ---------------------------------------------------------------------------
// Intel 8255 as wired in an MSX: port A = primary slot select, port B =
// keyboard row data, port C = row select (low nibble) and switches/LEDs (high).
// ---------------------------------------------------------------------------
class Ppi8255 {
  constructor(machine) {
    this.m = machine;
    this.reset();
  }

  reset() {
    this.ctrl = 0x80;                    // all ports output after reset? MSX uses $82
    this.a = 0x00;                       // slot select latch
    this.b = 0xff;
    this.c = 0x0f;                       // low nibble = row 15, high nibble = switches
    this.row = 15;
    this.motor = false;
    this.capsLed = false;
    this.click = 0;
    this.outC1 = 0x0f;
  }

  dirA() { return (this.ctrl & 0x02) !== 0; }
  dirB() { return (this.ctrl & 0x02) === 0 ? false : (this.ctrl & 0x02) !== 0; }

  readA() { return this.a; }


  readB() {
    const row = this.row & 0x0f;
    let v = row < 12 ? this.m.kbd.readRow(row) : 0xff;
    return v & 0xff;
  }

  readC() {
    // low nibble reads back the row select, high nibble the case switches
    return (this.row & 0x0f) | (this.readC1() << 4);
  }

  readC1() {
    let v = 0x0f;                        // pause / select / drive-off all high
    if (this.m.psg) v &= ~(this.m.psg.chgsnd ? 0 : 0);
    return v;
  }

  write(n, v) {
    v &= 0xff;
    if (n === 3) {                       // control word
      if (v & 0x80) {
        this.ctrl = v;
      } else {
        const line = (v >> 1) & 0x0f;
        const set = (v & 1) !== 0;
        if (line >= 8) {                 // reset/set port C bit (5-7 -> high nibble)
          const bit = line - 8;
          const mask = 0x10 << bit;
          this.c = set ? (this.c | mask) : (this.c & ~mask);
          if (bit >= 1) this.writeC1((this.c >> 4) & 0x0f);
        } else if (line >= 4) {          // port B bit set/reset
          const bit = line - 4;
          const mask = 1 << bit;
          this.b = set ? (this.b | mask) : (this.b & ~mask);
        } else {                         // port A bit set/reset
          const bit = line;
          const mask = 1 << bit;
          this.a = set ? (this.a | mask) : (this.a & ~mask);
          this.m.setPrimarySlots(this.a);
        }
      }
      return;
    }
    if (n === 0) {                       // primary slot select
      this.a = v;
      this.m.setPrimarySlots(v);
      return;
    }
    if (n === 1) { this.b = v; return; }
    if (n === 2) {                       // port C
      const prev = this.c;
      this.c = v;
      this.row = v & 0x0f;
      if ((prev ^ v) & 0xf0) this.writeC1((v >> 4) & 0x0f);
    }
  }

  writeC1(v) {
    const prev = this.outC1;
    this.outC1 = v;
    const m = this.m;
    if ((prev ^ v) & 1 && m.onMotor) m.onMotor((v & 1) === 0);
    if ((prev ^ v) & 4 && m.onCapsLed) m.onCapsLed((v & 4) === 0);
    this.click = (v & 8) !== 0;
  }

  getState() { return { ctrl: this.ctrl, a: this.a, b: this.b, c: this.c, row: this.row, c1: this.outC1 }; }
  setState(s) {
    this.ctrl = s.ctrl; this.a = s.a; this.b = s.b; this.c = s.c; this.row = s.row;
    this.outC1 = s.c1;
  }
}
