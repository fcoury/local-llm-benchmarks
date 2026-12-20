// MSX1 Emulator Core
// Z80 CPU + VDP + Memory Management
import { Z80 } from './z80.js';
import { VDP } from './vdp.js';
import { Memory } from './memory.js';
import { Keyboard } from './keyboard.js';
import { Printer } from './printer.js';
import { Joystick } from './joystick.js';
import { Cassette } from './cassette.js';
import { Mapper } from './mapper.js';
import { Basic } from './basic.js';

export class MSXEmulator {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.imageData = this.ctx.createImageData(256, 192);
        
        // Core components
        this.z80 = new Z80();
        this.vdp = new VDP();
        this.memory = new Memory();
        this.keyboard = new Keyboard();
        this.printer = new Printer();
        this.joystick = new Joystick();
        
        // State
        this.running = false;
        this.biosLoaded = false;
        this.romLoaded = false;
        
        // Timing
        this.frameTime = 16.67; // ~60fps
        this.cyclesPerFrame = 29910; // Z80 cycles per frame (3.58MHz / 60)
        
        // Initialize memory maps
        this.setupMemory();
    }
    
    setupMemory() {
        // MSX1 memory map
        // 0x0000-0x3FFF: Basic (hidden in MSX mode)
        // 0x4000-0x5BFF: Work RAM
        // 0x5C00-0x5CFF: Reserved
        // 0x5D00-0x5FFF: Video RAM (display)
        // 0x6000-0x7FFF: Basic (hidden in MSX mode)
        // 0x8000-0xBFFF: ROM bank 0 (BIOS/ROM)
        // 0xC000-0xDFFF: Mapper/ROM bank 1-3
        // 0xE000-0xFFFF: BIOS
        
        this.memoryMap = new Uint8Array(0x10000);
    }
    
    setBIOS(data) {
        if (data.length < 16384) {
            throw new Error('BIOS must be at least 16KB');
        }
        
        // Load BIOS into memory
        this.memory.loadBIOS(data);
        this.biosLoaded = true;
        
        // Initialize Z80 state
        this.z80.reset();
        
        // Set up initial registers
        this.z80.setPC(0x0000); // Start at reset vector
        this.z80.setSP(0xFEEF); // Stack pointer
        
        this.biosLoaded = true;
    }
    
    setROM(data) {
        if (data.length < 4096) {
            throw new Error('ROM must be at least 4KB');
        }
        
        // Load ROM into memory
        this.memory.loadROM(data);
        this.romLoaded = true;
    }
    
    reset() {
        if (!this.biosLoaded) {
            throw new Error('No BIOS loaded');
        }
        
        // Reset Z80
        this.z80.reset();
        this.z80.setPC(0x0000);
        this.z80.setSP(0xFEEF);
        
        // Reset VDP
        this.vdp.reset();
        this.vdp.setMode(0); // Screen 0 (40x24 text)
        
        // Reset memory
        this.memory.reset();
        
        this.updateStatus('System reset');
    }
    
    start() {
        if (!this.biosLoaded || !this.romLoaded) {
            throw new Error('BIOS and ROM must be loaded before starting');
        }
        
        this.running = true;
        this.run();
    }
    
    stop() {
        this.running = false;
    }
    
    step() {
        if (this.running) {
            // Execute until next interrupt
            this.z80.step();
        }
    }
    
    run() {
        const frameStart = performance.now();
        
        // Execute cycles for one frame
        let cyclesThisFrame = 0;
        while (cyclesThisFrame < this.cyclesPerFrame && this.running) {
            const cyclesStep = this.z80.step();
            cyclesThisFrame += cyclesStep;
            
            // Handle interrupts
            this.handleInterrupts();
        }
        
        // Update video
        this.updateVideo();
        
        // Check for commands
        this.processCommands();
        
        // Schedule next frame
        const frameTime = this.frameTime - (performance.now() - frameStart);
        if (frameTime > 0) {
            setTimeout(() => this.run(), frameTime);
        } else {
            this.run();
        }
    }
    
    handleInterrupts() {
        // MSX interrupts:
        // H-Blank (mode 2): ~5.72ms
        // VBlank: ~16.67ms
        // PPI, etc.
        
        // For now, just minimal interrupt handling
        if (this.vdp.intEnabled && this.z80.iff1) {
            // Trigger VDP interrupt
            this.z80.interrupt(1, 0x38); // RST 38h - VDP
        }
    }
    
    updateVideo() {
        // Get VDP current screen state
        const vdpData = this.vdp.getScreenData();
        
        // Convert to ImageData for rendering
        const src = vdpData;
        const dst = this.imageData.data;
        
        // Copy pixels with 16-bit color conversion
        for (let i = 0; i < src.length; i += 2) {
            const pixel = src[i] | (src[i + 1] << 8);
            const idx = i * 4;
            
            // MSX palette (assume 16-color mode for now)
            const color = this.vdp.getPaletteColor(pixel & 0x0F);
            
            dst[idx] = (color >> 16) & 0xFF;     // R
            dst[idx + 1] = (color >> 8) & 0xFF;  // G
            dst[idx + 2] = color & 0xFF;         // B
            dst[idx + 3] = 255;                 // A
        }
        
        // Put pixel data to canvas
        const canvas = this.canvas;
        const ctx = this.ctx;
        
        // Create image data; canvas will be scaled
        const imageData = this.ctx.createImageData(256, 192);
        imageData.data.set(this.imageData.data);
        
        // Create temporary canvas for 256x192
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = 256;
        tempCanvas.height = 192;
        const tempCtx = tempCanvas.getContext('2d');
        tempCtx.putImageData(imageData, 0, 0);
        
        // Scale to canvas size (integer scaling)
        const scale = Math.min(canvas.width / 256, canvas.height / 192);
        const imgWidth = 256 * scale;
        const imgHeight = 192 * scale;
        const x = (canvas.width - imgWidth) / 2;
        const y = (canvas.height - imgHeight) / 2;
        
        // Clear canvas
        ctx.fillStyle = 'black';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        
        // Draw scaled image
        ctx.drawImage(tempCanvas, 0, 0, 256, 192, x, y, imgWidth, imgHeight);
        
    }
    
    processCommands() {
        // Handle keyboard etc.
        // JS Event handlers do this already
    }
}

// Export for use in UI
// Export for use in UI
if (typeof globalThis !== 'undefined') {
    globalThis.MSXEmulator = MSXEmulator;
}