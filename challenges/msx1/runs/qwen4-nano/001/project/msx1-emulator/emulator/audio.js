// MSX1 Emulator - Audio (AY-3-8910 PSG)
class Audio {
    constructor() {
        this.ctx = null;
        this.analyser = null;
        this.gainNode = null;
        this.volume = 0.8;
        this.sampleRate = 44100;
        this.bufferSize = 1024;
        
        // AY registers
        this.registers = new Uint8Array(16);
        this.selectedReg = 0;
        
        // Channel state
        this.channels = [
            { freq: 0, volume: 0, enabled: false },
            { freq: 0, volume: 0, enabled: false },
            { freq: 0, volume: 0, enabled: false }
        ];
        
        // Noise generator
        this.noise = 0;
        this.noisePeriod = 0;
        
        // Envelope generator
        this.envelope = {
            repeat: false,
            hold: false,
            attack: false,
            alternate: false,
            continue: false,
            step: 0,
            frequency: 0
        };
        
        // Mixer
        this.mixer = {
            channelA: false,
            channelB: false,
            channelC: false,
            noise: false
        };
        
        // Initialize
        this.init();
    }

    init() {
        // Create audio context
        try {
            this.ctx = new (window.AudioContext || window.webkitAudioContext)({
                sampleRate: this.sampleRate
            });
            
            // Create gain node
            this.gainNode = this.ctx.createGain();
            this.gainNode.gain.value = this.volume;
            
            // Create analyser
            this.analyser = this.ctx.createAnalyser();
            this.analyser.fftSize = 256;
            
            // Connect nodes
            this.gainNode.connect(this.analyser);
            this.analyser.connect(this.ctx.destination);
            
        } catch (e) {
            console.warn('Web Audio API not available:', e);
        }
    }

    // Reset audio
    reset() {
        this.registers.fill(0);
        this.selectedReg = 0;
        this.noise = 0;
        this.noisePeriod = 0;
        
        for (let i = 0; i < 3; i++) {
            this.channels[i] = { freq: 0, volume: 0, enabled: false };
        }
        
        this.mixer = {
            channelA: false,
            channelB: false,
            channelC: false,
            noise: false
        };
    }

    // Set volume
    setVolume(v) {
        this.volume = v;
        if (this.gainNode) {
            this.gainNode.gain.value = v;
        }
    }

    // Select register
    selectRegister(n) {
        this.selectedReg = n & 0x0f;
    }

    // Write to register
    writeRegister(v) {
        if (this.selectedReg & 0x08) {
            // Register select
            this.selectedReg = v & 0x0f;
        } else {
            // Register write
            if (this.selectedReg < 16) {
                this.registers[this.selectedReg] = v;
                this.updateChannel(this.selectedReg, v);
            }
        }
    }

    // Update channel state
    updateChannel(reg, value) {
        switch (reg) {
            case 0x00:
                // Channel A frequency
                this.channels[0].freq = (this.registers[1] << 8) | value;
                break;
            case 0x01:
                // Channel A volume
                this.channels[0].volume = value & 0x0f;
                this.channels[0].enabled = (value & 0x80) !== 0;
                break;
            case 0x02:
                // Channel B frequency
                this.channels[1].freq = (this.registers[3] << 8) | value;
                break;
            case 0x03:
                // Channel B volume
                this.channels[1].volume = value & 0x0f;
                this.channels[1].enabled = (value & 0x80) !== 0;
                break;
            case 0x04:
                // Channel C frequency
                this.channels[2].freq = (this.registers[5] << 8) | value;
                break;
            case 0x05:
                // Channel C volume
                this.channels[2].volume = value & 0x0f;
                this.channels[2].enabled = (value & 0x80) !== 0;
                break;
            case 0x06:
                // Envelope pattern
                break;
            case 0x07:
                // Envelope shape
                break;
            case 0x08:
                // IO port A.
                break;
            case 0x09:
                // IO port B.
                break;
            case 0x0a:
                // IO port C.
                break;
            case 0x0b:
                // IO port D.
                break;
        }
    }

    // Generate audio sample
    generateSample() {
        let sample = 0;
        
        // Generate square waves for each channel
        for (let i = 0; i < 3; i++) {
            if (this.channels[i].enabled) {
                let freq = this.channels[i].freq;
                let volume = this.channels[i].volume;
                
                if (freq > 0) {
                    // Simple square wave generation
                    let period = this.sampleRate / freq;
                    let phase = (this.ctx.currentTime * freq) % 1;
                    
                    if (phase < 0.5) {
                        sample += volume;
                    } else {
                        sample -= volume;
                    }
                }
            }
        }
        
        // Normalize
        if (sample > 15) sample = 15;
        if (sample < -15) sample = -15;
        
        return sample / 15;
    }

    // Start audio
    start() {
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
    }

    // Stop audio
    stop() {
        if (this.ctx && this.ctx.state === 'running') {
            this.ctx.suspend();
        }
    }

    // Get frequency response
    getFrequencyData() {
        if (this.analyser) {
            let data = new Uint8Array(this.analyser.frequencyBinCount);
            this.analyser.getByteFrequencyData(data);
            return data;
        }
        return new Uint8Array(128);
    }

    // Get time domain data
    getTimeDomainData() {
        if (this.analyser) {
            let data = new Uint8Array(this.analyser.frequencyBinCount);
            this.analyser.getByteTimeDomainData(data);
            return data;
        }
        return new Uint8Array(128);
    }
}

// Export
if (typeof module !== 'undefined') module.exports = Audio;