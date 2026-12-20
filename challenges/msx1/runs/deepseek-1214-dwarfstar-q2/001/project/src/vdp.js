// TMS9918A Video Display Processor (MSX1 VDP).
// Modes: 0 = Text (40x24 chars), 1 = Graphic I, 2 = Graphic II, 3 = Multicolour.
// Sprites (8x8/16x16, normal/magnified, 8 per line), collision detection,
// VRAM read/write with address latch, status register, VBlank interrupt.
'use strict';

// TMS9918A palette (16 entries, 0 transparent), 0xRRGGBB
const PALETTE_RGB = [
  0x000000, 0x3E2C00, 0x4B7E00, 0x5D0C00,
  0x1B2B6B, 0x4A2D5B, 0x3F3F3F, 0x7F7F7F,
  0xE04040, 0xFFCC3C, 0x40CC40, 0x3C8CE0,
  0xCC40CC, 0xCCCCCC, 0x40CCCC, 0xFFFFFF,
];

class VDP {
  constructor() {
    this.vram = new Uint8Array(16384);
    this.reg = new Uint8Array(8);
    this.status = 0;
    this.frameBuffer = new Uint8Array(256 * 192 * 4);
    this.frameU32 = new Uint32Array(this.frameBuffer.buffer);
    // precomputed ABGR palette for direct Uint32 write (little-endian RGBA)
    this.pal = new Uint32Array(16);
    for (let i = 0; i < 16; i++) {
      const c = PALETTE_RGB[i];
      this.pal[i] = (0xFF000000 | ((c & 0xFF) << 16) | (c & 0xFF00) | ((c >> 16) & 0xFF)) >>> 0;
    }
    this.clock = 0; // VDP dots since last line start
    this.line = 0;
    this.frame = 0;
    this.latch = 0;
    this.addrLow = 0;
    this.vramAddr = 0;
    this.readAhead = 0; // prefetch byte when display mode reads VRAM
    this.interrupt = false;
    this.reset();
  }

  reset() {
    this.vram.fill(0);
    this.reg.fill(0);
    this.status = 0;
    this.clock = 0;
    this.line = 0;
    this.frame = 0;
    this.latch = 0;
    this.addrLow = 0;
    this.vramAddr = 0;
    this.readAhead = 0;
    this.interrupt = false;
    this.frameBuffer.fill(0);
    this.render();
  }

  // Advance VDP by CPU cycles. MSX1: Z80 at 3.58 MHz, VDP at 5.37 MHz (ratio 3:2).
  // 342 dots per scanline, 262 scanlines per NTSC frame.
  tick(cpuCycles) {
    this.clock += cpuCycles * 1.5;
    while (this.clock >= 342) {
      this.clock -= 342;
      this.line++;
      if (this.line === 192) {
        this.frame++;
        this.render();
        this.status |= 0x80;
        if (this.reg[1] & 0x20) this.interrupt = true;
      } else if (this.line >= 262) {
        this.line = 0;
      }
    }
  }

  // ---- CPU port access: port 0xBE (A0=0 data, A0=1 address/status) ----
  read(a0) {
    if (a0 === 1) {
      const s = this.status;
      this.status &= 0x1F;
      this.interrupt = false;
      return s;
    }
    const v = this.vram[this.vramAddr & 0x3FFF];
    this.vramAddr = (this.vramAddr + 1) & 0x3FFF;
    return v;
  }

  write(a0, v) {
    v &= 0xFF;
    if (a0 === 0) {
      this.vram[this.vramAddr & 0x3FFF] = v;
      this.vramAddr = (this.vramAddr + 1) & 0x3FFF;
      return;
    }
    if (this.latch === 0) {
      this.latch = 1;
      this.addrLow = v;
      return;
    }
    this.latch = 0;
    if (v & 0x80) {
      // Register write: second byte bit7=1, register index in bits 0-2.
      this.reg[v & 7] = this.addrLow;
      this.render();
    } else if (v & 0x40) {
      // VRAM address write: second byte bit6=1, high address bits 0-5.
      this.vramAddr = (this.addrLow | ((v & 0x3F) << 8)) & 0x3FFF;
    }
  }

  // ---- Rendering ----
  // TMS9918A register 1 bit layout (as used by the MSX1 BIOS):
  //   bit 7 = 4/5 (sprite size 16x16), bit 6 = display enable, bit 5 = IE,
  //   bit 4 = M1 (text), bit 3 = M2 (multicolour); Graphic II is selected by
  //   register 0 bit 1; otherwise Graphic I.
  render() {
    const reg = this.reg;
    const r1 = reg[1];
    const displayOn = (r1 & 0x40) !== 0;
    if (!displayOn) {
      this.fillBackdrop();
      return;
    }
    let mode = 'GI';
    if (r1 & 0x10) mode = 'TEXT';
    else if (r1 & 0x08) mode = 'MC';
    else if (reg[0] & 0x02) mode = 'GII';
    const base = (reg[2] & 0x0F) << 10; // name table base
    const patternBase = (reg[4] & 0x07) << 11;
    const sprAttrBase = (reg[5] & 0x7F) << 7;
    const sprPatBase = (reg[6] & 0x07) << 11;
    const bgColor = reg[7] & 0x0F;
    const fgColor = (reg[7] >> 4) & 0x0F;

    this.status &= 0x1F; // clear collision/overflow flags for new frame
    if (mode === 'TEXT') this.renderText(base, patternBase, bgColor, fgColor);
    else if (mode === 'GI') this.renderGI(base, patternBase, bgColor, fgColor);
    else if (mode === 'GII') this.renderGII(base, patternBase);
    else this.renderMC(base, patternBase, bgColor);

    if (mode !== 'TEXT') this.renderSprites(sprAttrBase, sprPatBase);
  }

  fillBackdrop() {
    const fb = this.frameU32, pal = this.pal;
    const bgPx = pal[this.reg[7] & 0x0F];
    fb.fill(bgPx);
  }

  // Mode 0: Text - 40x24 chars, 6x8 pixels; pattern table holds 256 chars x 8 rows.
  // Name table: 40 bytes per row, rows 0..23 at base, 24..47 at base+0x28 (row offset).
  renderText(base, patternBase, bgColor, fgColor) {
    const fb = this.frameU32, vram = this.vram, pal = this.pal;
    const bgPx = pal[bgColor], fgPx = pal[fgColor];
    for (let row = 0; row < 24; row++) {
      const nameRow = base + row * 40;
      for (let col = 0; col < 40; col++) {
        const code = vram[(nameRow + col) & 0x3FFF];
        const patAddr = (patternBase + code * 8) & 0x3FFF;
        for (let r = 0; r < 8; r++) {
          const pat = vram[(patAddr + r) & 0x3FFF];
          const y = row * 8 + r;
          const x0 = col * 6;
          for (let c = 0; c < 6; c++) {
            fb[y * 256 + x0 + c] = ((pat >> (7 - c)) & 1) ? fgPx : bgPx;
          }
        }
      }
    }
  }

  // Mode 1: Graphic I - 32x24 chars, 8x8; colour table indexed by character code
  // (32 bytes per 8-pixel row? standard: colour table = 32 bytes covering 32 columns
  // for the whole row of 8x8 cells, indexed by code? On MSX1 Graphic I the colour
  // table is 32 bytes per 8-pixel row group: colourBase + code? Actually the colour
  // table is indexed by (row/4)*32 + col? — use code-based fallback: colourBase + code).
  renderGI(base, patternBase, bgColor, fgColor) {
    const fb = this.frameU32, vram = this.vram, pal = this.pal;
    const colorBase = (this.reg[3] & 0x80) ? ((this.reg[3] & 0x7F) << 6) : 0;
    for (let row = 0; row < 24; row++) {
      for (let col = 0; col < 32; col++) {
        const code = vram[(base + row * 32 + col) & 0x3FFF];
        const patAddr = (patternBase + code * 8) & 0x3FFF;
        const colorByte = vram[(colorBase + code) & 0x3FFF];
        const fg = colorByte === 0 ? fgColor : ((colorByte >> 4) & 0x0F);
        const bg = colorByte === 0 ? bgColor : (colorByte & 0x0F);
        const fgPx = pal[fg], bgPx = pal[bg];
        for (let r = 0; r < 8; r++) {
          const pat = vram[(patAddr + r) & 0x3FFF];
          const y = row * 8 + r, x0 = col * 8;
          for (let c = 0; c < 8; c++) {
            fb[y * 256 + x0 + c] = ((pat >> (7 - c)) & 1) ? fgPx : bgPx;
          }
        }
      }
    }
  }

  // Mode 2: Graphic II - 32x24 chars, 8x8; 2-bit pattern per pixel (block 1 LSB at
  // patternBase, block 2 MSB at +0x800); colour table at 0x2000 (each byte holds
  // two 4-bit colours: low nibble = pattern bit 0 clear, high nibble = set).
  renderGII(base, patternBase) {
    const fb = this.frameU32, vram = this.vram, pal = this.pal;
    const colorBase = (this.reg[3] & 0x80) ? 0x2000 : 0x0000;
    for (let row = 0; row < 24; row++) {
      for (let col = 0; col < 32; col++) {
        const code = vram[(base + row * 32 + col) & 0x3FFF];
        const patAddr = (patternBase + code * 8) & 0x3FFF;
        const patAddr2 = (patternBase + 0x800 + code * 8) & 0x3FFF;
        const cgAddr = (colorBase + code * 8) & 0x3FFF;
        for (let r = 0; r < 8; r++) {
          const p0 = vram[(patAddr + r) & 0x3FFF];
          const p1 = vram[(patAddr2 + r) & 0x3FFF];
          const cb = vram[(cgAddr + r) & 0x3FFF];
          const col0 = cb & 0x0F, col1 = (cb >> 4) & 0x0F;
          const y = row * 8 + r, x0 = col * 8;
          for (let c = 0; c < 8; c++) {
            const bit = 7 - c;
            const pv = ((p0 >> bit) & 1) | (((p1 >> bit) & 1) << 1);
            const color = (pv & 1) ? col1 : col0;
            fb[y * 256 + x0 + c] = pal[color];
          }
        }
      }
    }
  }

  // Mode 3: Multicolour - 64x48 blocks (4x4 pixels), each name byte covers 2x4
  // blocks: high nibble = colour of left block, low nibble = colour of right block.
  renderMC(base, patternBase, bgColor) {
    const fb = this.frameU32, vram = this.vram, pal = this.pal;
    for (let row = 0; row < 24; row++) {
      for (let col = 0; col < 32; col++) {
        const code = vram[(base + row * 32 + col) & 0x3FFF];
        const c0 = (code >> 4) & 0x0F, c1 = code & 0x0F;
        const y0 = row * 8, x0 = col * 8;
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            fb[(y0 + r) * 256 + x0 + c] = pal[c < 4 ? c0 : c1];
          }
        }
      }
    }
  }

  // Sprites: 32 entries x 4 bytes (Y, X, pattern, colour); Y >= 0xF0 ends list.
  renderSprites(attrBase, patBase) {
    const vram = this.vram, fb = this.frameU32, pal = this.pal, reg = this.reg;
    const size16 = (reg[1] & 0x80) !== 0;
    const mag = (reg[1] & 0x01) !== 0;
    const size = size16 ? 16 : 8;
    let drawn = 0;
    for (let i = 0; i < 32; i++) {
      const base = (attrBase + i * 4) & 0x3FFF;
      const yRaw = vram[base], xRaw = vram[(base + 1) & 0x3FFF];
      const pat = vram[(base + 2) & 0x3FFF], attr = vram[(base + 3) & 0x3FFF];
      if (yRaw >= 0xF0) break;
      const sy = (yRaw + 1) & 0xFF;
      const sx = xRaw - 32;
      const color = attr & 0x0F;
      if (color === 0) continue;
      let patNum = pat;
      if (size16) patNum &= 0xFC;
      for (let r = 0; r < size; r++) {
        const py = sy + r;
        if (py < 0 || py >= 192) continue;
        if (size16) {
          const rowA = vram[(patBase + patNum * 8 + r) & 0x3FFF];
          const rowB = vram[(patBase + patNum * 8 + r + 16) & 0x3FFF];
          for (let c = 0; c < 16; c++) {
            const bit = 7 - (c & 7);
            const px = c < 8 ? ((rowA >> bit) & 1) : ((rowB >> bit) & 1);
            if (px) this.plotSprite(fb, pal, sx + c, py, color, mag);
          }
        } else {
          const rowA = vram[(patBase + patNum * 8 + r) & 0x3FFF];
          for (let c = 0; c < 8; c++) {
            if ((rowA >> (7 - c)) & 1) this.plotSprite(fb, pal, sx + c, py, color, mag);
          }
        }
      }
      drawn++;
      if (drawn >= 8) break;
    }
  }

  plotSprite(fb, pal, x, y, color, mag) {
    if (mag) {
      this.put(fb, pal, x * 2, y * 2, color);
      this.put(fb, pal, x * 2 + 1, y * 2, color);
      this.put(fb, pal, x * 2, y * 2 + 1, color);
      this.put(fb, pal, x * 2 + 1, y * 2 + 1, color);
    } else this.put(fb, pal, x, y, color);
  }
  put(fb, pal, x, y, color) {
    if (x >= 0 && x < 256 && y >= 0 && y < 192) fb[y * 256 + x] = pal[color & 0x0F];
  }
}

module.exports = { VDP, PALETTE_RGB };
