// Mapper for MSX cartridge
export class Mapper {
    constructor() {
        this.romBanks = [];
        this.ramBanks = [];
        this.mapperId = 0;
        this.romBankSize = 16384; // 16KB banks
        this.ramBankSize = 8192;  // 8KB banks
        this.biosOffset = 0;
        this.romOffset = 0;
        this.mirroring = false;
        this.writeProtect = false;
    }
    
    // Load ROM data
    loadROM(data) {
        if (data instanceof ArrayBuffer) {
            this.romData = new Uint8Array(data);
        } else {
            this.romData = new Uint8Array(data);
        }
        
        // Calculate how many banks
        this.romBankCount = Math.ceil(this.romData.length / this.romBankSize);
        
        // Split into banks
        this.romBanks = [];
        for (let i = 0; i < this.romBankCount; i++) {
            const start = i * this.romBankSize;
            const end = Math.min(start + this.romBankSize, this.romData.length);
            const bank = new Uint8Array(this.romData.buffer, start, end - start);
            this.romBanks.push(bank);
        }
    }
    
    // Load RAM data
    loadRAM(data) {
        if (data instanceof ArrayBuffer) {
            this.ramData = new Uint8Array(data);
        } else {
            this.ramData = new Uint8Array(data);
        }
        
        // Calculate how many banks
        this.ramBankCount = Math.ceil(this.ramData.length / this.ramBankSize);
        
        // Split into banks
        this.ramBanks = [];
        for (let i = 0; i < this.ramBankCount; i++) {
            const start = i * this.ramBankSize;
            const end = Math.min(start + this.ramBankSize, this.ramData.length);
            const bank = new Uint8Array(this.ramData.buffer, start, end - start);
            this.ramBanks.push(bank);
        }
    }
    
    // Reset mapper state
    reset() {
        this.romBank = 0;
        this.ramBank = 0;
        this.mapperId = 0;
    }
    
    // Read from address
    read(addr) {
        addr = addr & 0xFFFF;
        
        // ROM area
        if (addr >= 0x4000 && addr <= 0x7FFF) {
            const bank = this.romBank & 0x0F;
            const offset = addr & 0x3FFF;
            if (this.romBanks[bank]) {
                return this.romBanks[bank][offset];
            }
        }
        
        // BIOS area
        if (addr >= 0x0000 && addr <= 0x3FFF) {
            if (this.biosUsed) {
                return this.bios[addr];
            }
        }
        
        // Default to zero
        return 0;
    }
    
    // Write to address
    write(addr, value) {
        addr = addr & 0xFFFF;
        value = value & 0xFF;
        
        // RAM area
        if (addr >= 0x8000 && addr <= 0xDFFF) {
            // Write to RAM
            if (this.ramBanks[this.ramBank]) {
                const offset = addr & 0x1FFF;
                this.ramBanks[this.ramBank][offset] = value;
            }
        }
    }
    
    // Get memory info
    getMemoryInfo() {
        return {
            rome: this.romBanks.length * this.romBankSize,
            ramb: this.ramBanks.length * this.ramBankSize,
            banks: this.romBankCount,
            mapper: this.mapperId
        };
    }
    
    // Check if address is writable
    isWritable(addr) {
        addr = addr & 0xFFFF;
        
        // RAM areas
        if (addr >= 0x8000 && addr <= 0xDFFF) {
            return true;
        }
        
        return false;
    }
    
    // State management
    saveState() {
        return {
            rome: this.romBanks.map(bank => Array.from(bank || [])),
            ramb: this.ramBanks.map(bank => Array.from(bank || [])),
            mapper: this.mapperId,
            romBank: this.romBank,
            ramBank: this.ramBank
        };
    }
    
    loadState(state) {
        if (state.rome) {
            this.romBanks = state.rome.map(bank => new Uint8Array(bank));
            this.romBankCount = this.romBanks.length;
        }
        
        if (state.ramb) {
            this.ramBanks = state.ramb.map(bank => new Uint8Array(bank));
            this.ramBankCount = this.ramBanks.length;
        }
        
        this.mapperId = state.mapper || 0;
        this.romBank = state.romBank || 0;
        this.ramBank = state.ramBank || 0;
    }
}

export default Mapper;