// Keyboard handler for MSX
export class Keyboard {
    constructor() {
        this.keys = new Set();
        this.keyMap = new Map();
        
        // Default key mapping for QWERTY
        this.defaultMap = {
            // Letters
            'KeyA': 0x00, 'KeyB': 0x01, 'KeyC': 0x02, 'KeyD': 0x03, 'KeyE': 0x04,
            'KeyF': 0x05, 'KeyG': 0x06, 'KeyH': 0x07, 'KeyI': 0x08, 'KeyJ': 0x09,
            'KeyK': 0x0A, 'KeyL': 0x0B, 'KeyM': 0x0C, 'KeyN': 0x0D, 'KeyO': 0x0E,
            'KeyP': 0x0F, 'KeyQ': 0x10, 'KeyR': 0x11, 'KeyS': 0x12, 'KeyT': 0x13,
            'KeyU': 0x14, 'KeyV': 0x15, 'KeyW': 0x16, 'KeyX': 0x17, 'KeyY': 0x18,
            'KeyZ': 0x19,
            
            // Numbers and special keys
            'Digit0': 0x1A, 'Digit1': 0x1B, 'Digit2': 0x1C, 'Digit3': 0x1D, 'Digit4': 0x1E,
            'Digit5': 0x1F, 'Digit6': 0x20, 'Digit7': 0x21, 'Digit8': 0x22, 'Digit9': 0x23,
            
            // Control keys
            'Enter': 0x24, 'Escape': 0x25, 'Backspace': 0x26, 'Tab': 0x27, 'Space': 0x28,
            
            // Function keys
            'F1': 0x29, 'F2': 0x2A, 'F3': 0x2B, 'F4': 0x2C, 'F5': 0x2D,
            'F6': 0x2E, 'F7': 0x2F, 'F8': 0x30, 'F9': 0x31, 'F10': 0x32,
            
            // Arrow keys
            'ArrowUp': 0x33, 'ArrowDown': 0x34, 'ArrowLeft': 0x35, 'ArrowRight': 0x36,
            
            // Modifiers
            'ShiftLeft': 0x37, 'ShiftRight': 0x37,
            'ControlLeft': 0x38, 'ControlRight': 0x38,
            'AltLeft': 0x39, 'AltRight': 0x39,
            'MetaLeft': 0x3A, 'MetaRight': 0x3A
        };
        
        // More complex keys
        this.keyCodes = {
            'HOME': 0x3B, 'END': 0x3C, 'PAGEUP': 0x3D, 'PAGEDOWN': 0x3E,
            'INSERT': 0x3F, 'DELETE': 0x40, 'CLEAR': 0x41,
            
            // Math keys
            'Multiply': 0x42, 'Add': 0x43, 'Subtract': 0x44, 'Decimal': 0x45, 'Divide': 0x46,
            
            // Other keys
            'PRINTSCREEN': 0x47, 'SCROLLLOCK': 0x48, 'PAUSE': 0x49,
            'NUMLOCK': 0x4A, 'CAPSLOCK': 0x4B, 'NUMPAD0': 0x4C, 'NUMPAD1': 0x4D,
            'NUMPAD2': 0x4E, 'NUMPAD3': 0x4F, 'NUMPAD4': 0x50, 'NUMPAD5': 0x51,
            'NUMPAD6': 0x52, 'NUMPAD7': 0x53, 'NUMPAD8': 0x54, 'NUMPAD9': 0x55,
        };
        
        // Set up event listeners
        this.setupListeners();
    }
    
    setupListeners() {
        // Initialize key map
        this.keyMap = new Map();
        
        // Only add event listeners if window exists (browser environment)
        if (typeof window !== 'undefined') {
            // Default event listeners
            window.addEventListener('keydown', (e) => this.handleKeyDown(e));
            window.addEventListener('keyup', (e) => this.handleKeyUp(e));
            window.addEventListener('blur', () => this.handleBlur());
        }
        
        // Prevent key repeat
        this.keyRepeatTimer = null;
    }
    
    handleKeyDown(event) {
        const code = this.getKeyCode(event);
        
        if (code !== null) {
            this.updateModifierFlags(event);
            
            if (this.keyMap.has(code) && !this.keys.has(code)) {
                // Repress key
                this.keys.add(code);
                this.emit('keydown', code, event);
            }
            
            // Stop key repeat
            if (this.keyRepeatTimer) {
                clearTimeout(this.keyRepeatTimer);
                this.keyRepeatTimer = null;
            }
        }
    }
    
    handleKeyUp(event) {
        const code = this.getKeyCode(event);
        
        if (code !== null) {
            this.updateModifierFlags(event);
            this.keys.delete(code);
            this.emit('keyup', code, event);
        }
    }
    
    handleBlur() {
        // Release all keys
        this.keys.forEach((code) => {
            this.emit('keyup', code, {});
        });
        this.keys.clear();
    }
    
    updateModifierFlags(event) {
        this.ctrlKey = event.ctrlKey;
        this.altKey = event.altKey;
        this.shiftKey = event.shiftKey;
        this.metaKey = event.metaKey;
    }
    
    getKeyCode(event) {
        const code = event.code || event.key;
        
        // Normalize by string
        if (this.keyMap.has(code)) {
            return code;
        }
        
        // Try uppercase letter
        if (event.key && event.key.length === 1) {
            const upper = event.key.toUpperCase();
            if (this.keyMap.has(upper)) {
                return upper;
            }
        }
        
        return null;
    }
    
    // Event handling
    emit(type, code, event) {
        if (this.listeners.has(type)) {
            this.listeners.get(type).forEach(callback => {
                try {
                    callback(code, event);
                } catch (e) {
                    console.error(`Error in keyboard ${type} handler:`, e);
                }
            });
        }
    }
    
    on(type, callback) {
        if (!this.listeners.has(type)) {
            this.listeners.set(type, new Set());
        }
        this.listeners.get(type).add(callback);
        return () => this.off(type, callback);
    }
    
    off(type, callback) {
        if (this.listeners.has(type)) {
            this.listeners.get(type).delete(callback);
        }
    }
    
    // Query
    isPressed(code) {
        return this.keys.has(code);
    }
    
    press(code) {
        this.keys.add(code);
    }
    
    release(code) {
        this.keys.delete(code);
    }
    
    reset() {
        this.keys.clear();
    }
}

export default Keyboard;