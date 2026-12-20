// MSX1 Emulator - Main Entry Point
import { MSXEmulator } from './msx.js';

class EmulatorUI {
    constructor() {
        this.emulator = null;
        this.running = false;
        this.animationId = null;
        
        this.initUI();
    }
    
    initUI() {
        this.biosSelect = document.getElementById('bios-select');
        this.romSelect = document.getElementById('rom-select');
        this.btnLoad = document.getElementById('btn-load');
        this.btnReset = document.getElementById('btn-reset');
        this.btnPause = document.getElementById('btn-pause');
        this.fileUpload = document.getElementById('file-upload');
        this.status = document.getElementById('status');
        this.canvas = document.getElementById('screen');
        this.ctx = this.canvas.getContext('2d');
        
        // Bind events
        this.btnLoad.addEventListener('click', () => this.loadSystem());
        this.btnReset.addEventListener('click', () => this.resetSystem());
        this.btnPause.addEventListener('click', () => this.togglePause());
        this.fileUpload.addEventListener('change', (e) => this.handleFileUpload(e));
        
        // Initialize file inputs
        this.refreshFileLists();
    }
    
    async refreshFileLists() {
        // Try to fetch available files from server
        try {
            const biosResponse = await fetch('/api/bios');
            const romResponse = await fetch('/api/roms');
            
            if (biosResponse.ok) {
                const biosFiles = await biosResponse.json();
                this.populateSelect(this.biosSelect, biosFiles);
            }
            
            if (romResponse.ok) {
                const romFiles = await romResponse.json();
                this.populateSelect(this.romSelect, romFiles);
            }
        } catch (error) {
            console.log('Could not load file lists from server');
        }
    }
    
    populateSelect(select, files) {
        select.innerHTML = '<option value="">Select...</option>';
        files.forEach(file => {
            const option = document.createElement('option');
            option.value = file;
            option.textContent = file.split('/').pop();
            select.appendChild(option);
        });
    }
    
    handleFileUpload(event) {
        const files = event.target.files;
        if (files.length === 0) return;
        
        const file = files[0];
        const reader = new FileReader();
        
        reader.onload = (e) => {
            const arrayBuffer = e.target.result;
            const uint8Array = new Uint8Array(arrayBuffer);
            
            // Try to determine if it's BIOS or ROM based on filename
            if (file.name.toLowerCase().includes('bios')) {
                this.loadBIOS(uint8Array);
            } else {
                this.loadROM(uint8Array);
            }
        };
        
        reader.readAsArrayBuffer(file);
    }
    
    async loadSystem() {
        try {
            this.emulator = new MSXEmulator(this.ctx);
            
            // Load BIOS if selected
            const biosFile = this.biosSelect.value;
            if (biosFile) {
                const response = await fetch(`/${biosFile}`);
                const data = await response.arrayBuffer();
                this.emulator.setBIOS(new Uint8Array(data));
            } else {
                throw new Error('Please select a BIOS file');
            }
            
            // Load ROM if selected
            const romFile = this.romSelect.value;
            if (romFile) {
                const response = await fetch(`/${romFile}`);
                const data = await response.arrayBuffer();
                this.emulator.setROM(new Uint8Array(data));
            } else {
                throw new Error('Please select a ROM file');
            }
            
            // Start emulation
            this.emulator.start();
            this.running = true;
            this.btnReset.disabled = false;
            this.btnPause.disabled = false;
            this.btnPause.textContent = 'Pause';
            
            this.updateStatus('Emulation running');
            this.gameLoop();
            
        } catch (error) {
            this.updateStatus(`Error: ${error.message}`);
            console.error('Emulation error:', error);
        }
    }
    
    resetSystem() {
        if (this.emulator) {
            this.emulator.reset();
            this.updateStatus('System reset');
        }
    }
    
    togglePause() {
        if (!this.emulator) return;
        
        if (this.running) {
            this.emulator.stop();
            this.btnPause.textContent = 'Resume';
            this.updateStatus('Paused');
        } else {
            this.emulator.start();
            this.btnPause.textContent = 'Pause';
            this.updateStatus('Running');
        }
        
        this.running = !this.running;
    }
    
    gameLoop() {
        if (!this.emulator) return;
        
        let frameCount = 0;
        let lastTime = performance.now();
        
        const loop = () => {
            if (!this.running) return;
            
            const currentTime = performance.now();
            const deltaTime = currentTime - lastTime;
            lastTime = currentTime;
            
            // Run emulator at specified FPS
            const framesToRun = Math.floor(deltaTime / 16.67);
            for (let i = 0; i < Math.min(framesToRun, 5); i++) {
                this.emulator.step();
            }
            
            // Render screen
            this.emulator.render(this.ctx);
            
            // Update status
            frameCount++;
            if (frameCount % 60 === 0) {
                const fps = Math.round(1000 / deltaTime);
                this.updateStatus(`Running - FPS: ${fps}`);
            }
            
            this.animationId = requestAnimationFrame(loop);
        };
        
        loop();
    }
    
    updateStatus(message) {
        this.status.textContent = message;
    }
}

// Initialize UI when DOM is ready
let emulatorUI;
window.addEventListener('DOMContentLoaded', () => {
    emulatorUI = new EmulatorUI();
});

// Expose for debugging
window.emulatorUI = emulatorUI;