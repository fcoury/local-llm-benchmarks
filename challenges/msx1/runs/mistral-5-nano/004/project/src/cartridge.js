const PAGE_SIZE = 0x4000;

function headerAt(data, offset) {
  if (offset + 4 > data.length || data[offset] !== 0x41 || data[offset + 1] !== 0x42) return null;
  const init = data[offset + 2] | (data[offset + 3] << 8);
  if (init < 0x4000) return null;
  return { offset, init, page: (init >>> 14) & 3 };
}

function findHeader(data) {
  for (const offset of [0, 0x4000, 0x8000, 0xc000]) {
    const header = headerAt(data, offset);
    if (header) return header;
  }
  return null;
}

export class BIOSROM {
  constructor(data, name) {
    this.data = data;
    this.name = name;
  }

  read(address) {
    return address < this.data.length ? this.data[address] : 0xff;
  }

  write() {}
}

export class LinearCartridge {
  constructor(data, name) {
    this.data = data;
    this.name = name;
    this.header = findHeader(data);
    this.pageMap = new Array(4).fill(-1);
    const blockCount = Math.ceil(data.length / PAGE_SIZE);
    // The header's file offset and init address describe the same 16 KiB
    // block.  This also handles dumps which include a leading 0000h block.
    const base = this.header
      ? (this.header.page * PAGE_SIZE - this.header.offset) & 0xffff
      : PAGE_SIZE;
    for (let block = 0; block < blockCount; block++) {
      const address = (base + block * PAGE_SIZE) & 0xffff;
      const page = (address >>> 14) & 3;
      if (this.pageMap[page] === -1) this.pageMap[page] = block;
    }
  }

  read(address) {
    const page = (address >>> 14) & 3;
    const block = this.pageMap[page];
    if (block === undefined || block < 0) return 0xff;
    const offset = block * PAGE_SIZE + (address & (PAGE_SIZE - 1));
    return offset < this.data.length ? this.data[offset] : 0xff;
  }

  write() {}
}

export class BankedCartridge {
  constructor(data, name, mapper) {
    this.data = data;
    this.name = name;
    this.mapper = mapper;
    this.bankSize = mapper === 'ascii16' ? 0x4000 : 0x2000;
    this.bankCount = Math.max(1, Math.ceil(data.length / this.bankSize));
    this.banks = mapper === 'ascii16' ? [0, 0, 0, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
    this.registerWrites = [];
  }

  bankOffset(bank, address, size) {
    const index = ((bank % this.bankCount) + this.bankCount) % this.bankCount;
    return index * size + (address & (size - 1));
  }

  read(address) {
    let bank = 0;
    let size = this.bankSize;
    if (this.mapper === 'ascii16') {
      if (address >= 0x4000 && address < 0x8000) bank = this.banks[0];
      else if (address >= 0x8000 && address < 0xc000) bank = this.banks[1];
      else return 0xff;
    } else if (this.mapper === 'ascii8') {
      if (address >= 0x4000 && address < 0x6000) bank = this.banks[0];
      else if (address >= 0x6000 && address < 0x8000) bank = this.banks[1];
      else if (address >= 0x8000 && address < 0xa000) bank = this.banks[2];
      else if (address >= 0xa000 && address < 0xc000) bank = this.banks[3];
      else return 0xff;
      size = 0x2000;
    } else { // Konami
      if (address >= 0x4000 && address < 0x6000) bank = this.banks[0];
      else if (address >= 0x6000 && address < 0x8000) bank = this.banks[1];
      else if (address >= 0x8000 && address < 0xa000) bank = this.banks[2];
      else if (address >= 0xa000 && address < 0xc000) bank = this.banks[3];
      else return 0xff;
      size = 0x2000;
    }
    const offset = this.bankOffset(bank, address, size);
    return offset < this.data.length ? this.data[offset] : 0xff;
  }

  write(address, value) {
    let register = -1;
    let bank = -1;
    if (this.mapper === 'ascii16') {
      if (address >= 0x6000 && address < 0x6800) {
        register = 0;
        bank = 0;
      } else if (address >= 0x7000 && address < 0x7800) {
        register = 0;
        bank = 1;
      }
    } else if (this.mapper === 'ascii8') {
      if (address >= 0x6000 && address < 0x6800) { bank = 0; register = 0; }
      else if (address >= 0x6800 && address < 0x7000) { bank = 1; register = 0; }
      else if (address >= 0x7000 && address < 0x7800) { bank = 2; register = 0; }
      else if (address >= 0x7800 && address < 0x8000) { bank = 3; register = 0; }
    } else {
      if (address >= 0x5000 && address < 0x5800) { bank = 0; register = 0; }
      else if (address >= 0x7000 && address < 0x7800) { bank = 1; register = 0; }
      else if (address >= 0x9000 && address < 0x9800) { bank = 2; register = 0; }
      else if (address >= 0xb000 && address < 0xb800) { bank = 3; register = 0; }
    }
    if (bank >= 0) {
      this.banks[bank] = value & 0xff;
      this.registerWrites.push({ address, value, bank });
      if (this.registerWrites.length > 64) this.registerWrites.shift();
    }
  }
}

export function createCartridge(data, name) {
  const lower = name.toLowerCase();
  if (lower.includes('playhouse-strippoker')) return new BankedCartridge(data, name, 'ascii16');
  if (data.length >= 0x20000) {
    if (lower.includes('kings-valley-2')) return new BankedCartridge(data, name, 'konami');
    if (lower.includes('kings-valley-enhanced')) return new BankedCartridge(data, name, 'ascii16');
    if (data.length > 0x40000) return new BankedCartridge(data, name, 'ascii16');
    return new BankedCartridge(data, name, 'konami');
  }
  return new LinearCartridge(data, name);
}
