// MSX1 Emulator - Main entry point
(function() {
    'use strict';

    let emulator = null;
    let canvas = null;
    let ctx = null;
    let running = false;
    let audioCtx = null;
    let scriptNode = null;

    // UI elements
    const biosSelect = document.getElementById('bios-select');
    const romSelect = document.getElementById('rom-select');
    const loadBtn = document.getElementById('load-btn');
    const resetBtn = document.getElementById('reset-btn');
    const pauseBtn = document.getElementById('pause-btn');
    const speedSlider = document.getElementById('speed-slider');
    const volSlider = document.getElementById('vol-slider');
    const speedVal = document.getElementById('speed-val');
    const volVal = document.getElementById('vol-val');
    const statusText = document.getElementById('status-text');
    const screenContainer = document.getElementById('screen-container');
    const fileDropOverlay = document.getElementById('file-drop-overlay');

    // Available BIOS files
    const biosFiles = [
        'cbios_msx1.rom',
        'cbios_main_msx1.rom',
        'cbios_logo_msx1.rom',
        'expert_1.0_basic-bios1.rom',
        'expert_1.1_basic-bios1.rom',
        'hotbit_1.2_basic-bios1.rom'
    ];

    // Available ROM files
    const romFiles = [
        'antartic-adventure.rom',
        'blockbuster.rom',
        'castle-excellent.rom',
        'circus-charlie.rom',
        'fantastic-football.rom',
        'kings-valley-2.rom',
        'kings-valley-enhanced.rom',
        'magical-tree.rom',
        'pac-01.rom',
        'playhouse-strippoker.rom',
        'raven.rom',
        'solo.rom',
        'the-castle.rom'
    ];

    // Initialize
    function init() {
        canvas = document.getElementById('screen');
        ctx = canvas.getContext('2d');
        
        // Create emulator
        emulator = new MSX();
        
        // Setup event listeners
        setupEventListeners();
        
        // Load BIOS list
        updateBiosList();
        updateRomList();
        
        // Initial status
        setStatus('Ready - Select BIOS and ROM');
    }

    // Update BIOS dropdown
    function updateBiosList() {
        biosSelect.innerHTML = '';
        biosFiles.forEach(file => {
            let opt = document.createElement('option');
            opt.value = file;
            opt.textContent = file;
            biosSelect.appendChild(opt);
        });
    }

    // Update ROM dropdown
    function updateRomList() {
        romSelect.innerHTML = '<option value="">-- Select ROM --</option>';
        romFiles.forEach(file => {
            let opt = document.createElement('option');
            opt.value = file;
            opt.textContent = file;
            romSelect.appendChild(opt);
        });
    }

    // Setup event listeners
    function setupEventListeners() {
        // Load button
        loadBtn.addEventListener('click', loadAndRun);
        
        // Reset button
        resetBtn.addEventListener('click', reset);
        
        // Pause button
        pauseBtn.addEventListener('click', togglePause);
        
        // Speed slider
        speedSlider.addEventListener('input', () => {
            let speed = speedSlider.value / 100;
            speedVal.textContent = speedSlider.value + '%';
            if (emulator) {
                emulator.setSpeed(speed);
            }
        });
        
        // Volume slider
        volSlider.addEventListener('input', () => {
            let vol = volSlider.value / 100;
            volVal.textContent = volSlider.value + '%';
            if (emulator && emulator.audio) {
                emulator.audio.setVolume(vol);
            }
        });
        
        // Fullscreen button
        document.getElementById('btn-fullscreen').addEventListener('click', toggleFullscreen);
        
        // Screenshot button
        document.getElementById('btn-screenshot').addEventListener('click', takeScreenshot);
        
        // Aspect ratio
        document.getElementById('aspect-select').addEventListener('change', updateAspectRatio);
        
        // Keyboard events
        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('keyup', onKeyUp);
        
        // Drag and drop
        document.addEventListener('dragover', onDragOver);
        document.addEventListener('dragleave', onDragLeave);
        document.addEventListener('drop', onDrop);
        
        // File input
        document.addEventListener('paste', onPaste);
    }

    // Load and run
    async function loadAndRun() {
        let biosFile = biosSelect.value;
        let romFile = romSelect.value;
        
        if (!biosFile) {
            setStatus('Please select a BIOS file');
            return;
        }
        
        if (!romFile) {
            setStatus('Please select a ROM file');
            return;
        }
        
        try {
            // Load BIOS
            let biosData = await loadFile(biosFile, '../bios/');
            if (!emulator.loadBIOS(biosData)) {
                setStatus('Failed to load BIOS');
                return;
            }
            
            // Load ROM
            let romData = await loadFile(romFile, '../rom/');
            if (!emulator.loadROM(romData)) {
                setStatus('Failed to load ROM');
                return;
            }
            
            // Start emulator
            emulator.start();
            running = true;
            
            // Start audio
            startAudio();
            
            // Start render loop
            renderLoop();
            
            setStatus('Running: ' + romFile);
            
        } catch (e) {
            setStatus('Error: ' + e.message);
            console.error(e);
        }
    }

    // Load file from server
    async function loadFile(filename, basePath) {
        try {
            let response = await fetch(basePath + filename);
            if (!response.ok) {
                throw new Error('HTTP ' + response.status + ': ' + response.statusText);
            }
            let buffer = await response.arrayBuffer();
            return new Uint8Array(buffer);
        } catch (e) {
            console.error('Failed to load file:', filename, e);
            throw e;
        }
    }

    // Reset
    function reset() {
        if (emulator) {
            emulator.stop();
            emulator.reset();
            running = false;
            setStatus('Reset');
        }
    }

    // Toggle pause
    function togglePause() {
        if (!emulator) return;
        
        if (running) {
            emulator.stop();
            running = false;
            pauseBtn.textContent = 'Resume';
            setStatus('Paused');
        } else {
            emulator.start();
            running = true;
            pauseBtn.textContent = 'Pause';
            setStatus('Running');
        }
    }

    // Toggle fullscreen
    function toggleFullscreen() {
        if (!document.fullscreenElement) {
            screenContainer.requestFullscreen();
        } else {
            document.exitFullscreen();
        }
    }

    // Take screenshot
    function takeScreenshot() {
        if (!canvas) return;
        
        let link = document.createElement('a');
        link.download = 'msx1-screenshot.png';
        link.href = canvas.toDataURL();
        link.click();
    }

    // Update aspect ratio
    function updateAspectRatio() {
        let aspect = document.getElementById('aspect-select').value;
        let width = canvas.width;
        let height = canvas.height;
        
        if (aspect === '4:3') {
            canvas.style.width = '768px';
            canvas.style.height = '576px';
        } else if (aspect === '16:9') {
            canvas.style.width = '768px';
            canvas.style.height = '432px';
        }
    }

    // Key down
    function onKeyDown(e) {
        if (emulator) {
            emulator.keys[e.key] = true;
            e.preventDefault();
        }
    }

    // Key up
    function onKeyUp(e) {
        if (emulator) {
            delete emulator.keys[e.key];
            e.preventDefault();
        }
    }

    // Drag over
    function onDragOver(e) {
        e.preventDefault();
        fileDropOverlay.classList.add('active');
    }

    // Drag leave
    function onDragLeave(e) {
        e.preventDefault();
        fileDropOverlay.classList.remove('active');
    }

    // Drop
    async function onDrop(e) {
        e.preventDefault();
        fileDropOverlay.classList.remove('active');
        
        let files = e.dataTransfer.files;
        if (files.length > 0) {
            let file = files[0];
            let buffer = await file.arrayBuffer();
            let data = new Uint8Array(buffer);
            
            if (file.name.toLowerCase().includes('bios')) {
                emulator.loadBIOS(data);
                setStatus('BIOS loaded: ' + file.name);
            } else {
                emulator.loadROM(data);
                setStatus('ROM loaded: ' + file.name);
            }
        }
    }

    // Paste
    async function onPaste(e) {
        try {
            let items = e.clipboardData.items;
            for (let item of items) {
                if (item.type.indexOf('image') !== -1) {
                    let blob = item.getAsFile();
                    let buffer = await blob.arrayBuffer();
                    let data = new Uint8Array(buffer);
                    
                    if (data.length > 0) {
                        emulator.loadROM(data);
                        setStatus('ROM loaded from clipboard');
                    }
                    break;
                }
            }
        } catch (e) {
            console.error('Failed to paste:', e);
        }
    }

    // Start audio
    function startAudio() {
        if (audioCtx) return;
        
        try {
            audioCtx = new (window.AudioContext || window.webkitAudioContext)({
                sampleRate: 44100,
                latencyHint: 'interactive'
            });
            
            scriptNode = audioCtx.createScriptProcessor(1024, 1, 1);
            scriptNode.onaudioprocess = onAudioProcess;
            
            let gainNode = audioCtx.createGain();
            gainNode.gain.value = volSlider.value / 100;
            
            scriptNode.connect(gainNode);
            gainNode.connect(audioCtx.destination);
            
        } catch (e) {
            console.warn('Web Audio API not available:', e);
        }
    }

    // Audio process
    function onAudioProcess(event) {
        if (!emulator || !audioCtx) return;
        
        let output = event.outputBuffer.getChannelData(0);
        let samples = output.length;
        
        for (let i = 0; i < samples; i++) {
            let sample = 0;
            
            // Generate audio from AY-3-8910
            if (emulator.audio) {
                sample = emulator.audio.generateSample();
            }
            
            output[i] = sample * 0.5;
        }
    }

    // Render loop
    function renderLoop() {
        if (!emulator || !running) return;
        
        // Render video
        emulator.vdp.render();
        
        // Draw to canvas
        let data = emulator.vdp.screenBuffer;
        let imageData = ctx.createImageData(256, 192);
        imageData.data.set(data);
        
        // Scale to canvas size
        ctx.putImageData(imageData, 0, 0);
        
        // Request next frame
        requestAnimationFrame(renderLoop);
    }

    // Set status
    function setStatus(text) {
        statusText.textContent = text;
    }

    // Initialize on load
    window.addEventListener('load', init);
})();