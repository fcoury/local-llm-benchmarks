/*
JSMSX keyboard matrix, derived from Marcus Granado / Guillaume Marty's
jsMSX project (see JSMSX-README.md and LICENSE).  Remapped to use
KeyboardEvent.key so modern browsers do not depend on deprecated keyCode.
*/
'use strict';

(function (global) {
  var KEY_MAP = {
    // row 0
    '0': [0, 0], '1': [0, 1], '2': [0, 2], '3': [0, 3],
    '4': [0, 4], '5': [0, 5], '6': [0, 6], '7': [0, 7],
    // row 1
    '8': [1, 0], '9': [1, 1], '-': [1, 2], '^': [1, 3],
    '¥': [1, 4], '\\': [1, 4], '$': [1, 4], '@': [1, 5],
    '[': [1, 6], ';': [1, 7],
    // row 2
    ':': [2, 0], ')': [2, 1], ',': [2, 2], '.': [2, 3],
    '/': [2, 4], '_': [2, 5], 'a': [2, 6], 'b': [2, 7],
    // rows 3-5
    'c': [3, 0], 'd': [3, 1], 'e': [3, 2], 'f': [3, 3],
    'g': [3, 4], 'h': [3, 5], 'i': [3, 6], 'j': [3, 7],
    'k': [4, 0], 'l': [4, 1], 'm': [4, 2], 'n': [4, 3],
    'o': [4, 4], 'p': [4, 5], 'q': [4, 6], 'r': [4, 7],
    's': [5, 0], 't': [5, 1], 'u': [5, 2], 'v': [5, 3],
    'w': [5, 4], 'x': [5, 5], 'y': [5, 6], 'z': [5, 7],
    // row 6
    'Shift': [6, 0], 'Control': [6, 1], 'Alt': [6, 2],
    'CapsLock': [6, 3], 'F7': [6, 4], 'F1': [6, 5],
    'F2': [6, 6], 'F3': [6, 7],
    // row 7
    'F4': [7, 0], 'F5': [7, 1], 'Escape': [7, 2], 'Tab': [7, 3],
    'Pause': [7, 4], 'Backspace': [7, 5], 'F6': [7, 6],
    'Enter': [7, 7],
    // row 8
    ' ': [8, 0], 'Home': [8, 1], 'Insert': [8, 2], 'Delete': [8, 3],
    'ArrowLeft': [8, 4], 'ArrowUp': [8, 5], 'ArrowDown': [8, 6],
    'ArrowRight': [8, 7]
  };

  function lookup(evt) {
    var key = evt.key;
    if (!key) return null;
    if (key.length === 1) key = key.toLowerCase();
    var position = KEY_MAP[key];
    if (position) return position;
    // Legacy browsers / some layouts only expose a keyCode.
    return null;
  }

  function Keyboard() {
    this.state = new Array(9);
    this.clear();
  }

  Keyboard.prototype = {
    clear: function () {
      for (var i = 0; i < 9; i++) this.state[i] = 255;
    },

    set: function (evt, pressed) {
      var position = lookup(evt);
      if (!position) return false;
      var row = position[0];
      var bit = 1 << position[1];
      if (pressed) this.state[row] &= ~bit;
      else this.state[row] |= bit;
      if (evt.preventDefault) evt.preventDefault();
      return true;
    },

    keydown: function (evt) {
      return this.set(evt, true);
    },

    keyup: function (evt) {
      return this.set(evt, false);
    }
  };

  global.Keyboard = Keyboard;
})(typeof window !== 'undefined' ? window : globalThis);
