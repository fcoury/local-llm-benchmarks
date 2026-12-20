// MSX1 Emulator - Mapper (cartridge bank switching)
class Mapper {
    constructor() {
        this.rom = [];
        this.ram = [];
        this.size = 0;
        this.pages = 0;
        this.banks = 0;
        this.type = 0;
        this.ramSize = 0;
        this.ramPages = 0;
        this.mode = 0;
        this.page = 0;
        this.bank = 0;
    }

    init() {
        this.rom = [];
        this.ram = [];
        this.size = 0;
        this.pages = 0;
        this.banks = 0;
        this.type = 0;
        this.ramSize = 0;
        this.ramPages = 0;
        this.mode = 0;
        this.page = 0;
        this.bank = 0;
    }

    reset() {
        this.init();
    }

    // Load ROM data
    load(data) {
        if (!data || data.length === 0) {
            this.init();
            return;
        }
        
        this.rom = new Uint8Array(data);
        this.size = data.length;
        this.pages = Math.ceil(data.length / 0x4000);
        this.banks = this.pages;
        
        // Detect mapper type
        this.detectType();
    }

    // Detect mapper type
    detectType() {
        if (this.size < 16) {
            this.type = 0;
            return;
        }
        
        // Check for MSX cartridge header
        let header = this.rom[0];
        
        switch (header) {
            case 0x00:
                this.type = 0; // Basic
                break;
            case 0x01:
                this.type = 1; // Konami
                break;
            case 0x02:
                this.type = 2; // ASCII
                break;
            case 0x03:
                this.type = 3; // Namco
                break;
            case 0x04:
                this.type = 4; // Bandai
                break;
            case 0x05:
                this.type = 5; // Sunsoft
                break;
            case 0x06:
                this.type = 6; // Konami
                break;
            case 0x07:
                this.type = 7; // Enix
                break;
            case 0x08:
                this.type = 8; // Hudson
                break;
            case 0x09:
                this.type = 9; // Sharp
                break;
            case 0x0a:
                this.type = 10; // Toshiba
                break;
            case 0x0b:
                this.type = 11; // Toshiba
                break;
            case 0x0c:
                this.type = 12; // Sanyo
                break;
            case 0x0d:
                this.type = 13; // SNK
                break;
            case 0x0e:
                this.type = 14; // Jaleco
                break;
            case 0x0f:
                this.type = 15; // Data East
                break;
            default:
                this.type = 0;
                break;
        }
    }

    // Read from mapper
    read(n) {
        let addr = n & 0xffff;
        let page = (addr >> 14) & 3;
        let offset = addr & 0x3fff;
        
        if (page < this.pages) {
            return this.rom[page * 0x4000 + offset];
        }
        
        return 0;
    }

    // Write to mapper
    write(n, v) {
        let addr = n & 0xffff;
        
        // Handle mapper control registers
        if (addr >= 0xa000 && addr <= 0xbfff) {
            // Mapper control
            switch (addr & 0x0f) {
                case 0x00:
                    // Bank select
                    this.bank = v & 0x0f;
                    break;
                case 0x01:
                    // Mode
                    this.mode = v & 0x0f;
                    break;
                case 0x02:
                    // Page
                    this.page = v & 0x0f;
                    break;
            }
        }
    }

    // Get mapper info
    getInfo() {
        return {
            type: this.type,
            size: this.size,
            pages: this.pages,
            banks: this.banks,
            ramSize: this.ramSize,
            ramPages: this.ramPages,
            mode: this.mode,
            page: this.page,
            bank: this.bank
        };
    }
}

// Export
if (typeof module !== 'undefined') module.exports = Mapper;