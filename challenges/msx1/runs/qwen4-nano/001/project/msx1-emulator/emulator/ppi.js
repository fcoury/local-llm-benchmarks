// MSX1 Emulator - PPI (Parallel Peripheral Interface) - Intel 8255 equivalent
class PPI {
    constructor() {
        this.strobe = 0;
        this.latch = 0;
        this.data = [];
        this.dir = [];
        this.data[0] = 0xFF;
        this.data[1] = 0xFF;
        this.data[2] = 0xFF;
        this.data[3] = 0xFF;
        this.dir[0] = 0xFF;
        this.dir[1] = 0xFF;
        this.dir[2] = 0xFF;
        this.dir[3] = 0xFF;
        this.onInput = null;
    }

    init() {
        this.strobe = 0;
        this.latch = 0;
        for (let i = 0; i < 4; i++) {
            this.data[i] = 0xFF;
            this.dir[i] = 0xFF;
        }
    }

    reset() {
        this.init();
    }

    // Read from PPI port
    read(n) {
        let v = 0xff;
        switch (n & 0xf0) {
            case 0x00:
                // Port A - keyboard column input
                if (this.onInput) {
                    v = this.onInput();
                }
                break;
            case 0x10:
                // Port B - keyboard column input
                if (this.onInput) {
                    v = this.onInput();
                }
                break;
            case 0x20:
                // Port C - control
                v = this.latch;
                break;
            case 0x30:
                // Port C - control
                v = this.latch;
                break;
        }
        return v;
    }

    // Write to PPI port
    write(n, v) {
        switch (n & 0xf0) {
            case 0x00:
                // Port A - keyboard column data
                this.data[0] = v;
                break;
            case 0x10:
                // Port B - keyboard column data
                this.data[1] = v;
                break;
            case 0x20:
                // Port C - control
                this.data[2] = v;
                break;
            case 0x30:
                // Port C - control
                this.data[3] = v;
                break;
        }
    }

    // Set port direction
    setDir(port, dir) {
        this.dir[port] = dir;
    }

    // Set port data
    setData(port, data) {
        this.data[port] = data;
    }
}

// Export
if (typeof module !== 'undefined') module.exports = PPI;