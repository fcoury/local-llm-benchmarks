/* Browser UI: discovers files, loads a machine and drives the animation loop. */
'use strict';

(function () {
  var els = {
    bios: document.getElementById('bios-select'),
    rom: document.getElementById('rom-select'),
    load: document.getElementById('load-button'),
    restart: document.getElementById('restart-button'),
    pause: document.getElementById('pause-button'),
    speed: document.getElementById('speed-select'),
    scale: document.getElementById('scale-select'),
    volume: document.getElementById('volume-range'),
    volumeLabel: document.getElementById('volume-label'),
    mute: document.getElementById('mute-checkbox'),
    fullscreen: document.getElementById('fullscreen-button'),
    canvas: document.getElementById('screen'),
    status: document.getElementById('status'),
    error: document.getElementById('error'),
    gameLabel: document.getElementById('game-label'),
    mapperLabel: document.getElementById('mapper-label')
  };

  // Used when index.json is unavailable (for example a plain static server).
  var FALLBACK = {
    bios: {
      'bios/expert_1.1_basic-bios1.rom': 32768,
      'bios/cbios_logo_msx1.rom': 16384,
      'bios/expert_1.0_basic-bios1.rom': 32768,
      'bios/cbios_main_msx1.rom': 32768,
      'bios/hotbit_1.2_basic-bios1.rom': 32768,
      'bios/cbios_msx1.rom': 49152
    },
    rom: {
      'rom/playhouse-strippoker.rom': 65536,
      'rom/castle-excellent.rom': 32768,
      'rom/circus-charlie.rom': 16384,
      'rom/kings-valley-enhanced.rom': 3866624,
      'rom/raven.rom': 16384,
      'rom/blockbuster.rom': 32768,
      'rom/pac-01.rom': 32768,
      'rom/kings-valley-2.rom': 131072,
      'rom/fantastic-football.rom': 49152,
      'rom/antartic-adventure.rom': 16384,
      'rom/solo.rom': 49152,
      'rom/magical-tree.rom': 16384,
      'rom/the-castle.rom': 32768
    }
  };

  var DEFAULT_BIOS = 'expert_1.1_basic-bios1.rom';
  var DEFAULT_ROM = 'castle-excellent.rom';

  var machine = new window.MSXMachine(els.canvas);
  var current = null;
  var running = false;
  var raf = null;
  var lastTime = 0;
  var accumulator = 0;
  var frameCount = 0;
  var fpsTime = 0;
  var fps = 0;
  var halfFrame = false;

  function hex(value, digits) {
    return ('0000' + (value & 0xffff).toString(16).toUpperCase()).slice(-digits || 4);
  }

  function formatSize(bytes) {
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    return Math.round(bytes / 1024) + ' KB';
  }

  function setStatus(message) {
    els.status.textContent = message;
  }

  function showError(message) {
    els.error.hidden = false;
    els.error.textContent = message;
    setStatus('Error');
  }

  function clearError() {
    els.error.hidden = true;
    els.error.textContent = '';
  }

  function basename(path) {
    return path.replace(/^.*\//, '');
  }

  function fillSelect(select, files, preferred) {
    select.innerHTML = '';
    Object.keys(files).sort().forEach(function (path) {
      var option = document.createElement('option');
      option.value = basename(path);
      option.textContent = basename(path) + '  (' + formatSize(files[path]) + ')';
      select.appendChild(option);
    });
    if (preferred && files['bios/' + preferred] !== undefined) select.value = preferred;
    else if (preferred && files['rom/' + preferred] !== undefined) select.value = preferred;
    if (!select.value && select.options.length) select.value = select.options[0].value;
  }

  async function listDirectory(directory) {
    var response = await fetch(directory + 'index.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('index.json missing');
    var listing = await response.json();
    var result = {};
    Object.keys(listing.files || {}).forEach(function (name) {
      result[directory + name] = listing.files[name];
    });
    return result;
  }

  async function fetchBinary(path) {
    var response = await fetch(path, { cache: 'no-store' });
    if (!response.ok) throw new Error(path + ': HTTP ' + response.status);
    return response.arrayBuffer();
  }

  function applyScale() {
    // Only the canvas (and its caption) use this variable; the rest of the
    // interface keeps its normal size.
    var scale = Number(els.scale.value) || 3;
    var width = (256 * scale) + 'px';
    document.documentElement.style.setProperty('--screen-width', width);
    // Setting it directly too avoids any shrink-to-fit ambiguity in the bezel.
    els.canvas.style.width = width;
  }

  function applyOptions() {
    var volume = Number(els.volume.value) / 100;
    els.volumeLabel.textContent = els.volume.value + '%';
    machine.psg.setVolume(volume);
    machine.psg.setEnabled(!els.mute.checked);
  }

  var audioUnlocked = false;

  function ensureAudio() {
    // Browsers only allow audio after a user gesture. Try on every gesture
    // until the context is really running, not just on the Load button.
    machine.psg.start();
    if (!audioUnlocked && machine.psg.context && machine.psg.context.state === 'running') {
      audioUnlocked = true;
    }
  }

  function updateStatus(now) {
    frameCount++;
    if (now - fpsTime >= 500) {
      fps = frameCount * 1000 / (now - fpsTime);
      frameCount = 0;
      fpsTime = now;
    }
    if (!current) return;
    var pc = hex(machine.cpu._PC, 4);
    setStatus((running ? 'RUNNING' : 'PAUSED') +
      '  ·  ' + current.romName +
      '  ·  PC $' + pc +
      '  ·  ' + fps.toFixed(0) + ' fps');
  }

  function loop(now) {
    if (!running) return;
    var elapsed = Math.min(now - lastTime, 100);
    lastTime = now;
    accumulator += elapsed;

    var frameDuration = 1000 / 60;
    var iterations = 0;
    var speed = Number(els.speed.value);
    while (accumulator >= frameDuration && iterations < 6) {
      if (speed === 0.5) {
        halfFrame = !halfFrame;
        if (halfFrame) machine.step(1);
      } else {
        machine.step(speed);
      }
      accumulator -= frameDuration;
      iterations++;
    }

    updateStatus(now);
    raf = requestAnimationFrame(loop);
  }

  function start() {
    if (running) return;
    running = true;
    lastTime = performance.now();
    fpsTime = lastTime;
    frameCount = 0;
    accumulator = 0;
    els.pause.textContent = 'Pause';
    raf = requestAnimationFrame(loop);
  }

  function pause() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    els.pause.textContent = 'Resume';
    updateStatus(performance.now());
  }

  async function loadSelected() {
    clearError();
    var biosName = els.bios.value;
    var romName = els.rom.value;
    if (!biosName || !romName) {
      showError('No BIOS or ROM selected.');
      return;
    }
    setStatus('Loading ' + biosName + ' and ' + romName + '…');
    els.load.disabled = true;
    try {
      var buffers = await Promise.all([
        fetchBinary('bios/' + biosName),
        fetchBinary('rom/' + romName)
      ]);
      var meta = machine.load(buffers[0], biosName, buffers[1], romName);
      current = {
        biosName: biosName,
        romName: romName,
        biosBuffer: buffers[0],
        romBuffer: buffers[1],
        meta: meta
      };
      els.gameLabel.textContent = romName;
      els.mapperLabel.textContent = meta.mapper + ' mapper · ' + formatSize(meta.romSize);
      applyOptions();
      setStatus('Loaded ' + romName + ' (' + meta.mapper + ')');
      start();
      els.canvas.focus();
    } catch (error) {
      showError(String(error && error.message ? error.message : error));
    } finally {
      els.load.disabled = false;
    }
  }

  function restart() {
    if (!current) return loadSelected();
    clearError();
    machine.load(current.biosBuffer, current.biosName, current.romBuffer, current.romName);
    applyOptions();
    setStatus('Restarted ' + current.romName);
    start();
  }

  function bindEvents() {
    els.load.addEventListener('click', function () {
      ensureAudio();
      loadSelected();
    });
    els.restart.addEventListener('click', function () {
      ensureAudio();
      restart();
    });
    els.pause.addEventListener('click', function () {
      if (running) pause();
      else start();
    });
    els.speed.addEventListener('change', applyOptions);
    els.scale.addEventListener('change', applyScale);
    els.volume.addEventListener('input', applyOptions);
    els.mute.addEventListener('change', applyOptions);
    els.canvas.addEventListener('pointerdown', function () {
      ensureAudio();
      els.canvas.focus();
    });
    els.fullscreen.addEventListener('click', function () {
      var target = els.canvas.parentElement;
      if (target.requestFullscreen) target.requestFullscreen();
      else if (els.canvas.requestFullscreen) els.canvas.requestFullscreen();
    });

    // Any first interaction (click, tap or key) unlocks Web Audio. This also
    // covers the auto-loaded game, where no Load button was ever clicked.
    window.addEventListener('pointerdown', ensureAudio, true);

    window.addEventListener('keydown', function (event) {
      ensureAudio();
      var tag = (event.target && event.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button') return;
      if (machine.keyboard.keydown(event)) els.canvas.focus();
    });
    window.addEventListener('keyup', function (event) {
      machine.keyboard.keyup(event);
    });
    window.addEventListener('blur', function () {
      machine.keyboard.clear();
    });
  }

  async function init() {
    bindEvents();
    applyOptions();
    applyScale();

    var biosFiles = FALLBACK.bios;
    var romFiles = FALLBACK.rom;
    try {
      biosFiles = await listDirectory('bios/');
      romFiles = await listDirectory('rom/');
    } catch (error) {
      setStatus('index.json not found; using the bundled file list.');
    }

    fillSelect(els.bios, biosFiles, DEFAULT_BIOS);
    fillSelect(els.rom, romFiles, DEFAULT_ROM);

    // Auto-load a sensible first cartridge so the screen is never blank.
    await loadSelected();
  }

  init();
})();
