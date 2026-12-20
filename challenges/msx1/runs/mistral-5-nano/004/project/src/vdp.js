export const VDP_WIDTH = 256;
export const VDP_HEIGHT = 192;
export const VDP_CYCLES_PER_LINE = 228;
export const VDP_LINES = 262;
export const VDP_VBLANK_LINE = 211;

const RGB_COMPONENTS = [
  [0, 0, 0], [0, 0, 0], [1, 6, 1], [3, 7, 3],
  [1, 1, 7], [2, 3, 7], [5, 1, 1], [2, 6, 7],
  [7, 1, 1], [7, 3, 3], [6, 6, 1], [6, 6, 4],
  [1, 4, 1], [6, 2, 5], [5, 5, 5], [7, 7, 7],
];

const component = (value) => Math.round(value * 255 / 7);
export const MSX_PALETTE = RGB_COMPONENTS.map(([r, g, b]) => [
  component(r), component(g), component(b),
]);

export class TMS9918 {
  constructor() {
    this.vram = new Uint8Array(0x4000);
    this.registers = new Uint8Array(32);
    this.palette = MSX_PALETTE.map((color) => color.slice());
    this.frame = new Uint8ClampedArray(VDP_WIDTH * VDP_HEIGHT * 4);
    this.reset();
  }

  reset() {
    this.vram.fill(0);
    this.registers.fill(0);
    this.registers[1] = 0x80;
    this.palette = MSX_PALETTE.map((color) => color.slice());
    this.address = 0;
    this.controlLatch = false;
    this.controlFirst = 0;
    this.readMode = false;
    this.readBuffer = 0;
    this.status = 0;
    this.line = 0;
    this.lineCycles = 0;
    this.frameReady = false;
    this.irq = false;
    this.paletteLatch = false;
    this.paletteFirst = 0;
    this.renderedFrames = 0;
    this.lastMode = 'graphic1';
  }

  getMode() {
    const r0 = this.registers[0];
    const r1 = this.registers[1];
    if ((r1 & 0x10) !== 0 && (r0 & 0x02) === 0 && (r1 & 0x08) === 0) return 'text';
    if ((r0 & 0x02) !== 0) return 'graphic2';
    if ((r1 & 0x08) !== 0) return 'multicolor';
    return 'graphic1';
  }

  isBlanked() { return (this.registers[1] & 0x40) === 0; }

  writePort(port, value) {
    switch (port & 0xff) {
      case 0x98:
        this.vram[this.address] = value & 0xff;
        this.address = (this.address + 1) & 0x3fff;
        break;
      case 0x99:
        this.writeControl(value & 0xff);
        break;
      case 0x9a:
        this.writePalette(value & 0xff);
        break;
      default:
        break;
    }
  }

  readPort(port) {
    switch (port & 0xff) {
      case 0x98: {
        const result = this.readBuffer;
        this.readBuffer = this.vram[this.address];
        this.address = (this.address + 1) & 0x3fff;
        return result;
      }
      case 0x99: {
        const result = this.status;
        this.status = 0;
        this.irq = false;
        this.controlLatch = false;
        return result;
      }
      default:
        return 0xff;
    }
  }

  writeControl(value) {
    if (!this.controlLatch) {
      this.controlFirst = value;
      this.controlLatch = true;
      return;
    }
    this.controlLatch = false;
    if ((value & 0x80) !== 0) {
      const register = value & 0x1f;
      this.registers[register] = this.controlFirst;
      if (register === 1) {
        this.irq = (this.registers[1] & 0x20) !== 0 && (this.status & 0x80) !== 0;
      }
      return;
    }
    this.address = (((value & 0x3f) << 8) | this.controlFirst) & 0x3fff;
    this.readMode = (value & 0x40) === 0;
    if (this.readMode) {
      this.readBuffer = this.vram[this.address];
      this.address = (this.address + 1) & 0x3fff;
    }
  }

  writePalette(value) {
    if (!this.paletteLatch) {
      this.paletteFirst = value;
      this.paletteLatch = true;
      return;
    }
    this.paletteLatch = false;
    const index = this.registers[16] & 15;
    const red = (this.paletteFirst >>> 4) & 7;
    const blue = this.paletteFirst & 7;
    const green = value & 7;
    this.palette[index] = [component(red), component(green), component(blue)];
    this.registers[16] = (index + 1) & 15;
  }

  readStatus() {
    const result = this.status;
    this.status = 0;
    this.irq = false;
    this.controlLatch = false;
    return result;
  }

  tick(cycles) {
    this.lineCycles += cycles;
    while (this.lineCycles >= VDP_CYCLES_PER_LINE) {
      this.lineCycles -= VDP_CYCLES_PER_LINE;
      this.line++;
      if (this.line === VDP_VBLANK_LINE) {
        this.status |= 0x80;
        this.frameReady = true;
        if ((this.registers[1] & 0x20) !== 0) this.irq = true;
      }
      if (this.line >= VDP_LINES) this.line = 0;
    }
  }

  consumeFrame() {
    if (!this.frameReady) return false;
    this.frameReady = false;
    this.render();
    this.renderedFrames++;
    return true;
  }

  tableAddresses(mode = this.getMode()) {
    const r = this.registers;
    return {
      name: (r[2] & 0x0f) << 10,
      color: mode === 'graphic2' ? (r[3] & 0x80) << 6 : (r[3] << 6) & 0x3fff,
      pattern: mode === 'graphic2' ? (r[4] & 0x04) << 11 : (r[4] & 0x07) << 11,
      spriteAttributes: (r[5] & 0x7f) << 7,
      spritePatterns: (r[6] & 0x07) << 11,
    };
  }

  color(index) {
    const c = this.palette[index & 15];
    return c;
  }

  setPixel(x, y, colorIndex, transparentZero = true) {
    if (x < 0 || x >= VDP_WIDTH || y < 0 || y >= VDP_HEIGHT) return;
    const actual = transparentZero && (colorIndex & 15) === 0
      ? this.registers[7] & 15
      : colorIndex & 15;
    const rgb = this.color(actual);
    const offset = (y * VDP_WIDTH + x) * 4;
    this.frame[offset] = rgb[0];
    this.frame[offset + 1] = rgb[1];
    this.frame[offset + 2] = rgb[2];
    this.frame[offset + 3] = 255;
  }

  fill(colorIndex) {
    const rgb = this.color(colorIndex & 15);
    for (let i = 0; i < this.frame.length; i += 4) {
      this.frame[i] = rgb[0];
      this.frame[i + 1] = rgb[1];
      this.frame[i + 2] = rgb[2];
      this.frame[i + 3] = 255;
    }
  }

  renderBackground(mode, tables) {
    const border = this.registers[7] & 15;
    this.fill(border);
    if (this.isBlanked()) return;
    if (mode === 'text') {
      const foreground = (this.registers[7] >>> 4) & 15;
      for (let row = 0; row < 24; row++) {
        for (let column = 0; column < 40; column++) {
          const nameIndex = row * 40 + column;
          const character = this.vram[(tables.name + nameIndex) & 0x3fff];
          const pattern = tables.pattern + character * 8;
          for (let py = 0; py < 8; py++) {
            const bits = this.vram[(pattern + py) & 0x3fff];
            for (let px = 0; px < 6; px++) {
              const enabled = (bits & (0x80 >>> px)) !== 0;
              this.setPixel(column * 6 + px, row * 8 + py, enabled ? foreground : border, false);
            }
          }
        }
      }
      return;
    }
    if (mode === 'multicolor') {
      for (let nameRow = 0; nameRow < 24; nameRow++) {
        const byteRow = (nameRow & 3) * 2;
        for (let column = 0; column < 32; column++) {
          const name = this.vram[(tables.name + nameRow * 32 + column) & 0x3fff];
          const first = tables.pattern + name * 8 + byteRow;
          const upper = this.vram[first & 0x3fff];
          const lower = this.vram[(first + 1) & 0x3fff];
          const colors = [(upper >>> 4) & 15, upper & 15, (lower >>> 4) & 15, lower & 15];
          for (let quadrantY = 0; quadrantY < 2; quadrantY++) {
            for (let quadrantX = 0; quadrantX < 2; quadrantX++) {
              const colorIndex = colors[quadrantY * 2 + quadrantX];
              for (let py = 0; py < 4; py++) {
                for (let px = 0; px < 4; px++) {
                  this.setPixel(column * 8 + quadrantX * 4 + px, nameRow * 8 + quadrantY * 4 + py, colorIndex);
                }
              }
            }
          }
        }
      }
      return;
    }
    for (let row = 0; row < 24; row++) {
      for (let column = 0; column < 32; column++) {
        const nameIndex = row * 32 + column;
        const character = this.vram[(tables.name + nameIndex) & 0x3fff];
        const pattern = mode === 'graphic2'
          ? tables.pattern + (((row >> 3) & (this.registers[4] & 3)) << 11) + character * 8
          : tables.pattern + character * 8;
        const colorBase = mode === 'graphic2'
          ? tables.color + (((row >> 3) & ((this.registers[3] >>> 5) & 3)) << 11) + character * 8
          : tables.color + (character >> 3);
        let color = mode === 'graphic1' ? this.vram[colorBase & 0x3fff] : 0;
        for (let py = 0; py < 8; py++) {
          if (mode === 'graphic2') color = this.vram[(colorBase + py) & 0x3fff];
          const bits = this.vram[(pattern + py) & 0x3fff];
          const foreground = (color >>> 4) & 15;
          const background = color & 15;
          for (let px = 0; px < 8; px++) {
            const enabled = (bits & (0x80 >>> px)) !== 0;
            this.setPixel(column * 8 + px, row * 8 + py, enabled ? foreground : background);
          }
        }
      }
    }
  }

  renderSprites() {
    if (this.isBlanked()) return;
    const tables = this.tableAddresses();
    const mode = this.getMode();
    const large = (this.registers[1] & 0x02) !== 0;
    const magnified = (this.registers[1] & 0x01) !== 0;
    const scale = magnified ? 2 : 1;
    const height = (large ? 16 : 8) * scale;
    const width = 8 * scale;
    const masks = new Uint8Array(VDP_WIDTH);
    for (let y = 0; y < VDP_HEIGHT; y++) {
      masks.fill(0);
      const active = [];
      for (let sprite = 0; sprite < 32; sprite++) {
        const entry = tables.spriteAttributes + sprite * 4;
        const rawY = this.vram[entry & 0x3fff];
        if (rawY >= 208) continue;
        const top = rawY + 1;
        if (y >= top && y < top + height) active.push(sprite);
      }
      if (active.length > 4) {
        this.status |= 0x40 | (active[4] & 0x1f);
      }
      const count = Math.min(active.length, 4);
      for (let n = 0; n < count; n++) {
        const sprite = active[n];
        const entry = tables.spriteAttributes + sprite * 4;
        const rawY = this.vram[entry & 0x3fff];
        const rawX = this.vram[(entry + 1) & 0x3fff];
        const pattern = this.vram[(entry + 2) & 0x3fff];
        const colorIndex = this.vram[(entry + 3) & 0x3fff] & 15;
        if (colorIndex === 0) continue;
        const left = rawX - 32;
        const top = rawY + 1;
        for (let sy = top; sy < top + height; sy++) {
          if (sy !== y) continue;
          const patternY = Math.floor((sy - top) / scale);
          const actualPattern = large ? (pattern & 0xfe) + (patternY >= 8 ? 1 : 0) : pattern;
          const bitsAddress = (tables.spritePatterns + actualPattern * 8 + (patternY & 7)) & 0x3fff;
          const bits = this.vram[bitsAddress];
          for (let sx = left; sx < left + width; sx++) {
            if (sx < 0 || sx >= VDP_WIDTH) continue;
            const patternX = Math.floor((sx - left) / scale);
            if ((bits & (0x80 >>> patternX)) === 0) continue;
            const offset = (y * VDP_WIDTH + sx) * 4;
            if (masks[sx] !== 0) this.status |= 0x20;
            masks[sx] = 1;
            const rgb = this.color(colorIndex);
            this.frame[offset] = rgb[0];
            this.frame[offset + 1] = rgb[1];
            this.frame[offset + 2] = rgb[2];
            this.frame[offset + 3] = 255;
          }
        }
      }
    }
    if (mode === 'text') {
      // Text mode has no hardware sprites.
      this.status &= ~0x60;
    }
  }

  render() {
    const mode = this.getMode();
    this.lastMode = mode;
    const tables = this.tableAddresses(mode);
    this.renderBackground(mode, tables);
    if (mode !== 'text') this.renderSprites();
  }

  getImageData() {
    return this.frame;
  }
}
