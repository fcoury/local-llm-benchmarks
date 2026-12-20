// TMS9918A Video Display Processor
// Ports: 0x98 data, 0x99 control/status. 16KB VRAM, 8 registers.
// Rendering produces a 256x192 RGBA framebuffer (Uint32, RGBA in memory => 0xAABBGGRR).

export const COLORS = [
  [0, 0, 0],        // 0 transparent
  [0, 0, 0],        // 1 black
  [33, 200, 66],    // 2 medium green
  [94, 220, 120],   // 3 light green
  [84, 85, 237],    // 4 dark blue
  [125, 118, 252],  // 5 light blue
  [212, 82, 77],    // 6 dark red
  [66, 235, 245],   // 7 cyan
  [252, 85, 84],    // 8 medium red
  [255, 121, 120],  // 9 light red
  [212, 193, 84],   // 10 dark yellow
  [230, 206, 128],  // 11 light yellow
  [33, 176, 59],    // 12 dark green
  [201, 91, 186],   // 13 magenta
  [204, 204, 204],  // 14 grey
  [255, 255, 255],  // 15 white
];
export const PAL = new Uint32Array(16);
for (let i = 0; i < 16; i++) {
  const c = COLORS[i];
  PAL[i] = ((0xff << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;
}

export class VDP {
  constructor() {
    this.vram = new Uint8Array(0x4000);
    this.regs = new Uint8Array(8);
    this.status = 0;
    // port 0x99 control write state
    this.ctrlData = 0;   // first byte written
    this.ctrlPending = false;
    // port 0x99 read / 0x98 read latch: reading 0x99 resets the write sequence
    this.ptr = 0;        // VRAM address for access
    this.writeReady = 0; // 0 = address just set (need to know direction)
    this.waddr = 0;
    this.raddr = 0;
    this.rbuf = 0;
    this.readFirst = 1;  // first read after address setup goes through buffer
    this.frameIrq = 0;   // F flag (vblank)
    this.lineIrq = 0;    // line interrupt pending
    this.collision = 0;  // status bit 5
    this.overflow = 0;   // status bit 6
    this.lineCounter = 0;
    this.line = 0;
    this.frame = 0;
    this.fb = new Uint32Array(256 * 192);
    this.vblankPending = 0;
    this.spriteLineList = [];
  }

  reset() {
    this.vram.fill(0);
    this.regs.fill(0);
    this.status = 0;
    this.ctrlData = 0; this.ctrlPending = false;
    this.waddr = 0; this.raddr = 0; this.rbuf = 0;
    this.frameIrq = 0; this.lineIrq = 0;
    this.collision = 0; this.overflow = 0;
    this.lineCounter = 0; this.line = 0; this.frame = 0;
    this.vblankPending = 0;
    this.fb.fill(0);
  }

  // ---- CPU data port 0x98 ----
  readData() {
    const v = this.rbuf;
    this.rbuf = this.vram[this.raddr & 0x3fff];
    this.raddr = (this.raddr + 1) & 0x3fff;
    return v;
  }
  writeData(v) {
    v &= 0xff;
    this.vram[this.waddr & 0x3fff] = v;
    this.waddr = (this.waddr + 1) & 0x3fff;
  }

  // ---- CPU control/status port 0x99 ----
  readControl() {
    // reading the status register clears F, line-int flag (bit 7), collision, overflow
    let s = this.status & 0xe0;
    if (this.lineIrq) s |= 0x80;
    if (this.collision) s |= 0x20;
    if (this.overflow) s |= 0x40;
    this.status = 0;
    this.frameIrq = 0;
    this.lineIrq = 0;
    this.collision = 0;
    this.overflow = 0;
    this.ctrlPending = false;
    return s;
  }
  writeControl(v) {
    v &= 0xff;
    if (!this.ctrlPending) {
      this.ctrlData = v;
      this.ctrlPending = true;
    } else {
      this.ctrlPending = false;
      if (v & 0x80) {
        // register write: low 3 bits = register, data = ctrlData
        const reg = v & 7;
        this.regs[reg] = this.ctrlData;
      } else {
        // VRAM address: (v & 0x3f) << 8 | ctrlData
        this.ptr = ((v & 0x3f) << 8) | this.ctrlData;
        this.waddr = this.ptr;
        this.raddr = this.ptr;
        this.rbuf = this.vram[this.ptr & 0x3fff];
        this.raddr = (this.ptr + 1) & 0x3fff;
      }
    }
  }

  // Effective interrupt request: vblank F flag when IE=1, or line interrupt when IE=1.
  get irq() {
    if (!(this.regs[1] & 0x20)) return 0;
    return (this.frameIrq || this.lineIrq) ? 1 : 0;
  }

  // Called by the machine at the start of each scanline (0..261).
  // The TMS9918A (MSX1 VDP) has only a vblank interrupt: status bit 7 (F).
  // There is no line-interrupt counter on MSX1 hardware, so none is emulated here.
  tickLine(line) {
    if (line === 192) {
      this.status |= 0x80;
      this.frameIrq = 1;
    }
  }

  // Interrupt line to CPU at vblank or line. We also clear the pending flags when status is read
  // (readControl). When IE is turned off, interrupts don't assert.

  // ---- Rendering ----
  render() {
    const r = this.regs, v = this.vram, fb = this.fb;
    const bg = PAL[r[7] & 0x0f];
    const fg = PAL[(r[7] >> 4) & 0x0f];
    const disp = (r[1] & 0x40) !== 0;
    if (!disp) {
      fb.fill(bg);
      this.collision = 0; this.overflow = 0;
      return;
    }
    // Mode bits (TMS9918A / MSX VDP register layout, per msx.org wiki):
    //   R1 bit4 = M1 -> TEXT (40 columns);  R1 bit3 = M2 -> MULTICOLOR;  R0 bit1 = M3 -> GRAPHICS II
    //   all mode bits reset (R0 bit1 = 0, R1 bits 4,3 = 0) -> GRAPHICS I
    const TEXT = (r[1] & 0x10) !== 0;
    const MULTI = (r[1] & 0x08) !== 0;
    const G2 = (r[0] & 0x02) !== 0;
    const nameBase = (r[2] & 0x0f) << 10;
    // Register 3: bit7 = C13 (0x2000); bits 6..0 = C12..C6. MSX software sets the
    // low bits to all 1s (0xFF/0x9F) -> colour table at 0x2000.
    const colBase = (r[3] & 0x80) ? 0x2000 : 0;
    // Register 4: F11..F13. In G1/text base = F11..F13 * 0x800 (datasheet).
    // In G2 on MSX1 only F13 (bit2) selects the half (0x0000 or 0x2000) and
    // F11/F12 (bits 0/1) gate the 2nd/3rd pattern blocks.
    const patBase = (r[4] & 0x07) << 11;
    const g2PatBase = (r[4] & 0x04) ? 0x2000 : 0x0000;
    const satBase = (r[5] & 0x7f) << 7;
    const spritePatBase = (r[6] & 0x07) << 11;

    if (TEXT) {
      // TEXT mode: 40x24 chars of 6x8 pixels (8-pixel glyphs, leftmost 6 used),
      // displayed 8 pixels in from both edges (byte x offset 8), no sprites.
      fb.fill(bg);
      const textPatBase = (r[4] & 0x07) << 11;
      for (let row = 0; row < 24; row++) {
        for (let col = 0; col < 40; col++) {
          const ch = v[(nameBase + row * 40 + col) & 0x3fff];
          const pat = textPatBase + ch * 8;
          for (let y = 0; y < 8; y++) {
            const pd = v[(pat + y) & 0x3fff];
            const py = row * 8 + y;
            for (let x = 0; x < 6; x++) {
              const px = col * 6 + x + 8;
              if (px < 256) fb[py * 256 + px] = ((pd >> (7 - x)) & 1) ? fg : bg;
            }
          }
        }
      }
      this.collision = 0; this.overflow = 0;
      return;
    }
    if (MULTI) {
      // MULTICOLOR: 32x24 name entries; each name cell is 8x8 px = four 4x4 colour blocks.
      // The 8-byte pattern block pointed to by the name holds 4 pairs of bytes; the pair
      // used depends on the name row modulo 4 (datasheet 2.x).
      fb.fill(bg);
      for (let row = 0; row < 24; row++) {
        for (let col = 0; col < 32; col++) {
          const ch = v[(nameBase + row * 32 + col) & 0x3fff];
          const off = (patBase + ch * 8 + ((row & 3) * 2)) & 0x3fff;
          const b0 = v[off], b1 = v[(off + 1) & 0x3fff];
          // first byte: upper half (high nibble = upper-left quarter, low = upper-right)
          // second byte: lower half
          const cTL = b0 >> 4, cTR = b0 & 0x0f, cBL = b1 >> 4, cBR = b1 & 0x0f;
          const palc = (c) => (c === 0 ? bg : PAL[c]);
          const cols = [palc(cTL), palc(cTR), palc(cBL), palc(cBR)];
          const x0 = col * 8, y0 = row * 8;
          for (let q = 0; q < 4; q++) {
            const ox = (q & 1) * 4, oy = (q >> 1) * 4;
            for (let y = 0; y < 4; y++) {
              const rowOff = (y0 + oy + y) * 256 + x0 + ox;
              fb[rowOff] = cols[q]; fb[rowOff + 1] = cols[q];
              fb[rowOff + 2] = cols[q]; fb[rowOff + 3] = cols[q];
            }
          }
        }
      }
      this.collision = 0; this.overflow = 0;
      return;
    }
    // GRAPHICS I / GRAPHICS II
    for (let row = 0; row < 24; row++) {
      const third = (row >> 3) & 3; // 0,1,2 (rows 0-7, 8-15, 16-23)
      let bank = 0;
      if (G2) {
        // block gating by F12 (R4 bit1) for 2nd third and F11 (R4 bit0) for 3rd third
        if (third === 1 && !(r[4] & 0x02)) bank = 0;
        else if (third === 2 && !(r[4] & 0x01)) bank = 0;
        else bank = third * 0x800;
      }
      const pBase = G2 ? g2PatBase + bank : patBase;
      const cBase = G2 ? (colBase + third * 0x800) & 0x3fff : colBase;
      for (let col = 0; col < 32; col++) {
        const ch = v[(nameBase + row * 32 + col) & 0x3fff];
        const pat = (pBase + ch * 8) & 0x3fff;
        // G1 colour table: 32 entries selected by the upper 5 bits of the name (name>>3)
        const g1Col = v[(cBase + (ch >> 3)) & 0x3fff];
        for (let y = 0; y < 8; y++) {
          const py = row * 8 + y;
          const base = py * 256 + col * 8;
          const pd = v[(pat + y) & 0x3fff];
          let fc, bc;
          if (G2) {
            const cByte = v[(cBase + ch * 8 + y) & 0x3fff];
            fc = cByte >> 4; bc = cByte & 0x0f;
          } else {
            fc = g1Col >> 4; bc = g1Col & 0x0f;
          }
          const c1 = fc === 0 ? bg : PAL[fc];
          const c2 = bc === 0 ? bg : PAL[bc];
          for (let x = 0; x < 8; x++) {
            fb[base + x] = ((pd >> (7 - x)) & 1) ? c1 : c2;
          }
        }
      }
    }
    this.renderSprites(satBase, spritePatBase);
  }

  renderSprites(satBase, patBase) {
    const v = this.vram, fb = this.fb, r = this.regs;
    const size16 = (r[1] & 0x02) !== 0;
    const mag = (r[1] & 0x01) ? 2 : 1;
    const spHeight = (size16 ? 16 : 8) * mag;
    const sprites = [];
    for (let i = 0; i < 32; i++) {
      const a = (satBase + i * 4) & 0x3fff;
      const sy = v[a];
      if (sy === 0xd0) break;
      const attr = v[a + 3];
      // bit7 of the colour byte = early clock: shift the sprite 32 pixels to the left
      sprites.push({ sy, sx: v[a + 1] - ((attr & 0x80) ? 32 : 0), pat: v[a + 2], col: attr & 0x0f });
    }
    const overflow = new Uint8Array(192);
    const cnt = new Uint8Array(192);
    // First determine sprites per line and the 5th-plane flag
    for (const s of sprites) {
      const top = s.sy + 1;
      for (let py = Math.max(0, top); py < Math.min(192, top + spHeight); py++) {
        cnt[py]++;
        if (cnt[py] > 4) overflow[py] = 1;
      }
    }
    let anyOver = 0;
    for (let i = 0; i < 192; i++) if (overflow[i]) anyOver = 1;
    // Draw each line; track collision per pixel via mask
    const mask = new Uint8Array(256);
    let collision = 0;
    for (let py = 0; py < 192; py++) {
      mask.fill(0);
      // find up to 5 sprites covering this line (in order)
      const list = [];
      for (let i = 0; i < sprites.length; i++) {
        const s = sprites[i];
        const top = s.sy + 1;
        if (py >= top && py < top + spHeight) {
          list.push(s);
          if (list.length === 5) break;
        }
      }
      if (!list.length) continue;
      // draw in reverse order so earlier sprites win
      for (let k = list.length - 1; k >= 0; k--) {
        const s = list[k];
        if (s.col === 0) continue;
        const top = s.sy + 1;
        const ly = Math.floor((py - top) / mag);
        const w = (size16 ? 16 : 8) * mag;
        const color = PAL[s.col];
        for (let dx = 0; dx < w; dx++) {
          const px = s.sx + dx;
          if (px < 0 || px >= 256) continue;
          const cx = Math.floor(dx / mag);
          let pd;
          if (size16) {
            // 16x16 sprite = four 8x8 patterns at (name & 0xFC) + quad:
            // quad 0 = top-left, 1 = top-right, 2 = bottom-left, 3 = bottom-right
            const half = cx >> 3;             // 0 left, 1 right
            const quad = half + ((ly >= 8) ? 2 : 0);
            pd = v[(patBase + ((s.pat & 0xfc) + quad) * 8 + (ly & 7)) & 0x3fff];
            var bit = (pd >> (7 - (cx & 7))) & 1;
          } else {
            pd = v[(patBase + s.pat * 8 + ly) & 0x3fff];
            var bit = (pd >> (7 - cx)) & 1;
          }
          if (bit) {
            if (mask[px]) collision = 1;
            else { mask[px] = 1; fb[py * 256 + px] = color; }
            // note: even if mask already set (higher-priority sprite drawn), collision should register:
            // handled by setting collision before skip: we set collision when mask set regardless.
          }
        }
      }
    }
    this.collision = collision;
    this.overflow = anyOver;
  }
}
