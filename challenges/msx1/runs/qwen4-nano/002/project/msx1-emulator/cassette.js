// Cassette interface for MSX
export class Cassette {
    constructor() {
        this.loaded = false;
        this.data = null;
        this.position = 0;
    }
    
    // Load a cassette image
    load(data) {
        this.data = data;
        this.position = 0;
        this.loaded = true;
    }
    
    // Reset position
    reset() {
        this.position = 0;
    }
    
    // Read a byte from the cassette
    read() {
        if (!this.loaded || this.position >= this.data.length) {
            return -1; // End of tape
        }
        
        const value = this.data[this.position++];
        return value;
    }
    
    // Skip a byte on the tape
    skip() {
        if (this.position < this.data.length) {
            this.position++;
        } else {
            this.position = this.data.length;
        }
    }
    
    // Get current position
    getPosition() {
        return this.position;
    }
    
    // Get total size
    getSize() {
        return this.data ? this.data.length : 0;
    }
    
    // Rewind to start
    rewind() {
        this.position = 0;
    }
    
    // Fast forward to end
    end() {
        if (this.data) {
            this.position = this.data.length;
        }
    }
    
    // Check if tape is loaded
    isLoaded() {
        return this.loaded;
    }
    
    // Get basic info about tape
    getInfo() {
        if (!this.loaded || !this.data) {
            return { loaded: false, size: 0 };
        }
        
        return {
            loaded: true,
            size: this.data.length,
            position: this.position,
            percentage: (this.position / this.data.length) * 100
        };
    }
}

export default Cassette;