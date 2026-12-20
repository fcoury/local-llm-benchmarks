// MSX1 Emulator - Keyboard handler
class Keyboard {
    constructor() {
        this.keys = {};
        this.keyPressed = {};
        this.keyReleased = {};
        this.strobe = 0;
        this.latch = 0;
        this.onInput = null;
    }

    init() {
        this.keys = {};
        this.keyPressed = {};
        this.keyReleased = {};
        this.strobe = 0;
        this.latch = 0;
    }

    // Handle key down event
    keyDown(key) {
        this.keys[key] = true;
        this.keyPressed[key] = true;
    }

    // Handle key up event
    keyUp(key) {
        delete this.keys[key];
        delete this.keyPressed[key];
        this.keyReleased[key] = true;
    }

    // Read keyboard state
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

    // Write to keyboard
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

    // Get key state
    isPressed(key) {
        return this.keys[key] || false;
    }

    // Clear key pressed flags
    clearPressed() {
        this.keyPressed = {};
    }

    // Clear key released flags
    clearReleased() {
        this.keyReleased = {};
    }
}

// Export
if (typeof module !== 'undefined') module.exports = Keyboard;