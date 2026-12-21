// TMS9918 (60 Hz) / TMS9928 (50 Hz) VDP as found in an MSX1, 16 kB VRAM.
//
// The screen is rendered once per frame, at the moment the frame interrupt is
// raised. MSX1 software that changes tables mid-frame loses a little detail,
// everything else looks right, and the cost stays low enough for JS.
//
// Register layout follows what MSX1 firmware actually writes (C-BIOS) and is
// the V99x8-compatible one: the mode bits are R1.4 (text) / R1.3 (multicolour)
// / R0.1 (graphics II), the display and interrupt enables are R1.6 and R1.5,
// and the table registers are R2 name, R3 colour, R4 pattern, R5 sprite
// attribute, R6 sprite pattern.  A table lives in a window whose set bits come
// from the register and whose clear bits come from the index, so an access is
// `base & (index | ~used)`; that is how the chip mirrors its tables.
//
// Colour-table nibbles are looked up in the fixed 16-colour palette (as
// openMSX does); the per-8-pixel-block four-colour restriction of the real
// TMS9918 is not modelled.

export const TMS9918 = 60;
export const TMS9928 = 50;

// R0 (only bits 0-1 are writable on an MSX1 VDP)
const R0_M3 = 0x02;      // graphics II (screen 2)
// R1
const R1_MAGNIFY = 0x01; // sprites magnified 8x horizontally
const R1_SIZE16 = 0x02;  // 16x16 sprites
const R1_M2 = 0x08;      // multicolour (screen 3)
const R1_M1 = 0x10;      // text (screen 0)
const R1_IE = 0x20;      // frame interrupt enable
const R1_DISPLAY = 0x40; // display enabled (cleared = blank)

// Bits an MSX1 VDP accepts per register (0-7), from the chip's pinout.
const VALUE_MASKS = [0x03, 0xfb, 0x0f, 0xff, 0x07, 0x7f, 0x07, 0xff];

// Status register bits.
const ST_5TH = 0x40;     // too many sprites on one line
const ST_COL = 0x20;     // sprite collision
const ST_NUM = 0x1f;     // number of the first sprite that was too much
// What a read of the status port actually returns: the TMS9918 keeps the
// 5th-sprite number internal, so bits 0-4 and 6... only F, the 5th-sprite and
// the collision bit (plus the light-pen flag, which this machine has no source
// for) are on the bus.  Software that tests the frame flag by parity - `in
// a,(c)` / `jp p`, which several MSX1 carts use - depends on the rest reading
// as zero.
const ST_READ = 0xe4;

// The sixteen colours of the TMS9928 as an MSX1 uses them, in the order the
// colour number actually selects.  Measured, not remembered: `tools/palette-probe
// .rom` walks register 7 and colour table entry 0 through every number, and
// `tools/palette-read.mjs` reads the result back out of a screenshot sweep.  The
// previous table here held the right sixteen colours in a partly shuffled order,
// which is why a game whose sky is colour 7 (Antarctic Adventure) came out
// yellow instead of cyan and its light grey at 14 came out red.
export const PALETTE = [
  0x000000, 0x000000, 0x40b74a, 0x75cf7e, 0x5956d7, 0x8077ef, 0xb85f51, 0x66dbee,
  0xd9665a, 0xfd8a7e, 0xccc360, 0xded088, 0x3ba142, 0xb667b4, 0xcccccc, 0xffffff,
];

// One raster line is 228 master cycles; the Z80 in an MSX1 runs at half that,
// so the machine's T-state counter advances 114 per line.
const LINE_TSTATES = 114;

// Display modes, indexed by the M5..M1 bits as they decode on a TMS9918.
const MODE_NAMES = ['g1', 'txt', 'mc', 'bogus', 'g2', 'txtq', 'mcq', 'bogus'];

export class Vdp {
  constructor(machine) {
    this.m = machine;
    this.vram = new Uint8Array(16384);
    this.reg = new Uint8Array(8);
    this.frame = new Uint32Array(256 * 192);
    this.pal = Int32Array.from(PALETTE);       // the $9A/$9B palette
    this.palFg = Int32Array.from(PALETTE);   // entry 0 replaced by the sky colour
    // scratch space for one sprite pass
    this.spY = new Int32Array(32);
    this.spX = new Int32Array(32);
    this.spP = new Int32Array(32);
    this.spA = new Int32Array(32);
    this.spCnt = new Int32Array(192);
    this.spIds = new Int32Array(192 * 4);
    this.spHit = new Uint8Array(192 * 256);
    this.dirty = true;
    this.reset();
  }

  reset() {
    this.reg.fill(0);
    this.status = 0;
    this.addr = 0;
    this.readLatch = 0;
    this.writeMode = true;
    this.firstByte = 0;
    this.waitSecond = false;
    this.chip = this.chip || TMS9918;
    this.tables = null;
    this.lineCycles = 0;
    this.frames = 0;
    this.nextStatus = 0;
    this.m.vdpIrq = false;
  }

  setChip(c) { this.chip = c; this.lineCycles = 0; }
  get hz() { return this.chip; }
  get linesPerFrame() { return this.chip === TMS9928 ? 313 : 262; }
  get frameCycles() { return this.linesPerFrame * LINE_TSTATES; }
  get displayOn() { return (this.reg[1] & R1_DISPLAY) !== 0; }
  /** Border colour: on an MSX1 that is the same sky colour as colour 0. */
  get borderColor() { return this.pal[this.reg[7] & 0x0f]; }

  /** Colour register $9A/$9B: palette entry `i` becomes the RGB value `v`. */
  writePalette(i, v) { this.pal[i & 15] = v & 0xffffff; this.dirty = true; }

  // ---- ports ------------------------------------------------------------
  // 0x98: VRAM data. 0x99: status (read) / address+register (write)
  writeData(v) {
    this.vram[this.addr & 0x3fff] = v & 0xff;
    this.addr = (this.addr + 1) & 0x3fff;
    this.readLatch = v & 0xff;
    this.waitSecond = false;          // a data write aborts a control write
    this.dirty = true;
  }

  /**
   * The chip keeps a read buffer: setting a read address fetches that byte
   * already (see the read-ahead in writeControl), and reading the port hands
   * out the buffer and then advances to the next byte.  That is why RDVRM in
   * the BIOS needs exactly one IN after setting the address.
   */
  readData() {
    const out = this.readLatch;
    this.addr = (this.addr + 1) & 0x3fff;
    this.readLatch = this.vram[this.addr];
    return out;
  }

  /**
   * Control port.  The first byte of a pair is always latched (it is a value,
   * never a command), the second one says what to do with it.
   */
  writeControl(v) {
    v &= 0xff;
    if (!this.waitSecond) {
      // On an MSX1 the low half of a VRAM address takes effect immediately.
      this.addr = (this.addr & 0x3f00) | v;
      this.firstByte = v;
      this.waitSecond = true;
      return;
    }
    this.waitSecond = false;
    if (v & 0x80) {
      this.writeRegister(v & 7, this.firstByte);
      // A register write also pokes the high half of the VRAM address on this
      // chip, which demos such as Waves rely on.
      this.addr = ((v << 8) | (this.addr & 0xff)) & 0x3fff;
    } else {
      this.addr = ((v & 0x3f) << 8) | this.firstByte;
      this.writeMode = (v & 0x40) !== 0;
      if (!this.writeMode) this.readLatch = this.vram[this.addr];   // read ahead
    }
  }

  writeRegister(n, v) {
    n &= 7;
    v &= VALUE_MASKS[n];
    this.reg[n] = v;
    this.tables = null;
    this.dirty = true;
    if (n === 1 && !(v & R1_IE)) {
      this.status &= ~0x80;
      this.m.vdpIrq = false;
    }
  }

  readStatus() {
    const s = this.status;
    this.status &= ~0x80;
    this.m.vdpIrq = false;
    this.waitSecond = false;          // aborts a control write in progress
    return s & ST_READ;
  }

  // ---- table addressing -------------------------------------------------
  /**
   * Window base for a table register: the register selects the high bits and
   * the bits the index will supply are set, so that an access can be computed
   * as `(base & ~used) | (index & used)`.
   */
  static window(reg, shift) {
    return ((reg << shift) | ((1 << shift) - 1)) & 0x3fff;
  }

  tablesNow() {
    if (this.tables) return this.tables;
    const r = this.reg;
    // M5..M1 as the chip wires them: R0.1/2/3 and R1.3/4.
    const base = ((r[0] & 0x0e) << 1) | ((r[1] & R1_M2) >> 2) | ((r[1] & R1_M1) >> 4);
    const mode = base < MODE_NAMES.length ? MODE_NAMES[base] : 'bogus';
    const text = mode === 'txt' || mode === 'txtq';
    const g2 = base === 4;                 // graphics II: 8 kB colour table
    const wide = g2 || base === 8;         // 8 kB pattern window as well
    // Graphics II mixes the colour-table register into the pattern base; those
    // bits fall inside the window the index supplies, so only bit 13 of R4 can
    // move the table.
    const pt = g2
      ? ((r[4] << 11) | ((r[3] & 0x1f) << 6) | 0x3f) & 0x3fff
      : Vdp.window(r[4], 11);
    const t = {
      mode,
      base,
      text,
      sprites: !text && mode !== 'bogus',
      nt: Vdp.window(r[2], 10),
      ct: Vdp.window(r[3], 6),
      pt,
      sat: Vdp.window(r[5], 7),
      spt: Vdp.window(r[6], 11),
      // index bits each table actually uses
      ntU: text ? 0x0fff : 0x03ff,
      ctU: wide ? 0x1fff : 0x3f,
      ptU: wide ? 0x1fff : 0x07ff,
      // Which 2 kB pattern bank a character row reads from comes from bits 9-8
      // of its name-table index - the row number divided by 8 - and the chip
      // ANDs those two bits with R4.1/R4.0.  With the R4 low bits clear there is
      // no banking at all and one 2 kB table serves the whole screen, which is
      // what C-BIOS does: it runs SCREEN 2 with R4=$00 and puts its logo tiles
      // in rows 4-13 as pattern numbers above $80.
      g2bank: r[4] & 3,
    };
    this.tables = t;
    return t;
  }

  /** Read a byte from a table window: the register holds the high bits and the
    * index the low ones, so a table mirrors inside its own window. */
  static pick(vram, base, used, index) {
    return vram[((base & ~used) | (index & used)) & 0x3fff];
  }

  // ---- frame timing -----------------------------------------------------
  /** Advance by `cycles` T-states. Returns true on a frame boundary. */
  step(cycles) {
    let wrapped = false;
    this.lineCycles += cycles;
    const total = this.frameCycles;
    while (this.lineCycles >= total) {
      this.lineCycles -= total;
      wrapped = true;
      this.newFrame();
    }
    return wrapped;
  }

  newFrame() {
    this.frames++;
    this.render();
    // The sprite flags collected while drawing the frame that just ended are
    // reported from now on.  The frame flag itself is raised by the display
    // generator on every frame whether or not the interrupt is enabled: R1.5
    // only gates the INT pin.  SCREEN 2 carts that run with R1=$E2 (display on,
    // interrupt off) poll bit 7 themselves and hang if it never goes up.
    this.status = (this.status & ~0x7f) | (this.nextStatus & 0x7f) | 0x80;
    this.nextStatus = 0;
    this.m.vdpIrq = (this.reg[1] & R1_IE) !== 0;
  }

  /** Colour 0 / border / "sky" colour, which on an MSX1 are all R7's low half. */
  get bgColorIndex() { return this.reg[7] & 0x0f; }

  // ---- rendering --------------------------------------------------------
  render() {
    const t = this.tablesNow();
    const out = this.frame;
    const pf = this.palFg;
    const sky = this.pal[this.reg[7] & 0x0f];
    for (let i = 0; i < 16; i++) pf[i] = this.pal[i];
    pf[0] = sky;                        // colour 0 is the sky, not transparent
    out.fill(sky);
    this.dirty = false;
    if (!this.displayOn) return;

    switch (t.mode) {
      case 'g1': this.drawG1(t, pf, out); break;
      case 'g2': this.drawG2(t, pf, out); break;
      case 'txt': this.drawTxt(t, pf, out); break;
      case 'txtq': this.drawTxtQ(t, pf, out); break;
      case 'mc': this.drawMC(t, pf, out); break;
      case 'mcq': this.drawMCQ(t, pf, out); break;
      default: this.drawBogus(pf, out); break;
    }
    if (t.sprites) this.drawSprites(t, pf, out);
  }

  // Screen 0: 40x24 characters of 6 by 8 pixels, both colours from R7.
  drawTxt(t, pf, out) {
    const v = this.vram, r7 = this.reg[7];
    const fg = pf[r7 >> 4], bg = pf[r7 & 0x0f];
    for (let line = 0; line < 192; line++) {
      const o = line * 256, row = (line >> 3) * 40, l = line & 7;
      let x = 8;
      for (let c = 0; c < 40; c++) {
        // The name window is 4 kB wide, so the table sits at index bit 11.
        const ch = Vdp.pick(v, t.nt, t.ntU, row + c + 0x800);
        const bits = Vdp.pick(v, t.pt, t.ptU, ch * 8 + l);
        for (let i = 0; i < 6; i++) out[o + x + i] = (bits & (0x80 >> i)) ? fg : bg;
        x += 6;
      }
    }
  }

  // The same, with the charset spread over four 2 kB blocks.
  drawTxtQ(t, pf, out) {
    const v = this.vram, r7 = this.reg[7];
    const fg = pf[r7 >> 4], bg = pf[r7 & 0x0f];
    for (let line = 0; line < 192; line++) {
      const o = line * 256, row = (line >> 3) * 40, l = line & 7;
      const quarter = (line & 0xc0) << 2;
      let x = 8;
      for (let c = 0; c < 40; c++) {
        const ch = Vdp.pick(v, t.nt, t.ntU, row + c + 0x800);
        const bits = Vdp.pick(v, t.pt, 0x1fff, ((quarter | ch) * 8) + l);
        for (let i = 0; i < 6; i++) out[o + x + i] = (bits & (0x80 >> i)) ? fg : bg;
        x += 6;
      }
    }
  }

  // Screen 1: 32x24 characters, one colour byte for every eight of them.
  drawG1(t, pf, out) {
    const v = this.vram;
    for (let line = 0; line < 192; line++) {
      const o = line * 256, row = (line >> 3) * 32, l = line & 7;
      for (let col = 0; col < 32; col++) {
        const ch = Vdp.pick(v, t.nt, t.ntU, row + col);
        const cb = Vdp.pick(v, t.ct, t.ctU, ch >> 3);
        const fg = pf[cb >> 4], bg = pf[cb & 0x0f];
        const bits = Vdp.pick(v, t.pt, t.ptU, ch * 8 + l);
        const x = col * 8;
        for (let i = 0; i < 8; i++) out[o + x + i] = (bits & (0x80 >> i)) ? fg : bg;
      }
    }
  }

  // Screen 2: 32x24 characters with a colour byte per character row.
  drawG2(t, pf, out) {
    const v = this.vram;
    for (let line = 0; line < 192; line++) {
      const o = line * 256, row = (line >> 3) * 32, l = line & 7;
      const quarter = ((line >> 6) & t.g2bank) * 0x800;
      for (let col = 0; col < 32; col++) {
        const ch = Vdp.pick(v, t.nt, t.ntU, row + col);
        const i = ch * 8 + l + quarter;
        const bits = Vdp.pick(v, t.pt, t.ptU, i);
        const cb = Vdp.pick(v, t.ct, t.ctU, i);
        const fg = pf[cb >> 4], bg = pf[cb & 0x0f];
        const x = col * 8;
        for (let b = 0; b < 8; b++) out[o + x + b] = (bits & (0x80 >> b)) ? fg : bg;
      }
    }
  }

  // Screen 3: colour cells of 4 by 4 pixels; here the pattern table holds the
  // colour bytes and there is no pixel pattern at all.
  drawMC(t, pf, out) {
    const v = this.vram;
    for (let line = 0; line < 192; line++) {
      const o = line * 256, row = (line >> 3) * 32, cl = (line >> 2) & 7;
      for (let col = 0; col < 32; col++) {
        const ch = Vdp.pick(v, t.nt, t.ntU, row + col);
        const cb = Vdp.pick(v, t.pt, t.ptU, ch * 8 + cl);
        const x = col * 8;
        out.fill(pf[cb >> 4], o + x, o + x + 4);
        out.fill(pf[cb & 0x0f], o + x + 4, o + x + 8);
      }
    }
  }

  // Multicolour with the colour bytes spread over the full 8 kB pattern space.
  drawMCQ(t, pf, out) {
    const v = this.vram;
    for (let line = 0; line < 192; line++) {
      const o = line * 256, row = (line >> 3) * 32, cl = (line >> 2) & 7;
      const quarter = (line * 4) & ~0xff;
      for (let col = 0; col < 32; col++) {
        const ch = Vdp.pick(v, t.nt, t.ntU, row + col);
        const cb = Vdp.pick(v, t.pt, 0x1fff, ((quarter | ch) * 8) + cl);
        const x = col * 8;
        out.fill(pf[cb >> 4], o + x, o + x + 4);
        out.fill(pf[cb & 0x0f], o + x + 4, o + x + 8);
      }
    }
  }

  // Mode combinations a TMS9918 cannot really do: a fixed stripe pattern.
  drawBogus(pf, out) {
    const r7 = this.reg[7];
    const fg = pf[r7 >> 4], bg = pf[r7 & 0x0f];
    for (let line = 0; line < 192; line++) {
      const o = line * 256;
      out.fill(bg, o, o + 8);
      let x = 8;
      for (let i = 0; i < 40; i++) {
        out.fill(fg, o + x, o + x + 4);
        out.fill(bg, o + x + 4, o + x + 6);
        x += 6;
      }
      out.fill(bg, o + 248, o + 256);
    }
  }

  /**
   * Sprite mode 1: 8x8 or 16x16 sprites, at most four per line, the one that
   * comes first in the attribute table on top.  The y coordinate is a modular
   * offset, so a sprite placed below the beam wraps to the top of the screen,
   * and a y of 208 ends the table.  A colour of 0 never draws and never
   * collides.
   */
  drawSprites(t, pf, out) {
    const v = this.vram;
    const r = this.reg;
    const size = (r[1] & R1_SIZE16) !== 0 ? 16 : 8;
    const mag = (r[1] & R1_MAGNIFY) !== 0;
    const magSize = mag ? size * 2 : size;
    const patMask = size === 16 ? 0xfc : 0xff;
    const spt = t.spt;

    const ys = this.spY, xs = this.spX, ps = this.spP, as = this.spA;
    const cnt = this.spCnt, ids = this.spIds, hit = this.spHit;
    cnt.fill(0);
    hit.fill(0);
    let fifth = -1;

    for (let s = 0; s < 32; s++) {
      const p = s * 4;
      const y = Vdp.pick(v, t.sat, 0x7f, p);
      if (y === 208) break;                       // end of the table
      const attr = Vdp.pick(v, t.sat, 0x7f, p + 3);
      ys[s] = y;
      xs[s] = Vdp.pick(v, t.sat, 0x7f, p + 1) - ((attr & 0x80) ? 32 : 0);
      ps[s] = Vdp.pick(v, t.sat, 0x7f, p + 2) & patMask;
      as[s] = attr & 0x0f;
      if (as[s] === 0) continue;                  // invisible, and no collision
      for (let yy = 0; yy < magSize; yy++) {
        const ly = (y + yy) & 0xff;
        if (ly >= 192) continue;
        const c = cnt[ly];
        if (c >= 4) { if (fifth < 0) fifth = s; continue; }
        ids[ly * 4 + c] = s;
        cnt[ly] = c + 1;
      }
    }
    if (fifth >= 0) this.nextStatus = (this.nextStatus & ~ST_NUM) | ST_5TH | (fifth & ST_NUM);

    for (let ly = 0; ly < 192; ly++) {
      const c = cnt[ly];
      if (c === 0) continue;
      const o = ly * 256;
      for (let k = c - 1; k >= 0; k--) {          // last sprite first
        const s = ids[ly * 4 + k];
        const col = pf[as[s]];
        const row = mag ? (((ly - ys[s]) & 0xff) >> 1) : ((ly - ys[s]) & 0xff);
        const tile = ps[s] + ((size === 16 && (row & 8)) ? 1 : 0);
        const b0 = Vdp.pick(v, spt, 0x7ff, tile * 8 + (row & 7));
        const b1 = size === 16 ? Vdp.pick(v, spt, 0x7ff, (tile + 2) * 8 + (row & 7)) : 0;
        const x = xs[s];
        for (let i = 0; i < 8; i++) {
          if (b0 & (0x80 >> i)) this.plotSprite(out, hit, o, x + i * (mag ? 2 : 1), mag, col);
          if (b1 & (0x80 >> i)) this.plotSprite(out, hit, o, x + (i + 8) * (mag ? 2 : 1), mag, col);
        }
      }
    }
  }

  plotSprite(out, hit, lineBase, x, mag, color) {
    if (x < 0 || x >= 256) return;
    const a = lineBase + x;
    if (hit[a]) this.nextStatus |= ST_COL;
    hit[a] = 1;
    out[a] = color;
    if (mag && x + 1 < 256) { hit[a + 1] = 1; out[a + 1] = color; }
  }

  // ---- state ------------------------------------------------------------
  getState() {
    return {
      reg: Array.from(this.reg), vram: Array.from(this.vram), status: this.status,
      addr: this.addr, latch: this.readLatch, wm: this.writeMode,
      fb: this.firstByte, ws: this.waitSecond, cyc: this.lineCycles,
      chip: this.chip, frames: this.frames, ns: this.nextStatus, pal: Array.from(this.pal),
    };
  }

  setState(s) {
    this.reg.set(s.reg);
    this.vram.set(s.vram);
    if (s.pal) this.pal.set(s.pal);
    this.status = s.status; this.addr = s.addr; this.readLatch = s.latch;
    this.writeMode = s.wm; this.firstByte = s.fb; this.waitSecond = s.ws;
    this.lineCycles = s.cyc; this.chip = s.chip; this.frames = s.frames;
    this.nextStatus = s.ns || 0; this.tables = null; this.dirty = true;
  }
}
