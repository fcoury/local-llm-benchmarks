import { MSXMachine } from '/src/machine.js';

const canvas = document.getElementById('screen');
const context = canvas.getContext('2d', { alpha: false });
const biosSelect = document.getElementById('bios');
const romSelect = document.getElementById('rom');
const startButton = document.getElementById('start');
const pauseButton = document.getElementById('pause');
const resetButton = document.getElementById('reset');
const status = document.getElementById('status');
const frameImage = context.createImageData(canvas.width, canvas.height);
const FRAME_MS = 1000 / 60;

let machine = null;
let animation = 0;
let running = false;
let lastTime = 0;
let accumulator = 0;
let generation = 0;
let statusTick = 0;

function setStatus(message, error = false) {
  status.textContent = message;
  status.classList.toggle('error', error);
}

function drawFrame(frame) {
  frameImage.data.set(frame);
  context.putImageData(frameImage, 0, 0);
}

function updateStatus() {
  if (!machine) return;
  const state = machine.state();
  setStatus(`${romSelect.value} — frame ${state.frames}, PC ${state.pc.toString(16).padStart(4, '0')}, ${state.vdpMode}`);
}

function stopLoop() {
  running = false;
  if (animation) cancelAnimationFrame(animation);
  animation = 0;
  pauseButton.disabled = true;
  pauseButton.textContent = 'Pause';
}

function tick(now) {
  if (!running || !machine) return;
  const elapsed = Math.min(now - lastTime, 250);
  lastTime = now;
  accumulator += elapsed;
  let steps = 0;
  while (accumulator >= FRAME_MS && steps < 4) {
    machine.runFrames(1);
    accumulator -= FRAME_MS;
    steps++;
  }
  if (steps === 4) accumulator = 0;
  if (++statusTick >= 30) {
    statusTick = 0;
    updateStatus();
  }
  animation = requestAnimationFrame(tick);
}

async function fetchImage(kind, name) {
  const response = await fetch(`/api/${kind}/${encodeURIComponent(name)}`);
  if (!response.ok) throw new Error(`Could not load ${name} (${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

async function start() {
  const request = ++generation;
  stopLoop();
  if (machine) machine.keyboard.releaseAll();
  startButton.disabled = true;
  resetButton.disabled = true;
  setStatus('Loading BIOS and cartridge…');
  try {
    const [bios, rom] = await Promise.all([
      fetchImage('bios', biosSelect.value),
      fetchImage('rom', romSelect.value),
    ]);
    if (request !== generation) return;
    machine = new MSXMachine({
      bios: { name: biosSelect.value, data: bios },
      rom: { name: romSelect.value, data: rom },
      onFrame: drawFrame,
    });
    running = true;
    accumulator = 0;
    lastTime = performance.now();
    startButton.disabled = false;
    resetButton.disabled = false;
    pauseButton.disabled = false;
    setStatus(`Running ${romSelect.value}`);
    canvas.focus();
    animation = requestAnimationFrame(tick);
  } catch (error) {
    if (request === generation) setStatus(error.message, true);
  } finally {
    if (request === generation) startButton.disabled = false;
  }
}

function togglePause() {
  if (!machine) return;
  if (running) {
    stopLoop();
    machine.keyboard.releaseAll();
    pauseButton.disabled = false;
    pauseButton.textContent = 'Resume';
    setStatus(`Paused ${romSelect.value}`);
  } else {
    running = true;
    lastTime = performance.now();
    accumulator = 0;
    pauseButton.textContent = 'Pause';
    setStatus(`Running ${romSelect.value}`);
    canvas.focus();
    animation = requestAnimationFrame(tick);
  }
}

function isFormControl(target) {
  return target instanceof HTMLElement && ['SELECT', 'INPUT', 'TEXTAREA', 'BUTTON'].includes(target.tagName);
}

window.addEventListener('keydown', (event) => {
  if (!machine || !running || isFormControl(event.target)) return;
  machine.keyDown(event.code);
  if (event.code.startsWith('Arrow') || ['Space', 'Tab', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.code)) {
    event.preventDefault();
  }
});

window.addEventListener('keyup', (event) => {
  if (machine) machine.keyUp(event.code);
});
window.addEventListener('blur', () => machine?.keyboard.releaseAll());
canvas.addEventListener('pointerdown', () => canvas.focus());
startButton.addEventListener('click', start);
resetButton.addEventListener('click', start);
pauseButton.addEventListener('click', togglePause);
biosSelect.addEventListener('change', () => setStatus('Press Load & start to use the selected BIOS.'));
romSelect.addEventListener('change', () => setStatus('Press Load & start to use the selected cartridge.'));

function fillSelect(select, names, preferred) {
  select.replaceChildren(...names.map((name) => {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    return option;
  }));
  if (preferred && names.includes(preferred)) select.value = preferred;
}

async function initialize() {
  try {
    const response = await fetch('/api/files');
    if (!response.ok) throw new Error(`Could not list images (${response.status})`);
    const files = await response.json();
    const params = new URLSearchParams(location.search);
    const requestedBios = params.get('bios');
    const requestedRom = params.get('rom');
    // The logo image is a component of the combined C-BIOS, not a standalone BIOS.
    const biosNames = files.bios.filter((name) => name !== 'cbios_logo_msx1.rom');
    const bios = requestedBios && biosNames.includes(requestedBios) ? requestedBios : biosNames.includes('cbios_msx1.rom') ? 'cbios_msx1.rom' : biosNames[0];
    const rom = requestedRom && files.roms.includes(requestedRom) ? requestedRom : files.roms.includes('magical-tree.rom') ? 'magical-tree.rom' : files.roms[0];
    fillSelect(biosSelect, biosNames, bios);
    fillSelect(romSelect, files.roms, rom);
    if (!bios || !rom) throw new Error('No BIOS or cartridge images were found.');
    await start();
  } catch (error) {
    setStatus(error.message, true);
  }
}

window.msxEmulator = {
  get machine() { return machine; },
  get running() { return running; },
  start,
  reset: start,
  pause: togglePause,
};

initialize();
