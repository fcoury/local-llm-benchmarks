// BASIC interpreter for MSX
export class Basic {
    constructor() {
        this.bios = new Uint8Array(65536);
        this.biosUsed = false;
        this.romUsed = false;
        
        // BASIC variables
        this.variables = {};
        this.arrays = {};
        this.strings = {};
        
        // Program state
        this.program = [];
        this.line = 0;
        this.listing = false;
    }
    
    // Load BIOS data
    loadBIOS(data) {
        if (data instanceof ArrayBuffer) {
            this.bios = new Uint8Array(data);
        } else {
            this.bios = new Uint8Array(data);
        }
        this.biosUsed = true;
    }
    
    // Load ROM data
    loadROM(data) {
        if (data instanceof ArrayBuffer) {
            this.rom = new Uint8Array(data);
        } else {
            this.rom = new Uint8Array(data);
        }
        this.romUsed = true;
    }
    
    // Reset state
    reset() {
        this.variables.clear();
        this.arrays.clear();
        this.strings.clear();
        this.program = [];
        this.line = 0;
        this.listing = false;
    }
    
    // Read from address
    read(addr) {
        addr = addr & 0xFFFF;
        
        // Check BIOS/ROM areas
        if (addr >= 0x0000 && addr <= 0x3FFF) {
            if (this.biosUsed) {
                return this.bios[addr];
            }
        }
        
        // ROM area
        if (addr >= 0x4000 && addr <= 0x7FFF) {
            if (this.romUsed) {
                return this.rom[addr];
            }
        }
        
        // Default to zero
        return 0;
    }
    
    // Write to address
    write(addr, value) {
        addr = addr & 0xFFFF;
        value = value & 0xFF;
        
        // Write to RAM (most memory areas)
        if (addr >= 0x8000 && addr <= 0xDFFF) {
            // Write to memory
        }
    }
    
    // Get memory size
    memorySize() {
        return {
            rome: this.romUsed ? this.rom.length : 0,
            bios: this.biosUsed ? this.bios.length : 0,
            ramb: this.ramBanks.length * 16384,
            vram: this.vram.length
        };
    }
    
    // Check if memory area is writable
    isWritable(addr) {
        addr = addr & 0xFFFF;
        
        // BIOS is typically read-only
        if (addr >= 0x0000 && addr <= 0x3FFF) {
            return false;
        }
        
        // ROM usually read-only
        if (addr >= 0x4000 && addr <= 0x7FFF) {
            return false;
        }
        
        return true;
    }
    
    // State management
    saveState() {
        return {
            bios: Array.from(this.bios),
            rom: Array.from(this.rom),
            ram: this.ramBanks.map(bank => Array.from(bank || [])),
            mapper: this.mapper,
            romBank: this.romBank,
            ramBank: this.ramBank
        };
    }
    
    loadState(state) {
        if (state.bios) {
            this.bios = new Uint8Array(state.bios);
            this.biosUsed = true;
        }
        
        if (state.rom) {
            this.rom = new Uint8Array(state.rom);
            this.romUsed = true;
        }
        
        if (state.ram) {
            this.ramBanks = state.ram.map(bank => new Uint8Array(bank));
            this.ramBankCount = this.ramBanks.length;
        }
        
        this.mapper = state.mapper || 0;
        this.romBank = state.romBank || 0;
        this.ramBank = state.ramBank || 0;
    }
}

export default Basic;