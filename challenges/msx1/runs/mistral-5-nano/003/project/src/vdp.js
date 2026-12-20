export const SCREEN_WIDTH = 256;
export const SCREEN_HEIGHT = 192;
export const VRAM_SIZE = 16 * 1024;
export const CYCLES_PER_LINE = 228;
export const LINES_PER_FRAME = 262;
export const VBLANK_LINE = 193;

const PALETTE_HEX = [
  0x000000, 0x000000, 0x20c020, 0x60f060,
  0x2020e0, 0x8080ff, 0xe03020, 0x40c0f0,
  0xc040c0, 0xf080f0, 0xc0c020, 0xf0f060,
  0x20a020, 0xf080a0, 0xf07020, 0xc0c0c0,
];

const PALETTE = PALETTE_HEX.map((color) => ({
  r: (color >> 16) & 0xff,
  g: (color >> 8) & 0xff,
  b: color & 0xff,
}));

function setPixel(target, opaque, index, color, isOpaque = true, backdrop = 0) {
  const rawColor = color & 0x0f;
  const palette = PALETTE[rawColor === 0 ? backdrop & 0x0f : rawColor];
  target[index * 4] = palette.r;
  target[index * 4 + 1] = palette.g;
  target[index * 4 + 2] = palette.b;
  target[index * 4 + 3] = 0xff;
  if (isOpaque && rawColor !== 0) opaque[index] = 1;
}

export class VDP {
  constructor() {
    this.vram = new Uint8Array(VRAM_SIZE);
    this.registers = new Uint8Array(8);
    this.rgba = new Uint8ClampedArray(SCREEN_WIDTH * SCREEN_HEIGHT * 4);
    this.opaque = new Uint8Array(SCREEN_WIDTH * SCREEN_HEIGHT);
    this.spriteOpaque = new Uint8Array(SCREEN_WIDTH * SCREEN_HEIGHT);
    this.spritePatternOpaque = new Uint8Array(SCREEN_WIDTH * SCREEN_HEIGHT);
    this.reset();
  }

  reset() {
    this.vram.fill(0);
    this.registers.fill(0);
    this.rgba.fill(0);
    this.opaque.fill(0);
    this.spriteOpaque.fill(0);
    this.spritePatternOpaque.fill(0);
    this.address = 0;
    this.addressLatch = false;
    this.accessMode = 3;
    this.status = 0;
    this.line = 0;
    this.lineCycles = 0;
    this.frameNumber = 0;
    this.frameReady = false;
    this.lastFrame = null;
    this.writeCount = 0;
    this.readCount = 0;
  }

  get modeBits() {
    return ((this.registers[1] & 0x10) ? 1 : 0) |
      ((this.registers[0] & 0x02) ? 2 : 0) |
      ((this.registers[1] & 0x08) ? 4 : 0);
  }

  get mode() {
    if (this.modeBits === 1) return 1;
    if (this.modeBits === 2) return 2;
    if (this.modeBits === 4) return 3;
    return 0;
  }

  get displayEnabled() {
    return (this.registers[1] & 0x40) !== 0;
  }

  get interruptEnabled() {
    return (this.registers[1] & 0x20) !== 0;
  }

  get irq() {
    return this.interruptEnabled && (this.status & 0x80) !== 0;
  }

  get nameTable() {
    return ((this.registers[2] & 0x0f) << 10) & (VRAM_SIZE - 1);
  }

  get colorTable() {
    if (this.mode === 2) return ((this.registers[3] & 0x80) << 8) & (VRAM_SIZE - 1);
    return ((this.registers[3] << 6) & (VRAM_SIZE - 1));
  }

  get patternTable() {
    if (this.mode === 2) return ((this.registers[4] & 0x04) << 10) & (VRAM_SIZE - 1);
    return ((this.registers[4] & 0x07) << 11) & (VRAM_SIZE - 1);
  }

  get spriteAttributeTable() {
    return ((this.registers[5] & 0x7f) << 7) & (VRAM_SIZE - 1);
  }

  get spritePatternTable() {
    return ((this.registers[6] & 0x07) << 11) & (VRAM_SIZE - 1);
  }

  patternAddress(code, line = 0) {
    if (this.mode === 2) {
      const mask = 0xff | ((this.registers[4] & 0x01) << 8) | ((this.registers[4] & 0x02) << 7);
      return (this.patternTable + (code & mask) * 8 + line) & (VRAM_SIZE - 1);
    }
    return (this.patternTable + code * 8 + line) & (VRAM_SIZE - 1);
  }

  colorAddress(code, line = 0) {
    if (this.mode === 2) {
      const index = (code >> 3) & (this.registers[3] & 0x7f);
      return (this.colorTable + index * 8 + line) & (VRAM_SIZE - 1);
    }
    return (this.colorTable + (code >> 3)) & (VRAM_SIZE - 1);
  }

  writeAddress(value) {
    value &= 0xff;
    if (!this.addressLatch) {
      this.address = (this.address & 0x3f00) | value;
      this.addressLatch = true;
    } else {
      const mode = value >> 6;
      if (mode === 2) {
        this.registers[value & 7] = this.address & 0xff;
        this.accessMode = 3;
      } else {
        this.address = ((value & 0x3f) << 8) | (this.address & 0xff);
        this.accessMode = mode;
      }
      this.addressLatch = false;
    }
  }

  writeData(value) {
    value &= 0xff;
    this.writeCount++;
    if (this.accessMode === 2) {
      this.registers[this.address & 7] = value;
      return;
    }
    if (this.accessMode === 1 || this.accessMode === 0) {
      this.vram[this.address & (VRAM_SIZE - 1)] = value;
      this.address = (this.address + 1) & (VRAM_SIZE - 1);
    }
  }

  readData() {
    this.readCount++;
    if (this.accessMode === 3) {
      const value = this.status;
      this.status = 0;
      this.addressLatch = false;
      return value;
    }
    const value = this.vram[this.address & (VRAM_SIZE - 1)];
    this.address = (this.address + 1) & (VRAM_SIZE - 1);
    return value;
  }

  readStatus() {
    const value = this.status;
    this.status = 0;
    this.addressLatch = false;
    this.accessMode = 3;
    return value;
  }

  tick(cycles) {
    this.lineCycles += cycles;
    while (this.lineCycles >= CYCLES_PER_LINE) {
      this.lineCycles -= CYCLES_PER_LINE;
      this.line++;
      if (this.line >= LINES_PER_FRAME) this.line = 0;
      if (this.line === VBLANK_LINE) {
        this.status |= 0x80;
        this.renderFrame();
        this.frameNumber++;
        this.frameReady = true;
      }
    }
  }

  consumeFrame() {
    if (!this.frameReady) return null;
    this.frameReady = false;
    const copy = new Uint8ClampedArray(this.rgba);
    this.lastFrame = copy;
    return copy;
  }

  clearLineSprites(lineSprites) {
    for (let y = 0; y < SCREEN_HEIGHT; y++) lineSprites[y].length = 0;
  }

  renderFrame() {
    this.opaque.fill(0);
    this.spriteOpaque.fill(0);
    this.spritePatternOpaque.fill(0);
    const backdrop = this.registers[7] & 0x0f;
    const backdropColor = PALETTE[backdrop];
    for (let i = 0; i < SCREEN_WIDTH * SCREEN_HEIGHT; i++) {
      this.rgba[i * 4] = backdropColor.r;
      this.rgba[i * 4 + 1] = backdropColor.g;
      this.rgba[i * 4 + 2] = backdropColor.b;
      this.rgba[i * 4 + 3] = 0xff;
    }
    if (!this.displayEnabled) return;

    if (this.modeBits & 1) this.renderText();
    else if (this.modeBits & 4) this.renderMulticolor();
    else this.renderGraphics();
    if (!(this.modeBits & 1)) this.renderSprites();
  }

  renderText() {
    const foreground = (this.registers[7] >> 4) & 0x0f;
    const background = this.registers[7] & 0x0f;
    const backdrop = background;
    for (let row = 0; row < 24; row++) {
      for (let column = 0; column < 40; column++) {
        const code = this.vram[(this.nameTable + row * 40 + column) & (VRAM_SIZE - 1)];
        for (let y = 0; y < 8; y++) {
          const bits = this.vram[this.patternAddress(code, y)];
          for (let x = 0; x < 6; x++) {
            const pixelX = column * 6 + x + 8;
            const pixelY = row * 8 + y;
            const color = (bits & (0x20 >> x)) ? foreground : background;
            setPixel(this.rgba, this.opaque, pixelY * SCREEN_WIDTH + pixelX, color, color !== 0, backdrop);
          }
        }
      }
    }
  }

  renderGraphics() {
    const graphics2 = this.mode === 2;
    const backdrop = this.registers[7] & 0x0f;
    for (let row = 0; row < 24; row++) {
      const group = graphics2 ? Math.floor(row / 8) : 0;
      for (let column = 0; column < 32; column++) {
        const entry = this.vram[(this.nameTable + row * 32 + column) & (VRAM_SIZE - 1)];
        const code = entry | (group << 8);
        for (let y = 0; y < 8; y++) {
          const bits = this.vram[this.patternAddress(code, y)];
          const colors = this.vram[this.colorAddress(code, y)];
          const foreground = (colors >> 4) & 0x0f;
          const background = colors & 0x0f;
          for (let x = 0; x < 8; x++) {
            const color = (bits & (0x80 >> x)) ? foreground : background;
            const pixelX = column * 8 + x;
            const pixelY = row * 8 + y;
            setPixel(this.rgba, this.opaque, pixelY * SCREEN_WIDTH + pixelX, color, color !== 0, backdrop);
          }
        }
      }
    }
  }

  renderMulticolor() {
    const backdrop = this.registers[7] & 0x0f;
    for (let row = 0; row < 24; row++) {
      for (let column = 0; column < 32; column++) {
        const code = this.vram[(this.nameTable + row * 32 + column) & (VRAM_SIZE - 1)];
        const pattern = (this.patternTable + code * 8 + (row & 3) * 2) & (VRAM_SIZE - 1);
        for (let unitY = 0; unitY < 2; unitY++) {
          const colors = this.vram[(pattern + unitY) & (VRAM_SIZE - 1)];
          for (let unitX = 0; unitX < 2; unitX++) {
            const color = (colors >> (unitX === 0 ? 0 : 4)) & 0x0f;
            for (let y = 0; y < 4; y++) {
              for (let x = 0; x < 4; x++) {
                const pixelX = column * 8 + unitX * 4 + x;
                const pixelY = row * 8 + unitY * 4 + y;
                setPixel(this.rgba, this.opaque, pixelY * SCREEN_WIDTH + pixelX, color, color !== 0, backdrop);
              }
            }
          }
        }
      }
    }
  }

  renderSprites() {
    const lineSprites = Array.from({ length: SCREEN_HEIGHT }, () => []);
    const attribute = this.spriteAttributeTable;
    const magnification = (this.registers[1] & 0x01) ? 2 : 1;
    const size = (this.registers[1] & 0x02) ? 16 : 8;
    const dimension = size * magnification;
    const backdrop = this.registers[7] & 0x0f;

    for (let sprite = 0; sprite < 32; sprite++) {
      const offset = (attribute + sprite * 4) & (VRAM_SIZE - 1);
      const rawY = this.vram[offset];
      if (rawY === 208) break;
      let y = (rawY + 1) & 0xff;
      if (y >= 0x80) y -= 0x100;
      y *= magnification;
      const flags = this.vram[(offset + 3) & (VRAM_SIZE - 1)];
      let x = this.vram[(offset + 1) & (VRAM_SIZE - 1)] * magnification;
      if (flags & 0x80) x -= 32;
      if (y >= SCREEN_HEIGHT || y + dimension <= 0 || x >= SCREEN_WIDTH || x + dimension <= 0) continue;
      const color = flags & 0x0f;
      const pattern = this.vram[(offset + 2) & (VRAM_SIZE - 1)];
      for (let line = Math.max(0, y); line < Math.min(SCREEN_HEIGHT, y + dimension); line++) {
        const targets = lineSprites[line];
        if (targets.length >= 4) {
          if (!(this.status & 0x40)) this.status = (this.status & 0xe0) | (sprite & 0x1f);
          this.status |= 0x40;
          continue;
        }
        targets.push({ sprite, x, y, pattern, color, size, magnification });
      }
    }

    for (let line = 0; line < SCREEN_HEIGHT; line++) {
      for (const sprite of lineSprites[line]) {
        const localY = Math.floor((line - sprite.y) / sprite.magnification);
        for (let dx = 0; dx < dimension; dx++) {
          const pixelX = sprite.x + dx;
          if (pixelX < 0 || pixelX >= SCREEN_WIDTH) continue;
          const localX = Math.floor(dx / sprite.magnification);
          let patternNumber = sprite.pattern;
          let patternY = localY;
          let patternX = localX;
          if (sprite.size === 16) {
            patternNumber = (patternNumber & 0xfc) + (localY >= 8 ? 1 : 0) + (localX >= 8 ? 2 : 0);
            patternY = localY & 7;
            patternX = localX & 7;
          }
          const patternAddress = (this.spritePatternTable + patternNumber * 8 + patternY) & (VRAM_SIZE - 1);
          const bits = this.vram[patternAddress];
          if ((bits & (0x80 >> patternX)) === 0) continue;
          const index = line * SCREEN_WIDTH + pixelX;
          if (this.opaque[index] || this.spritePatternOpaque[index]) this.status |= 0x20;
          this.spritePatternOpaque[index] = 1;
          if (sprite.color !== 0 && !this.spriteOpaque[index]) {
            setPixel(this.rgba, this.spriteOpaque, index, sprite.color, true, backdrop);
          }
        }
      }
    }
  }

  getPixel(x, y) {
    const index = (y * SCREEN_WIDTH + x) * 4;
    return (this.rgba[index] << 16) | (this.rgba[index + 1] << 8) | this.rgba[index + 2];
  }

  snapshot() {
    return {
      mode: this.mode,
      displayEnabled: this.displayEnabled,
      interruptEnabled: this.interruptEnabled,
      status: this.status,
      line: this.line,
      frameNumber: this.frameNumber,
      registers: Array.from(this.registers),
      nameTable: this.nameTable,
      colorTable: this.colorTable,
      patternTable: this.patternTable,
      spriteAttributeTable: this.spriteAttributeTable,
      spritePatternTable: this.spritePatternTable,
      nonzeroPixels: this.rgba.reduce((count, value, index) => count + (index % 4 !== 3 && value !== 0 ? 1 : 0), 0),
    };
  }
}
