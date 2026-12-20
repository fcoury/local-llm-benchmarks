// Joystick handling for MSX
export class Joystick {
    constructor() {
        this.state = {
            up: false,
            down: false,
            left: false,
            right: false,
            button: false
        };
        
        // Default state
        this.previousState = { ...this.state };
    }
    
    // Update state from keyboard
    updateFromKeyboard(keyboard) {
        // Simple state tracking
        const newState = {
            up: keyboard.isPressed(0x33),     // Arrow keys (up)
            down: keyboard.isPressed(0x34),  // Arrow keys (down)
            left: keyboard.isPressed(0x35), // Arrow keys (left)
            right: keyboard.isPressed(0x36), // Arrow keys (right)
            button: keyboard.isPressed(0x28) // Space as button
        };
        
        // Store previous state
        this.previousState = { ...this.state };
        
        // Update current state
        this.state = newState;
    }
    
    // Get button state with edge detection
    isPressed(button) {
        return this.state[button] && !this.previousState[button];
    }
    
    // Get raw state
    getState() {
        return { ...this.state };
    }
    
    // Clear all state
    reset() {
        this.state = { up: false, down: false, left: false, right: false, button: false };
        this.previousState = { ...this.state };
    }
}

export default Joystick;