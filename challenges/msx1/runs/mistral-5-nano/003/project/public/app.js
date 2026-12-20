import { MSXMachine, SCREEN_WIDTH, SCREEN_HEIGHT } from '/src/machine.js';
import { Cartridge } from '/src/cartridge.js';

const biosSelect = document.querySelector('#bios');
const romSelect = document.querySelector('#rom');
const loadButton = document.querySelector('#load');
const pauseButton = document.querySelector('#pause');
const canvas = document.querySelector('#screen');
const status = document.querySelector('#status');
const context = canvas.getContext('2d', { alpha: false });

const keyNames = {
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Esc: 'Escape', Return: 'Enter', Spacebar: 'Space', Ctrl: 'Control',
};

let machine = null;
let paused = false;
let bootGeneration = 0;
let frameCount = 0;
let lastFrameTime = performance.now();
let fps = 0;

function showStatus(message, error = false) {
  status.textContent = message;
  status.classList.toggle('error', error);
}

async function fetchImage(kind, name) {
  const response = await fetch(`/${kind}/${encodeURIComponent(name)}`);
  if (!response.ok) throw new Error(`Could not read ${kind}/${name}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function fillSelectors(files) {
  const biosValue = biosSelect.value || 'cbios_msx1.rom';
  const romValue = romSelect.value;
  biosSelect.replaceChildren(...files.bios.map((name) => new Option(name, name)));
  romSelect.replaceChildren(new Option('BIOS only', ''), ...files.roms.map((name) => new Option(name, name)));
  biosSelect.value = files.bios.includes(biosValue) ? biosValue : files.bios[0] || '';
  romSelect.value = files.roms.includes(romValue) ? romValue : '';
}

async function boot() {
  const generation = ++bootGeneration;
  const biosName = biosSelect.value;
  const romName = romSelect.value;
  if (!biosName) {
    showStatus('No BIOS image found in bios/.', true);
    return;
  }
  loadButton.disabled = true;
  showStatus(`Loading ${biosName}${romName ? ` + ${romName}` : ''}…`);
  try {
    const [bios, rom] = await Promise.all([
      fetchImage('bios', biosName),
      romName ? fetchImage('rom', romName) : Promise.resolve(null),
    ]);
    if (generation !== bootGeneration) return;
    const cartridge = rom ? new Cartridge(rom, romName) : null;
    machine = new MSXMachine({ bios, cartridge });
    frameCount = 0;
    paused = false;
    pauseButton.textContent = 'Pause';
    canvas.focus();
    showStatus(`Running ${biosName}${romName ? ` + ${romName}` : ''}`);
  } catch (error) {
    machine = null;
    showStatus(error.message, true);
  } finally {
    if (generation === bootGeneration) loadButton.disabled = false;
  }
}

function drawFrame(pixels) {
  if (!pixels) return;
  context.putImageData(new ImageData(pixels, SCREEN_WIDTH, SCREEN_HEIGHT), 0, 0);
}

function animationFrame(now) {
  if (machine && !paused) {
    try {
      const pixels = machine.runFrame();
      drawFrame(pixels);
      frameCount++;
      if (now - lastFrameTime >= 1000) {
        fps = Math.round((frameCount * 1000) / (now - lastFrameTime));
        frameCount = 0;
        lastFrameTime = now;
      }
      const state = machine.getState();
      showStatus(`${biosSelect.value}${romSelect.value ? ` + ${romSelect.value}` : ''}  |  PC ${state.pc.toString(16).padStart(4, '0')}  |  VDP mode ${state.vdp.mode}  |  ${fps} fps`);
    } catch (error) {
      paused = true;
      pauseButton.textContent = 'Resume';
      showStatus(`Emulator stopped: ${error.stack || error.message}`, true);
      console.error(error);
    }
  }
  requestAnimationFrame(animationFrame);
}

function keyName(event) {
  return keyNames[event.key] || event.key;
}

window.addEventListener('keydown', (event) => {
  if (!machine || event.ctrlKey && event.key !== 'Control') return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(event.key)) event.preventDefault();
  machine.key(keyName(event), true);
});
window.addEventListener('keyup', (event) => {
  if (machine) machine.key(keyName(event), false);
});
window.addEventListener('blur', () => machine?.keyboard.clear());

loadButton.addEventListener('click', boot);
pauseButton.addEventListener('click', () => {
  paused = !paused;
  pauseButton.textContent = paused ? 'Resume' : 'Pause';
  if (!paused) canvas.focus();
});
canvas.addEventListener('click', () => canvas.focus());
canvas.tabIndex = 0;

async function start() {
  try {
    const response = await fetch('/api/files');
    if (!response.ok) throw new Error(`File list: HTTP ${response.status}`);
    const files = await response.json();
    fillSelectors(files);
    const params = new URLSearchParams(location.search);
    if (params.has('bios') && files.bios.includes(params.get('bios'))) biosSelect.value = params.get('bios');
    if (params.has('rom') && files.roms.includes(params.get('rom'))) romSelect.value = params.get('rom');
    await boot();
  } catch (error) {
    showStatus(error.message, true);
  }
  requestAnimationFrame(animationFrame);
}

window.__msx = {
  get machine() { return machine; },
  get paused() { return paused; },
  get fps() { return fps; },
  boot,
  key(key, down) { machine?.key(key, down); },
  frame() { return machine?.runFrame() || null; },
};

start();
