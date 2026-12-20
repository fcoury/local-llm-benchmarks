// Memory management for MSX
export class Memory {
    constructor() {
        // BIOS is 16KB - 48KB
        this.bios = new Uint8Array(65536);
        
        // ROM banks
        this.romBanks = [];
        this.romBankCount = 0;
        
        // RAM banks
        this.ramBanks = [];
        this.ramBankCount = 0;
        
        // Mappers
        this.mapper = 0;
        this.romBank = 0;
        this.ramBank = 0;
        
        // Memory state
        this.rom = new Uint8Array(32768);
        this.biosUsed = false;
        this.romUsed = false;
        
        // 16KB VRAM for screen
        this.vram = new Uint8Array(16384);
        
        // Screen address
        this.screenAddress = 0;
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
    
    // Reset memory state
    reset() {
        // Reset RAM
        this.ramBanks = [];
        this.ramBankCount = 0;
        
        // Reset ROM banks
        this.romBanks = [];
        this.romBankCount = 0;
        
        // Reset mapper
        this.mapper = 0;
        this.romBank = 0;
        this.ramBank = 0;
    }
    
    // Read from address
    read(addr) {
        addr = addr & 0xFFFF;
        
        // Check high memory range
        if (addr >= 0xC000 && addr <= 0xDFFF) {
            // ROM or mapper area
            if (this.mapperActive) {
                const bank = this.romBank & 0x0F;
                const offset = addr & 0x3FFF;
                if (this.romBanks[bank]) {
                    return this.romBanks[bank][offset];
                }
            }
            
            if (this.romUsed && addr >= 0xC000 && addr <= 0xFFFF) {
                const romOffset = addr & 0x3FFF;
                return this.rom[romOffset];
            }
        }
        
        // Basic BIOS area
        if (addr >= 0x0000 && addr <= 0x3FFF) {
            if (this.biosUsed) {
                return this.bios[addr];
            }
        }
        
        // ROM area
        if (addr >= 0x4000 && addr <= 0x7FFF) {
            if (this.romUsed) {
                const romOffset = addr & 0x3FFF;
                return this.rom[romOffset];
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
            // Skip ROM, write to whatever
        }
        
        // Standard RAM
        if (addr >= 0x0000 && addr <= 0xBFFF) {
            // Write to memory
        }
    }
    
    // Get total memory size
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

export default Memory;