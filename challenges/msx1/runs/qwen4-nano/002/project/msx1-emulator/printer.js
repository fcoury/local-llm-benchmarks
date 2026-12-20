// Printer interface for MSX
export class Printer {
    constructor() {
        this.enabled = false;
        this.port = 0;
        this.data = [];
    }
    
    enable() {
        this.enabled = true;
    }
    
    disable() {
        this.enabled = false;
    }
    
    write(data) {
        if (!this.enabled) return;
        
        // Simple printer buffer
        this.data.push(data);
        
        // Log for debugging
        console.log(`Printer output: ${String.fromCharCode(data)}`);
    }
    
    // Get printer status
    isReady() {
        return this.enabled;
    }
    
    // Clear buffer
    clear() {
        this.data = [];
    }
}

export default Printer;