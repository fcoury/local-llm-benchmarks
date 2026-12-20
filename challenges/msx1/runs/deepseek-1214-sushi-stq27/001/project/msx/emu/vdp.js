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
        if (reg === 1) {
          // line interrupt enable: reload counter when enabled
          if (this.ctrlData & 0x20) this.lineCounter = this.regs[10];
        }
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

  // Called by the machine at the start of each scanline (0..261)
  tickLine(line) {
    const r1 = this.regs[1];
    const ie = (r1 & 0x20) !== 0;
    if (line === 0) {
      this.lineCounter = this.regs[10];
    }
    if (ie) {
      // The line interrupt occurs when the counter reaches 0 during the active lines.
      if (line > 0 && line < 192) {
        this.lineCounter--;
        if (this.lineCounter <= 0) {
          this.lineIrq = 1;
          this.lineCounter = this.regs[10];
        }
      }
    }
    if (line === 192) {
      this.status |= 0x80;
      this.frameIrq = 1;
    } else if (line === 0) {
      // status clears F at line 0 unless already read (TMS9918 clears F at line 0 of next frame? No: F is cleared on status read,
      // but the flag is only set in vblank; we clear the F bit at start of active display if not read yet? TMS: F is set during
      // vblank and cleared when status is read or at line 0? We clear at line 0 to emulate a 1-frame pulse only if never read? Real hardware: F is cleared at the end of vblank (line 0 of next frame) only if no vblank interrupt happened? For MSX games, the INT line drops when F is cleared at... Actually F stays set until status read.
    }
    if (line === 0) {
      // At start of active display the interrupt line is cleared if status read cleared F. If not read, F remains set (status still 0x80).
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
    const M1 = (r[1] & 0x10) !== 0;
    const M2 = (r[1] & 0x08) !== 0;
    const M3 = (r[0] & 0x02) !== 0; // text
    const M4 = (r[0] & 0x04) !== 0; // multicolour
    const nameBase = (r[2] & 0x0f) << 10;
    const colBase = (r[3] & 0x80) ? 0x2000 : ((r[3] & 0x7f) << 6);
    const patBase = (r[4] & 0x07) << 11;
    const satBase = (r[5] & 0x7f) << 7;
    const spritePatBase = (r[6] & 0x07) << 11;
    const pfly = r[3] & 0x07;

    if (M3) {
      // text mode: 40x24 chars, 6x8 at (8,0)? TMS: 40 cols starting x=8, 24 rows
      fb.fill(bg);
      for (let row = 0; row < 24; row++) {
        for (let col = 0; col < 40; col++) {
          const ch = v[(nameBase + row * 40 + col) & 0x3fff];
          for (let y = 0; y < 8; y++) {
            const pd = v[(patBase + ch * 8 + y) & 0x3fff];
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
    if (M4) {
      // multicolour: 32x24 name entries, each char cell = 4 rows x 2 columns of 4-pixel blocks
      fb.fill(bg);
      for (let row = 0; row < 24; row++) {
        for (let col = 0; col < 32; col++) {
          const ch = v[(nameBase + row * 32 + col) & 0x3fff];
          for (let y = 0; y < 8; y += 2) {
            const pd = v[(patBase + ch * 8 + (y >> 1)) & 0x3fff];
            for (let x = 0; x < 8; x += 4) {
              const nib = (pd >> (x === 0 ? 4 : 0)) & 3;
              const c = PAL[(0) + (nib * 4)]; // 4-colour sets
              for (let dx = 0; dx < 4; dx++) {
                fb[(row * 8 + y) * 256 + col * 8 + x + dx] = bg;
                fb[(row * 8 + y + 1) * 256 + col * 8 + x + dx] = bg;
              }
            }
          }
        }
      }
      // simplified multicolour left as background; rarely used on MSX1
      this.collision = 0; this.overflow = 0;
      return;
    }
    const isG2 = M2;
    // Graphics 0, 1, 2
    for (let row = 0; row < 24; row++) {
      for (let col = 0; col < 32; col++) {
        const ch = v[(nameBase + row * 32 + col) & 0x3fff];
        const bank = isG2 ? (row & 0x18) * 0x20 : 0;
        const pat = (patBase + bank + ch * 8) & 0x3fff;
        let cByteIdx;
        if (isG2) cByteIdx = (colBase + bank + ch * 8) & 0x3fff;
        else cByteIdx = (colBase + ((row & 0x07) * 4 + (col >> 3))) & 0x3fff;
        for (let y = 0; y < 8; y++) {
          const py = row * 8 + y;
          const base = py * 256 + col * 8;
          const masked = (pfly & (1 << y)) !== 0;
          const pd = masked ? 0 : v[(pat + y) & 0x3fff];
          let cByte = isG2 ? v[(cByteIdx + y) & 0x3fff] : v[cByteIdx];
          const fc = (cByte >> 4) & 0x0f, bc = cByte & 0x0f;
          let c1, c2;
          if (isG2 || M1) {
            c1 = fc === 0 ? bg : PAL[fc];
            c2 = bc === 0 ? bg : PAL[bc];
          } else {
            c1 = fg; c2 = bg;
          }
          if (masked) { c1 = bg; c2 = bg; }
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
      sprites.push({ sy, sx: v[a + 1], pat: v[a + 2], col: v[a + 3] & 0x0f });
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
            const half = cx >> 3;
            pd = v[(patBase + ((s.pat & 0xfc) + half) * 8 + ly) & 0x3fff];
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
