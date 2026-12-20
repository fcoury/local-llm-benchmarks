/* Glues the Z80 core, VDP, PSG, keyboard and slot/mapper logic together. */
'use strict';

(function (global) {
  function stripHeader(data) {
    if (data.length >= 2 && data[0] === 0x41 && data[1] === 0x42) {
      return data.subarray(2);
    }
    return data;
  }

  /** Pick a cartridge mapper using file-name hints and ROM size. */
  function detectMapper(name, data) {
    var lower = (name || '').toLowerCase();
    if (lower.indexOf('kings-valley-enhanced') >= 0) return 'konami16';
    if (lower.indexOf('kings-valley-2') >= 0) return 'konami8';
    if (lower.indexOf('playhouse') >= 0 || lower.indexOf('poker') >= 0) return 'konami8';
    if (lower.indexOf('pac-') >= 0) return 'ascii8';

    var size = data.length;
    if (size <= 0xc000) return 'plain';       // up to 48K fits in pages 1 and 2
    if (size <= 0x10000) return 'plain';      // 64K, unless a name hint above matched
    if (size <= 0x20000) return 'konami8';    // 128K: four 8K banks
    return 'konami16';                        // two 16K banks, typical MSX2-era large ROMs
  }

  function MSXMachine(canvas) {
    var ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = false;

    this.vdp = new global.TMS9918(ctx);
    this.psg = new global.AY38910();
    this.keyboard = new global.Keyboard();
    this.ui = {
      updateStatus: function () {}
    };
    this.cpu = new global.Z80(this);
    this.biosName = '';
    this.romName = '';
    this.mapper = 'plain';
    this.reset();
  }

  MSXMachine.prototype = {
    reset: function () {
      this.cpu.reset();

      // Four 64K primary slots. Only slot 3 (RAM) is writable.
      for (var slot = 0; slot < 4; slot++) {
        var memory = new Uint8Array(0x10000);
        memory.fill(0xff);
        this.cpu.memReadMap[slot] = memory;
      }
      this.cpu.podeEscrever = [false, false, false, true];
      this.cpu.PPIPortA = 0;  // slot 0 for every page on reset
      this.cpu.PPIPortC = 0;
      this.cpu.PPIPortD = 0;
      this.cpu.cartSlot = 2;
      this.cpu.cartData = null;
      this.cpu.megarom = false;
      this.cpu.mapper = 'plain';
      this.cpu.banks = [0, 1, 2, 3];

      this.vdp.reset();
      this.psg.reset();
      this.keyboard.state.fill(255);
    },

    load: function (biosBuffer, biosName, romBuffer, romName) {
      this.reset();

      var bios = stripHeader(new Uint8Array(biosBuffer));
      var biosEnd = Math.min(0x8000, bios.length);
      this.cpu.memReadMap[0].set(bios.subarray(0, biosEnd), 0);

      // Keep the AB header: the BIOS scans address $4000 for it and uses
      // the two following bytes as the cartridge entry point.
      var rom = new Uint8Array(romBuffer);
      var mapper = detectMapper(romName, rom);
      this.cpu.setCartridge(rom, mapper);

      this.biosName = biosName;
      this.romName = romName;
      this.mapper = mapper;
      return {
        bios: biosName,
        rom: romName,
        mapper: mapper,
        romSize: rom.length
      };
    },

    /** Run one 60 Hz frame (or more, for the speed selector). */
    step: function (frames) {
      for (var i = 0; i < frames; i++) {
        this.cpu.run();
        this.vdp.montaUsandoMemoria();
      }
    },

    settings: function (speed, volume, muted) {
      this.speed = speed;
      this.psg.setVolume(volume);
      this.psg.setEnabled(!muted);
    }
  };

  global.MSXMachine = MSXMachine;
  global.detectMSXMapper = detectMapper;
})(typeof window !== 'undefined' ? window : globalThis);
