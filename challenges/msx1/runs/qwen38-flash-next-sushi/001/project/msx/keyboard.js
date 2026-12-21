// MSX keyboard matrix (12 rows x 8 columns, active low) plus the mapping from
// PC key codes to matrix positions. Row 0-11 layout follows the MSX standard.

export const ROWS = 12;

// Physical-key (`event.code`) -> [row, bit]. Using event.code keeps the layout
// roughly position-based, which matches how MSX keyboards are labelled.
const KEYMAP = {
  Digit1: [0, 1], Digit2: [0, 2], Digit3: [0, 3], Digit4: [0, 4], Digit5: [0, 5],
  Digit6: [0, 6], Digit7: [0, 7], Digit8: [1, 0], Digit9: [1, 1], Digit0: [0, 0],
  Minus: [1, 2], Equal: [1, 3], Backslash: [1, 4], BracketLeft: [1, 5],
  BracketRight: [1, 6], Semicolon: [1, 7],
  Quote: [2, 0], Backquote: [2, 1], Comma: [2, 2], Period: [2, 3], Slash: [2, 4],
  IntlBackslash: [2, 5], KeyA: [2, 6], KeyB: [2, 7],
  KeyC: [3, 0], KeyD: [3, 1], KeyE: [3, 2], KeyF: [3, 3], KeyG: [3, 4],
  KeyH: [3, 5], KeyI: [3, 6], KeyJ: [3, 7],
  KeyK: [4, 0], KeyL: [4, 1], KeyM: [4, 2], KeyN: [4, 3], KeyO: [4, 4],
  KeyP: [4, 5], KeyQ: [4, 6], KeyR: [4, 7],
  KeyS: [5, 0], KeyT: [5, 1], KeyU: [5, 2], KeyV: [5, 3], KeyW: [5, 4],
  KeyX: [5, 5], KeyY: [5, 6], KeyZ: [5, 7],
  ShiftLeft: [6, 0], ShiftRight: [6, 0], ControlLeft: [6, 1], ControlRight: [6, 1],
  AltLeft: [6, 2], CapsLock: [6, 3], AltRight: [6, 4], OSLeft: [6, 4],
  F1: [6, 5], F2: [6, 6], F3: [6, 7],
  F4: [7, 0], F5: [7, 1], Escape: [7, 2], Tab: [7, 3], F8: [7, 4],
  Backspace: [7, 5], F7: [7, 6], Enter: [7, 7], NumpadEnter: [7, 7],
  Space: [8, 0], Home: [8, 1], Insert: [8, 2], Delete: [8, 3],
  ArrowLeft: [8, 4], ArrowUp: [8, 5], ArrowDown: [8, 6], ArrowRight: [8, 7],
  NumpadMultiply: [9, 0], NumpadAdd: [9, 1], NumpadSubtract: [10, 2],
  Numpad0: [9, 3], Numpad1: [9, 4], Numpad2: [9, 5], Numpad3: [9, 6], Numpad4: [9, 7],
  Numpad5: [10, 0], Numpad6: [10, 1], Numpad7: [10, 2], Numpad8: [10, 3], Numpad9: [10, 4],
};

export class Keyboard {
  constructor() {
    this.clear();
    this.capsLedHandler = null;
  }

  clear() {
    this.matrix = [];
    for (let r = 0; r < ROWS; r++) this.matrix.push(0xff);
  }

  /** raw matrix access used by the machine */
  readRow(row) {
    return row < ROWS ? this.matrix[row] : 0xff;
  }

  setKey(row, bit, down) {
    if (row >= ROWS || bit > 7) return;
    if (down) this.matrix[row] &= ~(1 << bit);
    else this.matrix[row] |= 1 << bit;
  }

  press(code) { const p = KEYMAP[code]; if (p) this.setKey(p[0], p[1], true); return !!p; }
  release(code) { const p = KEYMAP[code]; if (p) this.setKey(p[0], p[1], false); return !!p; }

  /** [row, bit, needsShift] for a character, or null when unrepresentable. */
  encodeChar(ch) {
    const shifted = SHIFT_LOOKUP[ch];
    if (shifted && KEYMAP[shifted]) return [KEYMAP[shifted][0], KEYMAP[shifted][1], true];
    const code = CODE_TO_CHAR[ch] ?? CODE_TO_CHAR[ch.toLowerCase()];
    if (code && KEYMAP[code]) return [KEYMAP[code][0], KEYMAP[code][1], false];
    return null;
  }
}

const CODE_TO_CHAR = {
  Digit0: '0', Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4', Digit5: '5',
  Digit6: '6', Digit7: '7', Digit8: '8', Digit9: '9',
  KeyA: 'a', KeyB: 'b', KeyC: 'c', KeyD: 'd', KeyE: 'e', KeyF: 'f', KeyG: 'g',
  KeyH: 'h', KeyI: 'i', KeyJ: 'j', KeyK: 'k', KeyL: 'l', KeyM: 'm', KeyN: 'n',
  KeyO: 'o', KeyP: 'p', KeyQ: 'q', KeyR: 'r', KeyS: 's', KeyT: 't', KeyU: 'u',
  KeyV: 'v', KeyW: 'w', KeyX: 'x', KeyY: 'y', KeyZ: 'z',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';',
  Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`',
  Space: ' ', Enter: '\r', Backspace: '\b', Tab: '\t', Escape: '\x1b',
};

const CODE_TO_SHIFTED = {
  Digit0: ')', Digit1: '!', Digit2: '"', Digit3: '#', Digit4: '$', Digit5: '%',
  Digit6: '&', Digit7: "'", Digit8: '(', Digit9: '(',
  KeyA: 'A', KeyB: 'B', KeyC: 'C', KeyD: 'D', KeyE: 'E', KeyF: 'F', KeyG: 'G',
  KeyH: 'H', KeyI: 'I', KeyJ: 'J', KeyK: 'K', KeyL: 'L', KeyM: 'M', KeyN: 'N',
  KeyO: 'O', KeyP: 'P', KeyQ: 'Q', KeyR: 'R', KeyS: 'S', KeyT: 'T', KeyU: 'U',
  KeyV: 'V', KeyW: 'W', KeyX: 'X', KeyY: 'Y', KeyZ: 'Z',
  Minus: '=', Equal: '+', BracketLeft: '{', BracketRight: '}', Semicolon: ':',
  Quote: ':', Comma: '<', Period: '>', Slash: '?', Backslash: '|', Backquote: '~',
};

// Reverse index for encodeChar
const SHIFT_LOOKUP = {};
for (const [code, ch] of Object.entries(CODE_TO_SHIFTED)) SHIFT_LOOKUP[ch] = code;

Keyboard.prototype.encodeChar = function (ch) {
  const code = CODE_TO_CHAR[ch] ?? CODE_TO_CHAR[ch.toLowerCase()];
  if (code && KEYMAP[code]) {
    const needsShift = CODE_TO_CHAR[ch] === ch && ch !== ch.toLowerCase();
    return [KEYMAP[code][0], KEYMAP[code][1], needsShift || (SHIFT_LOOKUP[ch] !== undefined && ch !== CODE_TO_CHAR[ch])];
  }
  const sc = SHIFT_LOOKUP[ch];
  if (sc && KEYMAP[sc]) return [KEYMAP[sc][0], KEYMAP[sc][1], true];
  return null;
};
