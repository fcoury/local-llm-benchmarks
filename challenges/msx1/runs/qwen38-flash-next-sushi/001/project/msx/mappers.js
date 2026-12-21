// Cartridge ROM mappers, following the openMSX implementations for the types
// that appear in an MSX1 software set.
//
// A mapper presents eight 8kB pages ($0000-$FFFF). `pages[p]` holds the 8kB
// block of the image that is visible there, or -1 when the page is unmapped
// (reads then return $FF and writes are ignored).

import { Scc } from './scc.js';

export const PAGE_SHIFT = 13;
export const PAGE_SIZE = 1 << PAGE_SHIFT;

export class Mapper {
  constructor(rom, name = 'mapper') {
    this.name = name;
    let data = rom;
    if (data.length % PAGE_SIZE) {                       // pad like openMSX
      const size = (data.length + PAGE_SIZE - 1) & ~(PAGE_SIZE - 1);
      const p = new Uint8Array(size);
      p.set(data);
      p.fill(0xff, data.length);
      data = p;
    }
    this.rom = data;
    this.nrBlocks = Math.max(1, data.length >> PAGE_SHIFT);
    this.blockMask = this.nrBlocks - 1;
    this.pages = new Int16Array(8).fill(-1);
    this.scc = null;
    this.switchable = false;            // true for mappers with bank registers
  }

  get title() { return this.name; }

  setRom(page, block) {
    if (block >= this.nrBlocks) block &= this.blockMask;
    this.pages[page] = block < this.nrBlocks ? block : -1;
  }

  setUnmapped(page) { this.pages[page] = -1; }

  // 16kB helper: two consecutive 8kB blocks.
  setRom16(region, block16) {
    this.setRom(region * 2, block16 * 2);
    this.setRom(region * 2 + 1, block16 * 2 + 1);
  }

  read(page, off) {
    const b = this.pages[page];
    return b < 0 ? 0xff : this.rom[(b << PAGE_SHIFT) | off];
  }

  write() {}
  reset() {}

  getState() { return { pages: Array.from(this.pages), scc: this.scc ? this.scc.getState() : null }; }
  setState(s) {
    this.pages = Int16Array.from(s.pages);
    if (this.scc && s.scc) this.scc.setState(s.scc);
  }
}

// Mirrored / Normal / PageNN: a fixed slice of the image, no bank switching.
export class Plain extends Mapper {
  constructor(rom, base = 0, mirrored = true, name = 'mirrored') {
    super(rom, name);
    const firstPage = base >> PAGE_SHIFT;
    const numPages = Math.max(1, this.rom.length >> PAGE_SHIFT);
    for (let page = 0; page < 8; page++) {
      let rel = (page - firstPage) & 0xffff;
      if (rel < numPages) this.setRom(page, rel);
      else if (mirrored) this.setRom(page, rel & (numPages - 1));
      else this.setUnmapped(page);
    }
  }
}

// RomPageNN: only the pages whose bit is set in `mask` are present.
export class PageNN extends Mapper {
  constructor(rom, mask, name = 'pageNN') {
    super(rom, name);
    let bank = 0;
    for (let page = 0; page < 4; page++) {
      if (mask & (1 << page)) { this.setRom(page * 2, bank++); this.setRom(page * 2 + 1, bank++); }
      else { this.setUnmapped(page * 2); this.setUnmapped(page * 2 + 1); }
    }
  }
}

// ASCII 8kB: four switchable 8kB banks in $4000-$BFFF.
export class Ascii8 extends Mapper {
  constructor(rom, name = 'ascii8') { super(rom, name); this.switchable = true; this.reset(); }
  reset() {
    this.setUnmapped(0); this.setUnmapped(1);
    for (let i = 2; i < 6; i++) this.setRom(i, 0);
    this.setUnmapped(6); this.setUnmapped(7);
  }
  write(addr, v) {
    if (addr >= 0x6000 && addr < 0x8000) this.setRom(2 + ((addr >> 11) & 3), v);
  }
}

// ASCII 16kB: two switchable 16kB banks, selected in $6000-$67FF / $7000-$77FF.
export class Ascii16 extends Mapper {
  constructor(rom, name = 'ascii16') { super(rom, name); this.switchable = true; this.reset(); }
  reset() {
    this.setUnmapped(0); this.setUnmapped(1);
    this.setRom16(1, 0);
    this.setRom16(2, 0);
    this.setUnmapped(6); this.setUnmapped(7);
  }
  write(addr, v) {
    if (addr >= 0x6000 && addr < 0x7800 && !(addr & 0x0800)) {
      this.setRom16(((addr >> 12) & 1) + 1, v);
    }
  }
}

// Konami 8kB (no SCC): $4000-$5FFF fixed, the rest selected in pairs.
export class Konami extends Mapper {
  constructor(rom, name = 'konami') {
    super(rom, name);
    this.blockMask = 31;                     // the chip only decodes 5 bits
    this.switchable = true;
    this.reset();
  }
  bankSwitch(page, block) {
    this.setRom(page, block);
    if (page === 2 || page === 3) this.setRom(page - 2, block);
    else if (page === 4 || page === 5) this.setRom(page + 2, block);
  }
  reset() { for (let i = 2; i < 6; i++) this.bankSwitch(i, i - 2); }
  write(addr, v) {
    if (addr >= 0x6000 && addr < 0xC000) this.bankSwitch(addr >> PAGE_SHIFT, v);
  }
}

// Konami 8kB with the SCC sound coprocessor in $9800-$9FFF.
export class KonamiSCC extends Mapper {
  constructor(rom, name = 'konamiscc') {
    super(rom, name);
    this.switchable = true;
    this.scc = new Scc('real');
    this.sccEnabled = false;
    this.scc.powerUp();
    this.reset();
  }
  bankSwitch(page, block) {
    this.setRom(page, block);
    if (page === 2 || page === 3) this.setRom(page + 4, block);
    else if (page === 4 || page === 5) this.setRom(page - 4, block);
  }
  reset() {
    for (let i = 2; i < 6; i++) this.bankSwitch(i, i - 2);
    this.sccEnabled = false;
    this.scc.reset();
  }
  write(addr, v) {
    if (addr < 0x5000 || addr >= 0xC000) return;
    if (this.sccEnabled && addr >= 0x9800 && addr < 0xA000) { this.scc.write(addr & 0xff, v); return; }
    if ((addr & 0xf800) === 0x9000) this.sccEnabled = (v & 0x3f) === 0x3f;
    if ((addr & 0x1800) === 0x1000) this.bankSwitch(addr >> PAGE_SHIFT, v);
  }
  // The machine routes $9800-$9FFF here while the SCC is enabled.
  sccRead(addr) { return this.scc.read(addr & 0xff); }
  sccWrite(addr, v) { this.scc.write(addr & 0xff, v); }
  getState() {
    const s = super.getState();
    s.sccEnabled = this.sccEnabled;
    return s;
  }
  setState(s) { super.setState(s); this.sccEnabled = s.sccEnabled; }
}

// Generic 8kB / 16kB (a plain bank any address), used by a few hacks.
export class Generic8 extends Mapper {
  constructor(rom, name = 'generic8') { super(rom, name); this.switchable = true; this.reset(); }
  reset() {
    this.setUnmapped(0); this.setUnmapped(1);
    for (let i = 2; i < 6; i++) this.setRom(i, i - 2);
    this.setUnmapped(6); this.setUnmapped(7);
  }
  write(addr, v) { this.setRom(addr >> PAGE_SHIFT, v); }
}

export class Generic16 extends Mapper {
  constructor(rom, name = 'generic16') { super(rom, name); this.switchable = true; this.reset(); }
  reset() { this.setUnmapped(0); this.setRom16(1, 0); this.setRom16(2, 1); this.setUnmapped(6); this.setUnmapped(7); }
  write(addr, v) { if (addr >= 0x4000 && addr < 0xC000) this.setRom16(addr >> 14, v); }
}

// ---------------------------------------------------------------------------
// Mapper selection
// ---------------------------------------------------------------------------

// openMSX RomPlain::guessLocation: place the image so that its routine
// pointers land where the code expects them.
export function guessBase(rom) {
  const pages = [0, 0, 0];
  const helper = (offset) => {
    if (rom[offset] === 0x41 && rom[offset + 1] === 0x42) {       // 'AB'
      for (let i = 0; i < 4; i++) {
        const addr = rom[offset + 2 + i * 2] | (rom[offset + 3 + i * 2] << 8);
        if (addr) {
          const page = (addr >> 14) - (offset >> 14);
          if (page <= 2) pages[page]++;
        }
      }
    }
  };
  if (rom.length >= 0x10) helper(0x0000);
  if (rom.length >= 0x4010) helper(0x4000);
  if (pages[1] && pages[1] >= pages[0] && pages[1] >= pages[2]) return 0x4000;
  if (pages[0] && pages[0] >= pages[2]) return 0x0000;
  if (pages[2]) return 0x8000;
  return 0x0000;
}

// openMSX RomFactory::guessRomType, trimmed to the MSX1 relevant types.
export function detectType(rom) {
  const size = rom.length;
  if (size === 0) return 'normal';
  if (size < 0x10000) {
    if (size <= 0x4000 && rom[0] === 0x41 && rom[1] === 0x42) {
      const initAddr = rom[2] | (rom[3] << 8);
      const textAddr = rom[8] | (rom[9] << 8);
      if ((textAddr & 0xc000) === 0x8000 &&
          (initAddr === 0 || (((initAddr & 0xc000) === 0x8000) && rom[initAddr & (size - 1)] === 0xc9))) {
        return 'page2';
      }
    }
    return 'mirrored';
  }
  if (size === 0x10000 && !(rom[0] === 0x41 && rom[1] === 0x42)) return 'mirrored';
  const guess = { konamiscc: 0, konami: 0, ascii8: 0, ascii16: 0 };
  for (let i = 0; i + 2 < size; i++) {
    if (rom[i] !== 0x32) continue;                                // ld (nn),a
    const value = rom[i + 1] | (rom[i + 2] << 8);
    switch (value) {
      case 0x5000: case 0x9000: case 0xb000: guess.konamiscc++; break;
      case 0x4000: case 0x8000: case 0xa000: guess.konami++; break;
      case 0x6800: case 0x7800: guess.ascii8++; break;
      case 0x6000: guess.konami++; guess.ascii8++; guess.ascii16++; break;
      case 0x7000: guess.konamiscc++; guess.ascii8++; guess.ascii16++; break;
      case 0x77ff: guess.ascii16++; break;
      default: break;
    }
  }
  if (guess.ascii8) guess.ascii8--;
  let best = 'generic8', bestVal = -1;
  for (const k of Object.keys(guess)) if (guess[k] >= bestVal) { bestVal = guess[k]; best = k; }
  return bestVal > 0 ? best : 'generic8';
}

const PAGE_MASKS = {
  page0: 0b0001, page01: 0b0011, page2: 0b0100, page12: 0b0110, page012: 0b0111,
  page23: 0b1100, page123: 0b1110, page0123: 0b1111,
};

// Names accepted from the UI / softwaredb ("Mirrored", "0x4000", "KonamiSCC", ...).
export function createMapper(typeIn, rom, name = 'cart') {
  const type = String(typeIn || 'auto').toLowerCase().replace(/[^a-z0-9]/g, '');
  let m;
  switch (type) {
    case 'auto': case '': case 'guess':
      return createMapper(detectType(rom), rom, name);
    case 'mirrored': case 'mirroredauto': case 'normalauto':
      m = new Plain(rom, guessBase(rom), true, name); break;
    case 'mirrored0000': m = new Plain(rom, 0x0000, true, name); break;
    case 'mirrored4000': m = new Plain(rom, 0x4000, true, name); break;
    case 'mirrored8000': m = new Plain(rom, 0x8000, true, name); break;
    case 'mirroredc000': m = new Plain(rom, 0xc000, true, name); break;
    case 'normal': case 'plain': m = new Plain(rom, guessBase(rom), false, name); break;
    case '0x4000': case 'normal4000': m = new Plain(rom, 0x4000, false, name); break;
    case '0x0000': case 'normal0000': m = new Plain(rom, 0x0000, false, name); break;
    case '0x8000': case 'normal8000': m = new Plain(rom, 0x8000, false, name); break;
    case '0xc000': case 'normalc000': m = new Plain(rom, 0xc000, false, name); break;
    case 'ascii16': case 'ascii16k': m = new Ascii16(rom, name); break;
    case 'ascii8': case 'ascii8k': m = new Ascii8(rom, name); break;
    case 'konami': m = new Konami(rom, name); break;
    case 'konamiscc': case 'scc': m = new KonamiSCC(rom, name); break;
    case 'generic8': m = new Generic8(rom, name); break;
    case 'generic16': m = new Generic16(rom, name); break;
    default:
      if (PAGE_MASKS[type]) m = new PageNN(rom, PAGE_MASKS[type], name);
      else m = new Plain(rom, guessBase(rom), true, name);
      break;
  }
  return m;
}

export const MAPPER_TYPES = [
  'auto', 'mirrored', 'normal', '0x4000', '0x8000', '0x0000', '0xc000', 'page2', 'page23',
  'page0123', 'ascii8', 'ascii16', 'konami', 'konamiscc', 'generic8', 'generic16',
];
