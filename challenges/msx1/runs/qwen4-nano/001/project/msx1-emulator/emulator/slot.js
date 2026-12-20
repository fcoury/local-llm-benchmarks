// MSX1 Emulator - Slot interface
class Slot {
    constructor() {
        this.slots = [];
        this.selected = 0;
        this.data = [];
        this.dir = [];
        this.strobe = 0;
        this.latch = 0;
        
        // Initialize slots
        for (let i = 0; i < 8; i++) {
            this.slots[i] = null;
            this.data[i] = 0xFF;
            this.dir[i] = 0xFF;
        }
    }

    init() {
        for (let i = 0; i < 8; i++) {
            this.slots[i] = null;
            this.data[i] = 0xFF;
            this.dir[i] = 0xFF;
        }
    }

    reset() {
        this.init();
    }

    // Read from slot
    read(n) {
        let v = 0xff;
        let slot = this.selected;
        
        if (slot >= 0 && slot < this.slots.length) {
            if (this.slots[slot]) {
                v = this.slots[slot].read(n);
            }
        }
        
        return v;
    }

    // Write to slot
    write(n, v) {
        let slot = this.selected;
        
        if (slot >= 0 && slot < this.slots.length) {
            if (this.slots[slot]) {
                this.slots[slot].write(n, v);
            }
        }
    }

    // Select slot
    select(slot) {
        if (slot >= 0 && slot < this.slots.length) {
            this.selected = slot;
        }
    }

    // Get selected slot
    getSelected() {
        return this.selected;
    }

    // Set slot data
    setSlotData(slot, data) {
        if (slot >= 0 && slot < this.slots.length) {
            this.slots[slot] = data;
        }
    }

    // Set slot direction
    setDir(slot, dir) {
        if (slot >= 0 && slot < this.slots.length) {
            this.dir[slot] = dir;
        }
    }

    // Set slot data
    setData(slot, data) {
        if (slot >= 0 && slot < this.slots.length) {
            this.data[slot] = data;
        }
    }
}

// Export
if (typeof module !== 'undefined') module.exports = Slot;