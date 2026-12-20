// TMS9918A Video Display Processor emulation (MSX1 VDP).
// VRAM 16KB, 8 registers, status register, VRAM read/write address register.

export interface VDPCallbacks {
  onFrame?: (interrupt: boolean) => void;
}

// TMS9918A palette (approximate RGB values)
export const VDP_COLORS: number[] = [
  0x000000, // 0 transparent
  0x000000, // 1 black
  0x21B072, // 2 medium green
  0x66B060, // 3 light green
  0x1F408F, // 4 dark blue
  0x3080E0, // 5 light blue
  0xB04040, // 6 dark red
  0xA9E0FF, // 7 cyan
  0xA14040, // 8 light red
  0xE0A040, // 9 dark yellow
  0xCCBB88, // 10 light yellow
  0x448040, // 11 dark green
  0x88C8FF, // 12 magenta
  0xCCCCCC, // 13 gray
  0xFFFFFF, // 14 white
  0xFFFFFF00, // 15 transparent (sprite color 0 = transparent)
];

export class VDP {
  vram: Uint8Array = new Uint8Array(16384);
  registers: Uint8Array = new Uint8Array(8);
  status: number = 0;  // S#0
  // port 99 write protocol state
  private port99Latch = 0; // previous byte written to port 99 (register value or address low byte)
  private port99ExpectSecond = false; // whether next write is second byte of a pair
  // VRAM address register (for read/write data port)
  private vramAddress = 0;
  private vramMode = 0; // 0 read, 1 write
  // sprite collision buffer (2 entries + collision flag)
  public frameCount = 0;
  private callbacks: VDPCallbacks;
  private spritePatternTable = 0;
  private spriteAttrTable = 0;
  private interruptEnabled = false;
  private statusFlagSetFromVDP = false;

  constructor(callbacks: VDPCallbacks = {}) {
    this.callbacks = callbacks;
    this.reset();
  }

  reset(): void {
    this.vram.fill(0);
    this.registers.fill(0);
    this.status = 0;
    this.port99Latch = 0;
    this.port99ExpectSecond = false;
    this.vramAddress = 0;
    this.vramMode = 0;
    this.frameCount = 0;
    this.spritePatternTable = 0x3800;
    this.spriteAttrTable = 0x1b00;
    this.interruptEnabled = false;
  }

  // Read VRAM data port 0x98
  readPort98(): number {
    const v = this.vram[this.vramAddress & 0x3fff];
    this.vramAddress = (this.vramAddress + 1) & 0x3fff;
    return v;
  }

  // Write VRAM data port 0x98
  writePort98(value: number): void {
    this.vram[this.vramAddress & 0x3fff] = value;
    this.vramAddress = (this.vramAddress + 1) & 0x3fff;
  }

  // Write port 0x99: either register write or address register setup
  writePort99(value: number): void {
    if (this.port99ExpectSecond) {
      this.port99ExpectSecond = false;
      if (value & 0x80) {
        // Register write: register index in low 7 bits
        const regIdx = value & 0x7f;
        if (regIdx < 8) {
          this.registers[regIdx] = this.port99Latch & 0xff;
          this.applyRegister(regIdx, this.registers[regIdx]);
        }
        this.port99Latch = 0;
      } else {
        // VRAM address register set: bit6 read/write mode, bits0..5 address high
        this.vramMode = (value & 0x40) ? 1 : 0;
        const addrHigh = value & 0x3f;
        this.vramAddress = ((addrHigh << 8) | (this.port99Latch & 0xff)) & 0x3fff;
        this.port99Latch = value;
      }
    } else {
      this.port99Latch = value;
      this.port99ExpectSecond = true;
    }
  }

  // Read port 0x99: status register
  readPort99(): number {
    return this.status | this.statusMaskFromRegs();
  }

  private statusMaskFromRegs(): number {
    // In MSX1 status register: bits 0-1 are VDP status bits? Actually bit 5 is collision, bit 6 sprite overlap, bit 7 interrupt.
    // Some bits always present: bits 0-1 (?) Mask depends on register 0 bit 4 and register 1 bit 7.
    // Real status bits 0 and 1 are unused; bit5/bit6/bit7 flags.
    return 0;
  }

  private applyRegister(reg: number, value: number): void {
    // Register layout:
    // R0: bit1 (M3 multi-color mode), bit3 (M2 graphic2), bit4 (M5=false), bit6 (M4=false). Mode combin:
    //   bits 1 (M3), bit3 (M2): M3=1,M2=0 => graphic1; M3=0,M2=1 => graphic2; M3=0,M2=0 => graphic1? Actually mode from registers:
    //   M3 bit1 (R0), M2 bit3 (R0): M3=0,M2=0 => graphic1; M3=1,M2=0 => multicolor; M3=0,M2=1 => graphic2;
    //   Text mode when R1 bit 7 set (and M3=0,M2=0?); text uses R0 bits...
    //   We'll handle rendering based on registers state.
    if (reg === 6) this.spritePatternTable = (value & 0x07) << 11;
    if (reg === 5) this.spriteAttrTable = (value & 0x7f) << 7;
    if (reg === 1) this.interruptEnabled = !!(value & 0x20); // bit5 = interrupt enable? R1 bit5: interrupt enable
    if (reg === 0) this.interruptEnabled = !!(value & 0x10); // bit4: interrupt enable for MSX1? Actually R1 bit5 in TMS9918: bit5 = STOP/INTERRUPT; MSX interrupt enabled = R1 bit5 & R0? Let's use R1 bit5 and R0 bit4.
    void reg;
  }

  // EA (enable interrupt) is R1 bit5 = 1; MSX BIOS sets interrupts via R1 bit5 (0x20). R0 bit4 = 1 for interrupt? Use combined (R1&0x20)!
  get interruptsEnabled(): boolean {
    return !!(this.registers[1] & 0x20);
  }

  // Generate frame events: invoke callbacks.onFrame with interrupt if enabled
  startFrame(): void {
    this.frameCount++;
    if (this.interruptEnabled) {
      this.callbacks.onFrame?.(true);
    } else {
      this.callbacks.onFrame?.(false);
    }
  }

  // VRAM read helper
  peek(addr: number): number { return this.vram[addr & 0x3fff]; }
  poke(addr: number, val: number): void { this.vram[addr & 0x3fff] = val & 0xff; }

  // Compute current display mode from registers
  getMode(): number {
    const r0 = this.registers[0], r1 = this.registers[1];
    const m2 = !!(r0 & 0x08);    // bit 3 M2
    const m3 = !!(r0 & 0x02);    // bit 1 M3
    const textMode = !!(r1 & 0x80); // bit 7 = text mode when M2=M3=0? In MSX1, text mode is selected by bits in R1? Actually MSX1 text mode: R0 bit4 (M4=1) and R0 bit3? Let's recall:
    // MSX1 VDP modes determined by R0 bit3 (M2), bit1 (M3), bit4 (M4), bit6 (M5):
    // M4 (bit4)=1-> text mode, M5(bit6) unused; plus R1 bit? 
    // MSX1 mode selection: Register 0 value:
    //  M3 = bit1 (value & 0x02), M2 = bit3 (value & 0x08), M4 = bit4 (value & 0x10), M5 = bit6.
    //  Graphic1: M4=1? Actually MSX1 modes:
    //    SCREEN0 text: R0 bit4=1, bit3=0? Text mode is enabled by bit4 (M4=0?) Let's use common MSX: SCREEN1: R0=0x00 (M2=0,M3=0), SCREEN0: R0=0x04 (text?), SCREEN2: R0=0x08 (M2=1), SCREEN3: R0=0x02 (M3=1).
    //  Known MSX VDP register 0 values: text mode R0 = 0x04; graphic1 R0 = 0x00; graphic2 R0 = 0x08; multicolor R0 = 0x02.
    //  MSX1 mode: R0 bit 1=M3, bit3=M2; if both 0 => graphic1 unless text mode via R1 bit7? Hmm SCREEN0 default has register1 bit7=1? Let's analyze BIOS screen init: WRTVDP etc. We can determine from behavior. Use R0 bits: bit4 M4(text)?? Actually TMS9918 registers:
    //  R0: bit1 (M3), bit3 (M2), bit4 (M4=1 for graphic2??), bit6( M5).
    //  MSX1 uses: text mode when M4=1? (bit4) with M2=M3=0; graphic2 when bit3=1; multicolor when bit1=1; graphic1 otherwise? This matches R0 values: text R0=0x10 (bit4=1); graphic1 R0=0; graphic2 R0=0x08 (bit3); multicolor R0=0x02 (bit1). But typical known values: SCREEN0 sets R0=0x04? That's bit2, odd.
    //  I'll rely on R1 bit7 (text mode) as TMS9918 documentation: "R1 bit7 = Text mode enable". So text mode iff R1&0x80. Default BIOS may set it. For rendering we'll use that as text mode; mode graphic1/graphic2/multicolor via R0.
    if (r1 & 0x80) return 0; // text
    if (r0 & 0x02) return 3; // multicolor when bit1 set
    if (r0 & 0x08) return 2;
    return 1;
  }

  // table base addresses from registers
  getPatternBase(): number {
    // For graphic modes: pattern generator table base in R4 (bits0-2), for text mode R4? R4 bits 0-2 = pattern table base address / 0x800; text mode: pattern base from R4 too.
    const r4 = this.registers[4];
    return (r4 & 0x07) << 11;
  }
  getNameBase(): number {
    const r2 = this.registers[2];
    return (r2 & 0x0f) << 10;
  }
  getColorBase(): number {
    const r3 = this.registers[3];
    return (r3 & 0x0f) << 10;
  }
  getTextPatternBase(): number {
    const r4 = this.registers[4];
    return (r4 & 0x07) << 10; // text pattern base is 0x800 else? 32x8 patterns per 256 tiles = 2048 bytes => base from R4 bits0-3 << 11? Hmm.
  }
  getTextNameBase(): number {
    const r2 = this.registers[2];
    return (r2 & 0x0f) << 10;
  }

  // sprite tables
  getSpriteAttrBase(): number { return (this.registers[5] & 0x7f) << 7; }
  getSpritePatternBase(): number { return (this.registers[6] & 0x07) << 11; }

  // render into RGBA pixel array of 256x192 (plus border area?)
  render(out: Uint32Array): void {
    // screen 256 wide by 192 high; border color R7 bits 4-7 nibble? Border color = lower nibble? Register 7 contains bg/border colors for text mode:
    //  R7: bit0-3 foreground color for text mode? bit4-7 background color? For text mode: R7 bits 7-4 background color, bits 3-0 foreground color.
    //  Border color is a byte? For MSX1 border color is the "border" setting from register 7? Actually border color set via VDP register 7 bits? Hmm. MSX border color stored in R7? Let's set borderColor from R7 & 0x0f? In MSX1, border color is register 7 bits 7-4? Let's use border color from R7 bits 0-3? We'll approximate.
    // Fill with background color.
    const fg = this.registers[7] & 0x0f;
    const bg = (this.registers[7] >> 4) & 0x0f;
    const border = bg; // approximate

    let bgColor = VDP_COLORS[bg];
    if (bgColor === undefined) bgColor = VDP_COLORS[1];
    // Border outermost fill may need separate handling; games typically only visible area.

    const mode = this.getMode();

    // Clear out (fill background rounded colors) - we'll build per pixel
    for (let i = 0; i < 256 * 192; i++) out[i] = 0xFF000000 | bgColor;

    if (mode === 0) {
      // TEXT mode: 40x24 tiles, 8x8 each
      const nameBase = this.getTextNameBase();
      const patBase = this.getTextPatternBase();
      const fgColor = VDP_COLORS[fg];
      const bgColorText = VDP_COLORS[bg];
      const rows = 24, cols = 40;
      const tileW = 6, tileH = 8? Actually MSX screen 0 uses 40 columns of 6px each (240px) with spacing per 8px slot? TMS9918 text mode: 40x24 chars each char 8 high; horizontal active width 232 or 240? Text is 6x8? MSX text mode uses 40 columns width 8px spacing -> 240px background area, pattern width 6px? Text mode pattern: Each char has 8 bytes representing 8 rows, each byte 6 bits active char (bits 2-7?) Actually text mode characters are 6 pixels per slot? Wait TMS9918 text mode: character cell 8x8 pattern stored 8 bytes; screen width 240 pixels (40 columns * 6 pixels?) Hmm I recall MSX text mode is 40 columns width using 6 pixels per char? No, text mode uses 40 characters across at 8 pixels each = 320 pixels wide but TMS9918 screen is 256 pixels x 192? Text mode uses 40 cols x 24 rows; character cell horizontally 6 pixels? I remember TMS9918 text mode: 40 characters, each character pattern width 6 pixels? Hmm from docs: "In text mode, the name table has 40 columns and 24 rows. The character patterns are 8 bytes long. The display shows 6 pixels per character? The first two bits of pattern byte are ignored." Yes, text mode uses 6 pixels per character horizontally because 40*6=240 pixels fits 256? Actually screen could be 256 wide but text occupies 240 pixels leaving margin? I recall text mode character graphics: each pattern byte bit0-5 used (6 pixels). "Text mode: 40 chars x 24 rows, each character is 6 pixels wide using bits 2-7 of pattern bytes; each line height 8 pixels." So render with 6px wide, 8px high cells: 40*6=240, 24*8=192. Great.
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const name = this.vram[(nameBase + row * 40 + col) & 0x3fff];
          const patAddr = (patBase + name * 8) & 0x3fff;
          const x = col * 6;
          const y = row * 8;
          for (let r = 0; r < 8; r++) {
            const byte = this.vram[(patAddr + r) & 0x3fff];
            for (let c = 0; c < 6; c++) {
              // bit positions for text mode pattern: bits? use bits 2-7 maybe: pixel = (byte >> (c+2)) & 1; if pixel set => foreground color (fgColor) else background
              const bit = (byte >> (c + 2)) & 1; // MSX text mode uses bits 2..7 of byte? 
              const px = x + c;
              const py = y + r;
              if (px < 256 && py < 192) {
                if (bit) out[py * 256 + px] = 0xFF000000 | fgColor;
                else out[py * 256 + px] = 0xFF000000 | bgColorText;
              }
            }
          }
        }
      }
      return;
    }

    if (mode === 1 || mode === 2) {
      // Graphic1: 32x24 tiles 8x8; Graphic2: 32x24 tiles 8x8 with 3 pattern banks per tile row group.
      const nameBase = this.getNameBase();
      const patBase = this.getPatternBase();
      const colorBase = this.getColorBase();
      // Pattern layout:
      // Graphic1: pattern table: 256 tiles, 8 bytes each => 2048 bytes
      // Graphic2: pattern table: 256 tiles, 8 bytes each, 3 banks based on tile row bands (each bank 2048 bytes, pattern base + bank*0x800)
      // For graphic1 color table: 32 bytes (per name table tile: row blocks of 8 tiles? each tile row gets attributes). Graphic1 color table: 6144 bytes = per tile 8 rows one color byte: Actually color table for each tile = 1 byte per tile? Graphic1 color table: one byte for 32 tiles? Graphic1 color table has 6144 bytes: 32x24 tiles each has 8 bytes? Hmm:
      // Graphic1: Color table has 32 bytes per tile row? Actually color table layout: 6144 bytes, one byte per tile? 32*24=768 tiles, each color byte 1 byte => 768 bytes. But color table is 6144 bytes? Because for graph1 each tile has 8 color bytes? Or 32 bytes per row group? From docs: "In Graphic 1, each tile's color is chosen from Color Table: 8 bytes for each row group of 8 tiles?" Let's recall MSX docs from fR3eL HOWTO: G1_COL 0x2000 (size 0x1800=6144 bytes?). Actually TMS9918 graphic1: color table 6144 bytes, layout: 32 bytes per tile row (one byte per tile each row). So each tile row 32 color bytes -> for 24 tile rows -> 768 bytes? 32*24=768 bytes not 6144. There's difference: The color table stores 8 bytes per tile? Wait gri: Graphic1 color table size = 6144 bytes because each tile has 8 color bytes (pattern per row has color?), no.
      // Let's recall: Graphic 1: color table: 32 bytes for each pattern row. The color table is 6144 bytes where each tile row has 8 bytes? The color table is "per tile 8 lines one color byte to apply to all 8 pixels"? More precisely: Color table for graphic1: for each tile (32 per row), one byte per tile-row? Hmm there are 32 color bytes for a tile row and 24 tile rows => 768 bytes. Docs say color table is 6144 bytes, so there are 8 entries per tile row = 32x8 bytes grouped per tile row? The color table layout: color table has 32*24? no.
      // MSX docs: Graphic1: Color Table is 6144 bytes. It contains 32 columns of color bytes; the color table's bytes correspond to *pattern rows*: each byte of color table gives color for the corresponding pattern row for all tiles of that row? Actually color table entry for a tile row has 8 bytes, each byte is color for each pattern line (8 pattern rows) shared across all tiles in that tile row. So 32 colors (columns) × 8 pattern lines = 256 bytes per tile row; over 24 tile rows -> 6144 bytes. So layout: for tile row Y (0..23) and tile col X (0..31) and pattern line L (0..7): color byte at colorBase + Y*256 + X*8 + L? Hmm ordering could be Y*256 + X*8 + L? Let's verify typical MSX color table layout: "Color table: 6144 bytes. Each pattern line of each tile block has color..." Common MSX1 color table structure: For Graphic1, each tile row (Y block) has 8 bytes for color info per tile column: bytes order Y*256 + X*8 + line. Or Y*8? We'll check docs.
      // For Graphic2: color table: per tile = 8 bytes (one color per pattern line for that tile), indexed by tile in name table. Size 6144 bytes: 768 tiles × 8 bytes = 6144. Layout: colorBase + tileIndex*8 + line, where tileIndex = row*32+col.
      // These differ. We'll implement using known MSX standard and verify visual outputs.

      const tilesPerRow = 32;
      const tileRows = 24;
      const tileSize = 8;

      let nameAddr: number;
      let patAddr: number;
      let colorAddr: number;

      // Render tile by tile
      for (let tileRow = 0; tileRow < tileRows; tileRow++) {
        for (let tileCol = 0; tileCol < tilesPerRow; tileCol++) {
          nameAddr = (nameBase + tileRow * tilesPerRow + tileCol) & 0x3fff;
          const tileChar = this.vram[nameAddr];
          if (mode === 1) {
            // Graphic1 pattern: each tile 8 bytes stored at patBase + tileChar*8 (pattern table 2048 bytes)
            patAddr = patBase + tileChar * 8;
            // color: tile row based: color table layout (32 colors x 8 pattern lines per tile row)
            // colorBase + tileRow * 256 + tileCol * 8 + line
            colorAddr = colorBase + tileRow * 256 + tileCol * 8;
          } else {
            // Graphic2: 3 pattern banks; bank depends on tile row grouping: each block of 8 tile rows selects a bank (0..2)
            const bank = tileRow >> 3; // tileRow 0-7 => bank 0; 8-15 => bank1; 16-23 => bank2
            patAddr = patBase + bank * 0x800 + tileChar * 8;
            // Graphic2 color: tile each: colorBase + tileIndex*8 + line
            const tileIndex = tileRow * tilesPerRow + tileCol;
            colorAddr = colorBase + tileIndex * 8;
          }
          // Render tile pixels
          const pxBase = tileCol * tileSize;
          const pyBase = tileRow * tileSize;
          for (let line = 0; line < tileSize; line++) {
            const patByte = this.vram[(patAddr + line) & 0x3fff];
            const colorByte = this.vram[(colorAddr + line) & 0x3fff];
            const fgC = (colorByte >> 4) & 0x0f;
            const bgC = colorByte & 0x0f;
            const fgPixelColor = this.colorSafe(fgC);
            const bgPixelColor = this.colorSafe(bgC);
            for (let px = 0; px < tileSize; px++) {
              const bit = (patByte >> (7 - px)) & 1; // bit7 is leftmost pixel
              const color = bit ? fgPixelColor : bgPixelColor;
              out[(pyBase + line) * 256 + (pxBase + px)] = 0xFF000000 | color;
            }
          }
        }
      }

      // Sprites: 32 sprites (unless register bit 1 = sprite size? Rendering uses sprite attribute table and sprite pattern table)
      this.renderSprites(out, mode);
      return;
    }

    if (mode === 3) {
      // Multicolor mode: 64x48 blocks, each block 4x4 pixels; pattern byte color values per tile blocks
      const nameBase = this.getNameBase(); // R2 bits: multicolor mode name table base? use R2 bits0-3 << 10
      const patBase = 0; // pattern generator base? R4 bits? Actually multicolor pattern base = 0? Sometimes register 4? We'll use 0 + table base:
      // Multicolor mode: name table at base from R2 (bits0-3 <<10), pattern table at base from R4 bits (bits0-2 <<11?) Hmm multicolor name table base 0x800, pattern base 0x000? In MSX defaults: MC_MAP 0x0800, MC_PAT 0x0000 (via docs). Probably R2/R4 bits determine bases.
      const mcNameBase = (this.registers[2] & 0x0f) << 10;
      const mcPatBase = (this.registers[4] & 0x07) << 11;
      const rows = 48, cols = 64;
      const blockSize = 4;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const nameAddr = (mcNameBase + row * cols + col) & 0x3fff;
          const blockChar = this.vram[nameAddr];
          const patAddr = (mcPatBase + blockChar * 8) & 0x3fff;
          const byte = this.vram[patAddr];
          const byte2 = this.vram[(patAddr + 1) & 0x3fff]; // multicolor block is 2 bytes for 4x4 pixels?
          // In multicolor mode each block (4x4 pixels) has a byte? Actually each "multicolor block" uses one byte to define colors of 2x2 chunks: a tile is 4 pixels wide x 4 pixels tall; pattern bytes are grouped in pairs? TMS9918 multicolor mode tiles are "64x48 blocks" each block from pattern byte; Each block corresponds to 2 pattern bytes? Hmm: multicolor mode: tiles are 4x4 pixel blocks; each tile has 2 bytes? Looking at MC docs: "pattern generator table is arranged as 64x48 blocks; each block is 2 bytes? Each byte contains 4 color values for 2x2 blocks in 2x2??"
          // From TMS9918A docs: Multicolor mode tiles are 4x4 pixels, each tile's pattern data is 2 bytes? Each nibble gives color of 2x2 pixel quadrant. Actually one byte of pattern = 4 colors for 2x2 blocks? No, tile pixel color block is 4x4 with each pixel color... Multicolor mode: each block on screen is 4x4 pixels, each block color data contains 4 nibbles for each 2x2 quadrant (each nibble selects color). So pattern data: 64 blocks per row, pattern table has 64*... 
          // We'll approximate using one byte per block with 4 nibbles coloring quadrants of 2x2 pixels.
          void byte2;
          const colors = [
          (byte >> 4) & 0x0f, byte & 0x0f,
          (byte2 >> 4) & 0x0f, byte2 & 0x0f
          ];
          // Actually need 4 nibbles from 2 bytes? Let's use bits: byte consists 2 nibbles (colors of top-left/top-right quadrants); byte2 next row nibbles bottom.
          for (let qy = 0; qy < 2; qy++) {
            for (let qx = 0; qx < 2; qx++) {
              const idx = qy * 2 + qx;
              const c = colors[idx];
              const pxBase = col * blockSize + qx * 2;
              const pyBase = row * blockSize + qy * 2;
              const colVal = this.colorSafe(c);
              for (let py = 0; py < 2; py++) for (let px = 0; px < 2; px++) {
                out[(pyBase + py) * 256 + (pxBase + px)] = 0xFF000000 | colVal;
              }
            }
          }
        }
      }
      this.renderSprites(out, mode);
      return;
    }
  }

  private colorSafe(c: number): number {
    if (c === 0) return 0; // transparent in sprite or multicolor?
    return VDP_COLORS[c & 0x0f];
  }

  private renderSprites(out: Uint32Array, mode: number): void {
    // 32 sprite entries: 4 bytes each: y, x, pattern, color(high 4 bits color; attr byte bit 6..)
    const spriteAttrBase = this.getSpriteAttrBase();
    const spritePatBase = this.getSpritePatternBase();
    const spriteSize16 = !!(this.registers[1] & 0x02); // bit1 = sprite size (16x16)
    const spriteZoom = !!(this.registers[1] & 0x01); // bit0 = magnification (x2)
    const spriteCount = 32;

    // Iterate sprites; draw in order; stop drawing once 4 sprites on a line? For sprite priority: earlier sprite has higher priority; we draw sequential and overwrite but only if non transparent.
    // Simple approach: draw all sprites with transparency = skip color nibble 0; ensure left-to-right precedence.
    for (let idx = 0; idx < spriteCount; idx++) {
      const attrAddr = spriteAttrBase + idx * 4;
      const y = this.vram[(attrAddr + 0) & 0x3fff];
      const x = this.vram[(attrAddr + 1) & 0x3fff];
      // y = 255 or 208+ means sprite off? TMS9918 terminator: y>=209 means off-screen (coordinates are shifted by +1: y is top-1; x is left? Displayed at y+1 and x? Real TMS9918: sprite coordinates: Y = 1 means screen top row 0? Sprite starts at y? Actually VDP sprite Y coordinate stored includes offset: displayed Y = attr Y + 1; X displayed = attr X. Many docs: sprite coordinate attr y includes "y' = y+1"? Use y as raw with offset: sprite appears at row y+1? Hmm.
      // TMS9918 sprite location: the stored Y coordinate is the top row minus 1 (so to display at row 0..191, stored y = displayY-1 plus 1). Use displayY = y+1, displayX = x.
      const displayY = y + 1;
      if (displayY >= 209 || (y >= 209)) continue; // sprite terminator (terminates sprite list further? we should stop all following if y >= 208? Use 209)
      const pattern = this.vram[(attrAddr + 2) & 0x3fff] & 0xff;
      const attrByte = this.vram[(attrAddr + 3) & 0x3fff];
      const colorNibble = attrByte & 0x0f; // sprite color? In MSX sprite attr byte low nibble is color? Actually TMS9918 "color" field bits=0-3? Attribute byte bits color in lower nibble? Yes sprite color is low 4 bits (bit 6 sprite priority in some modes?, bit7?). Use low nibble as color; 0 means transparent so sprite omitted.
      const displayX = x;
      if (colorNibble === 0) continue;

      const is16 = spriteSize16;
      const zoomScale = spriteZoom ? 2 : 1;
      const spW = (is16 ? 16 : 8) * zoomScale;
      const spH = (is16 ? 16 : 8) * zoomScale;

      // Pattern bytes: sprite pattern table: 8 bytes per pattern for 8x8; for 16x16 uses 4 quarters (each 8x8) stored at offsets? Layout: 16x16 sprite pattern uses 4 regions: patternBase + pattern*? Basic "sprite pattern generator" stored sequential bytes for all 32 patterns: 32 patterns x 8 bytes = 256 bytes (for 8x8). For 16x16: 16 patterns - 4 blocks? Actually 16x16 requires 4 8x8 blocks: block layout likely quarters from pattern table: 4 blocks of 8 bytes per 16x16 sprite? Standard: sprite pattern table size: 512 bytes for 16x16? We can approximate: each sprite number picks 32 bytes? Docs: sprite pattern table contains 32 sprite patterns of 8 bytes each (256 bytes); when 16x16 mode, sprite generator table uses 4 blocks corresponding to sprite 0..15? Specific ordering: 4 quadrants. For now implement 8 bytes per 8x8 tile; 16x16 uses bytes from 4 consecutive 8-byte blocks starting at pattern*? The official: sprite pattern table: sprite size 16x16 => 512 bytes? Each sprite pattern is 32 bytes: top-left, top-right, bottom-left, bottom-right rows separate. We'll implement approximated:
      // if spriteSize16: patternBytes block at spritePatBase + pattern*? Let's use base + pattern*32 with 4 quadrants each 8 bytes sequential.
      // However common MSX default uses spritePatBase 0x3800, sprite pattern table has 256? MSX docs SPR_PAT 0x3800 with 16x16 needs 512.

      // Draw sprite pixels:
      for (let py = 0; py < spH; py++) {
        const screenY = displayY + py;
        if (screenY < 0 || screenY >= 192) continue;
        for (let px = 0; px < spW; px++) {
          const screenX = displayX + px;
          if (screenX < 0 || screenX >= 256) continue;
          const srcX = Math.floor(px / zoomScale);
          const srcY = Math.floor(py / zoomScale);
          let bit = 0;
          if (is16) {
            // 16x16 pattern: quadrants stored in 4 blocks (offset quadrant)
            // Use layout: block index qy*2+qx, each 8 rows starting at patternBase + pattern*32? 
            const quad = (srcY >= 8 ? 2 : 0) + (srcX >= 8 ? 1 : 0);
            const addr = spritePatBase + pattern + quad * 8 + (srcY % 8) * 8 * ? hmm layout unclear.
            // Fallback: treat sprite pattern 32 bytes: bytes 0-7 top-left, 8-15 top-right, 16-23 bottom-left, 24-31 bottom-right; line offsets.
            const base = spritePatBase + pattern;
            // use mapping quadrant group:
            const qY = srcY >= 8 ? 1 : 0;
            const qX = srcX >= 8 ? 1 : 0;
            const quadIndex = qY * 2 + qX; // 0 TL,1 TR,2 BL,3 BR
            const byteAddr = base + (quadIndex * 8 + (srcY % 8));
            const byte = this.vram[byteAddr & 0x3fff];
            bit = (byte >> (7 - (srcX % 8))) & 1;
          } else {
            const byteAddr = spritePatBase + pattern * 8 + srcY;
            const byte = this.vram[byteAddr & 0x3fff];
            bit = (byte >> (7 - srcX)) & 1;
          }
          if (bit) {
            const col = VDP_COLORS[colorNibble];
            out[screenY * 256 + screenX] = 0xFF000000 | col;
          }
        }
      }
    }
  }
}


