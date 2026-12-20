// MSX1 Emulator - VDP (Video Display Processor) - TMS9918/TMS9928
class VDP {
    constructor() {
        this.CR = 0;   // Control register
        this.SR = 0;   // Status register (read-only)
        this.MR = 0;   // Mode register
        this.R = 0;    // Light pen
        this.GA = 0;   // Name table base address
        this.NA = 0;   // Name table base address
        this.PA = 0;   // Pattern table base address
        this.CA = 0;   // Color table base address
        this.CB = 0;   // Color table base address (for VRAM)
        this.DA = 0;   // Display base address
        this.EA = 0;   // Horizontal scroll
        this.FA = 0;   // Vertical scroll
        this.FD = 0;   // "Function" set in VDP counter
        this.H = 0;    // Horizontal size
        this.V = 0;    // Vertical size
        
        // VRAM
        this.vram = new Uint8Array(0x4000); // 16KB VRAM
        
        // Registers (latched)
        this.r = 0;    // Read register
        this.w = 0;    // Write register
        
        // Display state
        this.intense = false;
        this.displayEnabled = false;
        this.vCounter = 0;
        this.line = 0;
        
        // Callbacks
        this.onVideo = null;
        this.getVCounter = null;
        
        // Screen buffer
        this.screenBuffer = new Uint8Array(256 * 192 * 4);
        
        // Color palette (MSX1 standard)
        this.colorPalette = [
            0x00, 0x00, 0x00,  // transparent
            0x00, 0x00, 0x00,  // black
            0x00, 0x00, 0xCD,  // dark blue
            0x00, 0xCD, 0x00,  // dark green
            0x00, 0xCD, 0xCD,  // dark cyan
            0xCD, 0x00, 0x00,  // dark red
            0xCD, 0x00, 0xCD,  // dark magenta
            0xCD, 0xCD, 0x00,  // dark yellow
            0xCD, 0xCD, 0xCD,  // light gray
            0x00, 0x00, 0x00,  // medium gray
            0x00, 0x00, 0xFF,  // blue
            0x00, 0xFF, 0x00,  // green
            0x00, 0xFF, 0xFF,  // cyan
            0xFF, 0x00, 0x00,  // red
            0xFF, 0x00, 0xFF,  // magenta
            0xFF, 0xFF, 0x00,  // yellow
            0xFF, 0xFF, 0xFF   // white
        ];
        
        // Initialize
        this.init();
    }

    init() {
        // Clear VRAM
        this.vram.fill(0);
        
        // Initialize registers
        this.CR = 0;
        this.SR = 0;
        this.MR = 0;
        this.R = 0;
        this.GA = 0;
        this.NA = 0;
        this.PA = 0;
        this.CA = 0;
        this.CB = 0;
        this.DA = 0;
        this.EA = 0;
        this.FA = 0;
        this.FD = 0;
        this.H = 0;
        this.V = 0;
        
        // Initialize screen buffer
        this.screenBuffer.fill(0);
    }

    reset() {
        this.init();
    }

    // Read from VDP
    read(n) {
        let v = 0;
        
        switch (n >> 8) {
            case 0x00:
                // Read register
                switch (n & 0xf0) {
                    case 0x00:
                        // STATUS
                        v = this.SR;
                        this.SR = 0;
                        break;
                    case 0x10:
                    case 0x20:
                    case 0x30:
                    case 0x40:
                    case 0x50:
                    case 0x60:
                    case 0x70:
                        // Read data
                        v = this.vram[this.r << 8] || 0;
                        this.r += 2;
                        break;
                }
                break;
                
            case 0x01:
                // Read register
                switch (n & 0xf0) {
                    case 0x00:
                        // PALETTE
                        v = this.colorPalette[this.r] || 0;
                        break;
                    case 0x10:
                    case 0x20:
                    case 0x30:
                    case 0x40:
                    case 0x50:
                    case 0x60:
                    case 0x70:
                        // Read data
                        v = this.vram[this.r << 8] || 0;
                        this.r += 2;
                        break;
                }
                break;
                
            case 0x02:
                // Read register
                switch (n & 0xf0) {
                    case 0x00:
                        // STATUS
                        v = this.SR;
                        this.SR = 0;
                        break;
                    case 0x10:
                    case 0x20:
                    case 0x30:
                    case 0x40:
                    case 0x50:
                    case 0x60:
                    case 0x70:
                        // Read data
                        v = this.vram[this.r << 8] || 0;
                        this.r += 2;
                        break;
                }
                break;
                
            case 0x03:
                // Read register
                switch (n & 0xf0) {
                    case 0x00:
                        // STATUS
                        v = this.SR;
                        this.SR = 0;
                        break;
                    case 0x10:
                    case 0x20:
                    case 0x30:
                    case 0x40:
                    case 0x50:
                    case 0x60:
                    case 0x70:
                        // Read data
                        v = this.vram[this.r << 8] || 0;
                        this.r += 2;
                        break;
                }
                break;
        }
        
        return v;
    }

    // Write to VDP
    write(n, v) {
        switch (n >> 8) {
            case 0x00:
                // Write register
                switch (n & 0xf0) {
                    case 0x00:
                        // Register write
                        this.CR = v;
                        break;
                    case 0x10:
                    case 0x20:
                    case 0x30:
                    case 0x40:
                    case 0x50:
                    case 0x60:
                    case 0x70:
                        // Write data
                        this.vram[this.w << 8] = v;
                        this.w += 2;
                        break;
                }
                break;
                
            case 0x01:
                // Write register
                switch (n & 0xf0) {
                    case 0x00:
                        // Register write
                        this.CR = v;
                        break;
                    case 0x10:
                    case 0x20:
                    case 0x30:
                    case 0x40:
                    case 0x50:
                    case 0x60:
                    case 0x70:
                        // Write data
                        this.vram[this.w << 8] = v;
                        this.w += 2;
                        break;
                }
                break;
                
            case 0x02:
                // Write register
                switch (n & 0xf0) {
                    case 0x00:
                        // Register write
                        this.CR = v;
                        break;
                    case 0x10:
                    case 0x20:
                    case 0x30:
                    case 0x40:
                    case 0x50:
                    case 0x60:
                    case 0x70:
                        // Write data
                        this.vram[this.w << 8] = v;
                        this.w += 2;
                        break;
                }
                break;
                
            case 0x03:
                // Write register
                switch (n & 0xf0) {
                    case 0x00:
                        // Register write
                        this.CR = v;
                        break;
                    case 0x10:
                    case 0x20:
                    case 0x30:
                    case 0x40:
                    case 0x50:
                    case 0x60:
                    case 0x70:
                        // Write data
                        this.vram[this.w << 8] = v;
                        this.w += 2;
                        break;
                }
                break;
        }
    }

    // Get vertical counter
    getVCounter() {
        return this.vCounter;
    }

    // Render frame
    render() {
        if (!this.displayEnabled) return;
        
        // Clear screen buffer
        this.screenBuffer.fill(0);
        
        // Render display
        let dp = 0;
        
        for (let y = 0; y < 192; y++) {
            for (let x = 0; x < 256; x++) {
                let pixel = this.vram[dp++];
                let idx = (y * 256 + x) * 4;
                
                // Convert to RGB
                this.screenBuffer[idx] = (pixel & 0xe0) << 1;     // R
                this.screenBuffer[idx + 1] = (pixel & 0x1c) << 3;  // G
                this.screenBuffer[idx + 2] = (pixel & 0x03) << 6;  // B
                this.screenBuffer[idx + 3] = 0xff;                  // A
            }
        }
    }
}

// Export
if (typeof module !== 'undefined') module.exports = VDP;