const PAGE_SIZE = 0x4000;
const BANK_SIZE = 0x2000;

function asBytes(input) {
  if (input instanceof Uint8Array) return new Uint8Array(input);
  return new Uint8Array(input);
}

function read16(data, offset) {
  return data[offset] | (data[offset + 1] << 8);
}

export class Cartridge {
  constructor(input, name = 'cartridge.rom') {
    this.data = asBytes(input);
    this.name = name;
    this.headerOffset = this.findHeader();
    this.entry = this.headerOffset >= 0 ? read16(this.data, this.headerOffset + 2) : 0x4000;
    this.fullAddressImage = this.headerOffset > 0;
    this.base = this.fullAddressImage ? 0 : 0x4000;
    this.mapper = this.detectMapper();
    this.banks = new Uint16Array([0, 1, 2, 3]);
    this.bank16 = new Uint16Array([0, Math.max(0, Math.floor(this.data.length / PAGE_SIZE) - 1)]);
    this.ram = new Uint8Array(BANK_SIZE * 2);
    this.writeLog = [];
    this.resetBanks();
  }

  findHeader() {
    const candidates = [0, 0x4000, 0x8000, 0xc000];
    for (const offset of candidates) {
      if (offset + 4 > this.data.length) continue;
      if (this.data[offset] !== 0x41 || this.data[offset + 1] !== 0x42) continue;
      const entry = read16(this.data, offset + 2);
      const address = offset === 0 ? 0x4000 + offset : offset;
      if (entry >= address && entry < address + Math.max(this.data.length, PAGE_SIZE)) return offset;
    }
    return this.data[0] === 0x41 && this.data[1] === 0x42 ? 0 : -1;
  }

  detectMapper() {
    if (this.fullAddressImage && this.data.length <= 0x10000) return 'flat';
    if (!this.fullAddressImage && this.data.length <= 0xc000) return 'flat';
    if (this.data.length >= 0x20000 && /kings.valley/i.test(this.name)) return 'konami';
    if (this.data.length >= 0x20000 && /football|soccer/i.test(this.name)) return 'ascii8';
    if (this.data.length >= 0x20000 && /castle| adventure|solo|pac|raven/i.test(this.name)) return 'ascii16';
    return 'generic';
  }

  resetBanks() {
    const bankCount = Math.max(1, Math.ceil(this.data.length / BANK_SIZE));
    if (this.mapper === 'ascii16' || this.mapper === 'konami16') {
      this.bank16[0] = 0;
      this.bank16[1] = Math.max(0, Math.floor(bankCount / 2) - 1);
    } else {
      for (let i = 0; i < 4; i++) this.banks[i] = i % bankCount;
    }
  }

  read8(address) {
    address &= 0xffff;
    if (this.mapper === 'flat') {
      const offset = address - this.base;
      if (offset >= 0 && offset < this.data.length) return this.data[offset];
      return 0xff;
    }
    if (address >= 0xc000 && (this.mapper === 'ascii16' || this.mapper === 'konami16')) {
      return this.ram[address - 0xc000] ?? 0xff;
    }
    if (address < 0x4000 || address >= 0xc000) return 0xff;
    const slot = (address - 0x4000) >> 13;
    let bank;
    if (this.mapper === 'ascii16' || this.mapper === 'konami16') {
      bank = this.bank16[slot >> 1];
      const offset = bank * PAGE_SIZE + (address & (PAGE_SIZE - 1));
      return offset < this.data.length ? this.data[offset] : 0xff;
    }
    bank = this.banks[slot];
    const offset = bank * BANK_SIZE + (address & (BANK_SIZE - 1));
    return offset < this.data.length ? this.data[offset] : 0xff;
  }

  write8(address, value) {
    address &= 0xffff;
    value &= 0xff;
    if (this.mapper === 'flat') return;
    this.writeLog.push({ address, value });
    if (this.writeLog.length > 256) this.writeLog.shift();

    if (address >= 0xc000 && (this.mapper === 'ascii16' || this.mapper === 'konami16')) {
      this.ram[address - 0xc000] = value;
      return;
    }

    if (this.mapper === 'ascii8' || this.mapper === 'generic') {
      if (address >= 0x6000 && address < 0x6800) this.banks[0] = value;
      else if (address >= 0x6800 && address < 0x7000) this.banks[1] = value;
      else if (address >= 0x7000 && address < 0x7800) this.banks[2] = value;
      else if (address >= 0x7800 && address < 0x8000) this.banks[3] = value;
      else if (address >= 0x5000 && address < 0x5800) this.banks[0] = value;
      else if (address >= 0x7000 && address < 0x7800) this.banks[1] = value;
      else if (address >= 0x9000 && address < 0x9800) this.banks[2] = value;
      else if (address >= 0xb000 && address < 0xb800) this.banks[3] = value;
    } else if (this.mapper === 'ascii16' || this.mapper === 'konami16') {
      if (address >= 0x6000 && address < 0x7000) this.bank16[0] = value;
      else if (address >= 0x7000 && address < 0x8000) this.bank16[1] = value;
      else if (address >= 0x5000 && address < 0x6000) this.bank16[0] = value;
    } else if (this.mapper === 'konami') {
      if (address >= 0x5000 && address < 0x5800) this.banks[0] = value;
      else if (address >= 0x7000 && address < 0x7800) this.banks[1] = value;
      else if (address >= 0x9000 && address < 0x9800) this.banks[2] = value;
      else if (address >= 0xb000 && address < 0xb800) this.banks[3] = value;
      else if (address >= 0x6000 && address < 0x6800) this.banks[0] = value;
      else if (address >= 0x8000 && address < 0x8800) this.banks[1] = value;
      else if (address >= 0xa000 && address < 0xa800) this.banks[2] = value;
      else if (address >= 0xc000 && address < 0xc800) this.banks[3] = value;
    }
  }

  info() {
    return {
      name: this.name,
      size: this.data.length,
      headerOffset: this.headerOffset,
      entry: this.entry,
      fullAddressImage: this.fullAddressImage,
      mapper: this.mapper,
      banks: Array.from(this.banks),
      bank16: Array.from(this.bank16),
    };
  }
}
