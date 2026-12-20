// MSX VDP (Video Display Processor) Emulator
// Handles TMS9918-style video: VRAM, palette, sprites, lines, interrupts
export class VDP {
    constructor() {
        this.vram = new Uint8Array(16384);  // 16KB VRAM
        this.width = 256;
        this.height = 192;
        this.screenData = new Uint8Array(this.width * this.height * 2); // 16-bit pixels
        
        // Display modes
        this.mode = 0;        // 0=40col text, 1=32col text, 2=256col graphics, 3=8x8 graphics
        this.baseWidth = 0;   // Current screen width in pixels
        this.baseHeight = 192;
        
        // Current setting
        this.textMode = false;
        this.foreColor = 15;
        this.backColor = 0;
        this.spriteSize = 8;
        
        // Registers
        this.reg = new Uint8Array(8);
        
        // Latch (first write sets, second read)
        this.r0 = 0; this.r1 = 0;
        
        // Status
        this.intEnabled = true;
        this.f = 0; // Flags register
        
        // Line number
        this.line = 0;
        
        // Double size
        this.doubleSize = false;
        
        // Background color
        this.backgroundColor = 0;
        
        // Sprite attributes
        this.spritesEnabled = false;
        this.spriteShift = false;
        this.spriteSize = 8;
        this.spritePatternEnabled = true;
        
        // Screen size (0=16K mode)
        this.screenSize = 0;
        
        // Internal state
        this.vramRead = 0;
        this.vramWrite = 0;
        this.bufferOffset = 0;
        this.windowOffset = 0;
        
        this.cyclesSoFar = 0;
    }
    
    // Reset control registers
    reset() {
        this.vram.fill(0);
        this.reg.fill(0);
        this.line = 0;
        this.cyclesSoFar = 0;
    }
    
    // VRAM access method for screen data
    updateScreenData() {
        // For now - fill with generic pattern based on mode
        // (use a more complex rendering engine for accurate MSX graphics, including 
        // user graphics, 8x8 glyph, multi-color, etc.)
        
        const data = this.screenData;
        
        // Clear the screen buffer
        data.fill(0);
        
        // Fill with palette data based on current mode
        this.generateScreen();
    }
    
    generateScreen() {
        // Simple pattern generator. use more sophisticated to make the screen be nice
        const data = this.screenData;
        let offset = 0;
        
        // Fill with palette colors
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                const pixelOffset = (y * this.width + x) * 2;
                
                // Simple demo pattern
                const colorIndex = ((x + y) * 7) & 0x0F;  // Use 16 colors
                const attribute = (colorIndex << 4) | 0x0F; // FG=color, BG=black
                
                data[pixelOffset] = attribute & 0xFF;
                data[pixelOffset + 1] = (colorIndex << 4) | 0x0F;
            }
        }
    }
    
    getScreenData() {
        return this.screenData;
    }
    
    // Public API methods
    setMode(mode) {
        this.mode = mode & 7;
        this.textMode = mode < 2;
        
        // Configure based on mode
        switch (mode) {
            case 0: // 40 column text
                this.baseWidth = 256;
                this.baseHeight = 192;
                this.screenSize = 0;
                break;
                
            case 1: // 32 column text
                this.baseWidth = 256;
                this.baseHeight = 192;
                this.screenSize = 0;
                break;
                
            case 2: // 16 color graphics
                this.baseWidth = 256;
                this.baseHeight = 192;
                this.screenSize = 1;
                break;
                
            case 3: // 8x8 graphics
                this.baseWidth = 256;
                this.baseHeight = 192;
                this.screenSize = 2;
                break;
                
            case 4: // 160x200 graphics
                this.baseWidth = 160;
                this.baseHeight = 200;
                this.screenSize = 2;
                break;
                
            case 5: // 256x192 graphics with 16 color
                this.baseWidth = 256;
                this.baseHeight = 192;
                this.screenSize = 1;
                break;
                
            default:
                // Unknown mode, default to 40 cols
                this.baseWidth = 256;
                this.baseHeight = 192;
                this.screenSize = 0;
                break;
        }
        
        // Update size
        this.updateSize();
    }
    
    updateSize() {
        // Update display size according to current mode
        const w = this.baseWidth * (this.spriteSize === 8 ? 1 : 2);
        const h = this.baseHeight * (this.doubleSize ? 2 : 1);
        
        // Return in 16:9 aspect ratio if needed, etc.
        return { width: w, height: h };
    }
    
    // I/O access methods
    readReg(addr) {
        // Read VDP register
        const index = addr & 7;
        return this.reg[index];
    }
    
    writeReg(addr, value) {
        // Write to VDP register
        const index = addr & 7;
        this.reg[index] = value;
        
        // Handle registration changes
        this.updateRegistration();
    }
    
    updateRegistration() {
        // Register behavior:
        // R0: Screen mode/control
        // R1: Pattern table location
        // R2: Color table location
        // R3: Name table location
        // R4: Name table width
        // R5: Name table height
        // R6: Sprite size
        // R7: Sprite attribute
        
        const mode = this.reg[0] & 0x07;
        this.mode = mode;
        this.textMode = mode < 2;
        this.spriteSize = ((this.reg[6] & 0x10) >> 4) ? 16 : 8;
        if (this.reg[6] & 0x20) {
            this.spriteShift = true;
        }
        if (this.reg[6] & 0x40) {
            this.spriteSize = 16;
        }
        if (this.reg[7] & 0x80) {
            this.spriteEnabled = true;
        }
        const patternTable = (this.reg[1] & 0x07) << 10;
        const colorTable = (this.reg[2] & 0x07) << 9;
        const nameTable = (this.reg[3] & 0x0F) << 10;
        
        // Update screen dimensions
        this.baseWidth = 256;
        this.baseHeight = 192;
        
        // Screen size control
        if (this.reg[1] & 0x40) {
            this.doubleSize = true;
        }
    }
    
    // VRAM access method
    readVRAM(addr) {
        addr = addr & 0x3FFF; // 14-bit address
        return this.vram[addr];
    }
    
    writeVRAM(addr, value) {
        addr = addr & 0x3FFF;
        this.vram[addr] = value;
    }
    
    // Get pixel value at coordinate
    getPixel(x, y) {
        if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
            return 0;
        }
        
        const offset = (y * this.width + x) * 2;
        return this.screenData[offset] | (this.screenData[offset + 1] << 8);
    }
    
    getPaletteColor(colorIndex) {
        // MSX default palette (V9938)
        const defaultPalette = [
            0x000000, 0x0000CC, 0x00CC00, 0x00CCCA,
            0xCC0000, 0xCC00CC, 0xCCCA00, 0xCCCCCC,
            0x555555, 0x5555FF, 0x55FF55, 0x55FFFB,
            0xFF5555, 0xFF55FF, 0xFFFF55, 0xFFFFFF
        ];
        
        if (colorIndex < 0 || colorIndex >= 16) {
            return 0;
        }
        
        return defaultPalette[colorIndex & 0x0F];
    }
    
    // Get current screen state
    updateScreen() {
        // To be implemented - we will generate the full screen from VRAM content
        this.generateScreen();
    }
}

export default VDP;