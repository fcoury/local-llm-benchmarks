// MSX1 Emulator - Main System
class MSX {
    constructor() {
        this.cpu = new Z80();
        this.vdp = new VDP();
        this.ppi = new PPI();
        this.slot = new Slot();
        this.cartridge = new Cartridge();
        this.mapper = new Mapper();
        
        // Memory banks
        this.romb = [];
        this.romb[0] = new Array(0x4000);
        this.romb[1] = new Array(0x4000);
        this.romb[2] = new Array(0x4000);
        this.romb[3] = new Array(0x4000);
        
        // BIOS
        this.bios = null;
        this.biosSize = 16384;
        this.biosUpperLimit = 0xffff;
        
        // RAM
        this.ram = [];
        this.ramInit = false;
        this.ramSize = 65536;
        for (let i = 0; i < 4; i++) {
            this.ram[i] = new Array(0x4000);
        }
        
        // I/O devices
        this.latched = false;
        this.vdpInt = false;
        this.fdcInput = 0;
        this.atfInput = 0;
        
        // Screen
        this.screenBuffer = new Uint8Array(256 * 192 * 4);
        this.fps = 0;
        this.cyclesForFps = 0;
        this.cycles = 0;
        
        // Audio
        this.audio = null;
        
        // State
        this.running = false;
        this.speed = 1.0;
        this.volume = 0.8;
        
        // Keyboard state
        this.keys = {};
        this.keyPressed = {};
        
        // Initialize CPU callbacks
        this.cpu.readMem = this.readMem.bind(this);
        this.cpu.writeMem = this.writeMem.bind(this);
        this.cpu.inp = this.inp.bind(this);
        this.cpu.out = this.outp.bind(this);
        
        // Initialize VDP callbacks
        this.vdp.onVideo = this.onVideo.bind(this);
        this.vdp.getVCounter = this.getVCounter.bind(this);
        this.vdpKeys = this.vdpKeys.bind(this);
        
        // Initialize PPI
        this.ppi.onInput = this.updatePPIKeys.bind(this);
        
        // Timer
        this.animationHandle = null;
        this.timing = { last: 0, frame: 0, accumulator: 0 };
        
        // Screen dimensions
        this.SCREEN_WIDTH = 256;
        this.SCREEN_HEIGHT = 192;
        this.SCREEN_BUFFER = new Uint8Array(this.SCREEN_WIDTH * this.SCREEN_HEIGHT * 4);
        
        // Initialize
        this.init();
    }

    init() {
        // Initialize RAM
        for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 0x4000; j++) {
                this.ram[i][j] = 0;
            }
        }
        
        // Initialize ROM banks
        for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 0x4000; j++) {
                this.romb[i][j] = 0;
            }
        }
        
        // Initialize VDP
        this.vdp.init();
        
        // Initialize PPI
        this.ppi.init();
        
        // Initialize cartridge
        this.cartridge.init();
        
        // Initialize mapper
        this.mapper.init();
        
        // Initialize slot
        this.slot.init();
    }

    // Load BIOS
    loadBIOS(data) {
        if (data.length < 16384) {
            alert('BIOS is too small');
            return false;
        }
        this.bios = data;
        this.biosSize = data.length;
        
        // Copy BIOS to ROM bank 0
        for (let i = 0; i < this.biosSize; i++) {
            this.romb[0][i] = data[i];
        }
        
        // Set BIOS upper limit
        if (this.biosSize <= 16384) {
            this.biosUpperLimit = 0xffff;
        } else {
            this.biosUpperLimit = 0xffff - ((this.biosSize / 16384 - 1) * 0x4000);
        }
        
        return true;
    }

    // Load ROM
    loadROM(data) {
        if (!this.bios) {
            alert('BIOS is missing');
            return false;
        }
        
        // Copy ROM to ROM banks
        let pages = data.length / 0x4000;
        for (let p = 0; p < pages; p++) {
            for (let i = 0; i < 0x4000; i++) {
                this.romb[p + 1][i] = data[p * 0x4000 + i];
            }
        }
        
        // Set cartridge
        this.cartridge.load(data);
        this.mapper.load(data);
        
        return true;
    }

    // Memory read
    readMem(a) {
        if (a >= 0xc000 && a <= 0xffff) {
            // ROM or BIOS area
            let bank = (a >> 14) & 3;
            if (a >= 0xc000 && a < this.biosUpperLimit) {
                return this.romb[bank][a & 0x3fff];
            }
            return this.romb[bank][a & 0x3fff];
        }
        
        if (a >= 0x8000 && a <= 0xbfff) {
            // RAM area
            let bank = (a >> 14) & 3;
            return this.ram[bank][a & 0x3fff];
        }
        
        if (a >= 0x4000 && a <= 0x7fff) {
            // RAM area
            let bank = (a >> 14) & 3;
            return this.ram[bank][a & 0x3fff];
        }
        
        if (a >= 0x0000 && a <= 0x3fff) {
            // RAM area
            let bank = (a >> 14) & 3;
            return this.ram[bank][a & 0x3fff];
        }
        
        return 0;
    }

    // Memory write
    writeMem(a, v) {
        if (a >= 0x0000 && a <= 0x3fff) {
            // RAM
            let bank = (a >> 14) & 3;
            this.ram[bank][a & 0x3fff] = v;
        } else if (a >= 0x4000 && a <= 0xbfff) {
            // RAM
            let bank = (a >> 14) & 3;
            this.ram[bank][a & 0x3fff] = v;
        } else if (a >= 0xa000 && a <= 0xbfff) {
            // Slot select
            this.slot.write(a, v);
        } else if (a >= 0x8000 && a <= 0x9fff) {
            // RAM
            let bank = (a >> 14) & 3;
            this.ram[bank][a & 0x3fff] = v;
        }
    }

    // I/O input
    inp(n) {
        let v = 0xff;
        
        switch (n >> 8) {
            case 0x00:
                // PPI/AY
                switch (n & 0xf0) {
                    case 0x00:
                    case 0x10:
                    case 0x20:
                    case 0x30:
                        // PPI data
                        v = this.ppi.read(n);
                        break;
                    case 0x40:
                        // AY register
                        v = this.ppi.read(n);
                        break;
                    case 0x80:
                        // Strobe
                        v = this.ppi.read(n);
                        break;
                }
                break;
                
            case 0x40:
            case 0x50:
            case 0x60:
            case 0x70:
                // VDP
                switch (n & 0xf0) {
                    case 0x00:
                    case 0x10:
                    case 0x20:
                    case 0x30:
                    case 0x40:
                    case 0x50:
                    case 0x60:
                    case 0x70:
                        v = this.vdp.read(n);
                        break;
                }
                break;
                
            case 0x90:
            case 0xa0:
            case 0xb0:
            case 0xc0:
            case 0xd0:
            case 0xe0:
            case 0xf0:
                // Sub ROM
                v = this.slot.read(n);
                break;
        }
        
        return v;
    }

    // I/O output
    outp(n, v) {
        switch (n >> 8) {
            case 0x00:
            case 0x10:
            case 0x20:
            case 0x30:
                // PPI/AY
                switch (n & 0xf0) {
                    case 0x00:
                    case 0x10:
                    case 0x20:
                    case 0x20:
                        // PPI data
                        this.ppi.write(n, v);
                        break;
                    case 0x40:
                        // AY register
                        this.ppi.write(n, v);
                        break;
                    case 0x80:
                        // Strobe
                        this.ppi.write(n, v);
                        break;
                }
                break;
                
            case 0x40:
            case 0x50:
            case 0x60:
            case 0x70:
                // VDP
                switch (n & 0xf0) {
                    case 0x00:
                    case 0x10:
                    case 0x20:
                    case 0x30:
                    case 0x40:
                    case 0x50:
                    case 0x60:
                    case 0x70:
                        this.vdp.write(n, v);
                        break;
                }
                break;
                
            case 0x90:
            case 0xa0:
            case 0xb0:
            case 0xc0:
            case 0xd0:
            case 0xe0:
            case 0xf0:
                // Sub ROM
                this.slot.write(n, v);
                break;
        }
    }

    // VDP keys
    vdpKeys() {
        let ret = this.ppi.read(0xa0);
        this.latched = false;
        return ret;
    }

    // Get vertical counter
    getVCounter() {
        return this.vdp.getVCounter();
    }

    // Update PPI keys
    updatePPIKeys() {
        // Read keyboard from PPI
        let ret = 0;
        if (this.keys['w'] || this.keys['W']) ret |= 0x01;
        if (this.keys['s'] || this.keys['S']) ret |= 0x02;
        if (this.keys['a'] || this.keys['A']) ret |= 0x04;
        if (this.keys['d'] || this.keys['D']) ret |= 0x08;
        if (this.keys['i'] || this.keys['I']) ret |= 0x10;
        if (this.keys['j'] || this.keys['J']) ret |= 0x20;
        if (this.keys['k'] || this.keys['K']) ret |= 0x40;
        if (this.keys['l'] || this.keys['L']) ret |= 0x80;
        return ret;
    }

    // Video output
    onVideo(data, count) {
        // Convert to RGBA
        let i = 0;
        let dp = 0;
        
        for (let y = 0; y < 192; y++) {
            for (let x = 0; x < 256; x++) {
                let pixel = data[dp++];
                let idx = i * 4;
                this.screenBuffer[idx] = (pixel & 0xe0) << 1;     // R
                this.screenBuffer[idx + 1] = (pixel & 0x1c) << 3;  // G
                this.screenBuffer[idx + 2] = (pixel & 0x03) << 6;  // B
                this.screenBuffer[idx + 3] = 0xff;                  // A
                i++;
            }
        }
    }

    // Main loop
    run() {
        if (!this.running) return;
        
        let now = performance.now();
        let dt = now - this.timing.last;
        this.timing.last = now;
        this.timing.accumulator += dt * this.speed;
        
        // Run at ~3.58 MHz
        let cycles = Math.floor(this.timing.accumulator * 3.58);
        this.timing.accumulator -= cycles / 3.58;
        
        // Execute cycles
        for (let i = 0; i < cycles; i++) {
            this.cpu.step();
            this.cyclesForFps++;
        }
        
        // Update FPS
        if (now - this.timing.frame > 1000) {
            this.fps = this.cyclesForFps / 1000;
            this.cyclesForFps = 0;
            this.timing.frame = now;
        }
        
        // Request next frame
        this.animationHandle = requestAnimationFrame(this.run.bind(this));
    }

    // Start
    start() {
        if (this.running) return;
        this.running = true;
        this.timing.last = performance.now();
        this.timing.accumulator = 0;
        this.timing.frame = performance.now();
        this.run();
    }

    // Stop
    stop() {
        this.running = false;
        if (this.animationHandle) {
            cancelAnimationFrame(this.animationHandle);
            this.animationHandle = null;
        }
    }

    // Reset
    reset() {
        this.stop();
        this.cpu.reset();
        this.vdp.reset();
        this.ppi.reset();
        this.cartridge.reset();
        this.mapper.reset();
        this.slot.reset();
        
        // Reset RAM
        for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 0x4000; j++) {
                this.ram[i][j] = 0;
            }
        }
        
        this.start();
    }

    // Pause
    pause() {
        if (this.running) {
            this.stop();
        } else {
            this.start();
        }
    }

    // Set speed
    setSpeed(s) {
        this.speed = s;
    }

    // Set volume
    setVolume(v) {
        this.volume = v;
        if (this.audio) {
            this.audio.setVolume(v);
        }
    }
}

// Export
if (typeof module !== 'undefined') module.exports = MSX;