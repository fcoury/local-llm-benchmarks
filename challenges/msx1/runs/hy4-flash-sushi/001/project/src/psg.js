/* AY-3-8910 / YM2149 programmable sound generator with Web Audio output. */
'use strict';

(function (global) {
  function AY38910() {
    this.regs = new Uint8Array(16);
    this.regs[7] = 0xff; // all channels muted until a game configures them
    this.address = 0;
    this.toneCounter = [0, 0, 0];
    this.toneState = [0, 0, 0];
    this.noiseCounter = 0;
    this.noiseState = 0;
    this.lfsr = 1;
    this.envelopeCounter = 0;
    this.envelopeStep = 0;
    this.context = null;
    this.node = null;
    this.gain = null;
    this.sampleRate = 44100;
    this.volume = 0.25;
    this.enabled = true;
  }

  AY38910.prototype = {
    escrevePortaEndereco: function (value) {
      this.address = value & 0x0f;
    },

    escrevePortaDados: function (value) {
      this.regs[this.address] = value & 0xff;
    },

    lePortaDados: function () {
      if (this.address === 14 || this.address === 15) return 0xff;
      return this.regs[this.address];
    },

    reset: function () {
      this.regs.fill(0);
      this.regs[7] = 0xff;
      this.address = 0;
      this.toneCounter = [0, 0, 0];
      this.toneState = [0, 0, 0];
      this.noiseCounter = 0;
      this.lfsr = 1;
      this.envelopeCounter = 0;
      this.envelopeStep = 0;
    },

    /** Must be called from a user gesture (browsers block audio otherwise). */
    start: function () {
      if (this.context) {
        if (this.context.state === 'suspended') this.context.resume();
        return;
      }
      var AudioContextClass = global.AudioContext || global.webkitAudioContext;
      if (!AudioContextClass) return;
      this.context = new AudioContextClass();
      this.sampleRate = this.context.sampleRate || 44100;
      if (this.context.state === 'suspended') this.context.resume();
      this.gain = this.context.createGain();
      this.gain.gain.value = this.enabled ? this.volume : 0;
      this.gain.connect(this.context.destination);

      var self = this;
      // 1 input channel is more widely supported than 0 (Safari/Firefox).
      this.node = this.context.createScriptProcessor(4096, 1, 1);
      this.node.onaudioprocess = function (event) {
        var out = event.outputBuffer.getChannelData(0);
        for (var i = 0; i < out.length; i++) out[i] = self.nextSample();
      };
      this.node.connect(this.gain);
    },

    setVolume: function (value) {
      this.volume = value;
      if (this.gain) this.gain.gain.value = this.enabled ? value : 0;
    },

    setEnabled: function (enabled) {
      this.enabled = enabled;
      if (this.gain) this.gain.gain.value = enabled ? this.volume : 0;
    },

    envelopeVolume: function () {
      var shape = this.regs[13] & 0x0f;
      var step = this.envelopeStep & 31;
      var value;
      if (shape <= 3) {
        value = step < 16 ? 15 - step : 0;      // decay
      } else if (shape <= 7) {
        value = step < 16 ? step : 0;           // attack / decay
      } else if (shape === 8) {
        value = 15 - step;                      // sawtooth down
      } else if (shape === 9) {
        value = step < 16 ? step : 31 - step;   // triangle
      } else if (shape === 10) {
        value = 15 - Math.floor(step / 2);      // slow decay
      } else if (shape === 11) {
        value = Math.floor(step / 2);           // slow attack
      } else if (shape === 12) {
        value = (step & 16) ? step & 15 : 15 - (step & 15);
      } else {
        value = (step & 16) ? 15 : 0;
      }
      return value & 0x0f;
    },

    nextSample: function () {
      var r = this.regs;
      var i;
      // The AY runs at 1.75 MHz; tone toggles every 8*N cycles. Convert that
      // to counter increments per audio sample (about 5 at 44.1 kHz).
      var clockStep = 8 * this.sampleRate / 1750000;

      // Noise LFSR, clocked by register 6.
      var noisePeriod = Math.max(1, r[6]);
      this.noiseCounter += clockStep;
      while (this.noiseCounter >= noisePeriod) {
        this.noiseCounter -= noisePeriod;
        var bit = ((this.lfsr & 1) ^ ((this.lfsr >> 1) & 1)) ? 1 : 0;
        this.lfsr = (this.lfsr >> 1) | (bit << 16);
        this.noiseState = this.lfsr & 1;
      }

      // Envelope generator (steps at half the tone clock).
      var envPeriod = Math.max(1, r[11] | (r[12] << 8));
      this.envelopeCounter += clockStep / 2;
      while (this.envelopeCounter >= envPeriod) {
        this.envelopeCounter -= envPeriod;
        this.envelopeStep = (this.envelopeStep + 1) & 31;
      }
      var envVolume = this.envelopeVolume();

      var mixer = r[7];
      var sum = 0;
      for (i = 0; i < 3; i++) {
        var period = Math.max(1, r[i * 2] | (r[i * 2 + 1] << 8));
        this.toneCounter[i] += clockStep;
        while (this.toneCounter[i] >= period) {
          this.toneCounter[i] -= period;
          this.toneState[i] ^= 1;
        }
        var tone = (mixer & (1 << i)) ? 1 : this.toneState[i];
        var noise = (mixer & (1 << (3 + i))) ? 1 : this.noiseState;
        if (!tone || !noise) continue;

        var ampReg = r[8 + i];
        var level = (ampReg & 0x10) ? envVolume : (ampReg & 0x0f);
        sum += level;
      }

      return (sum / 45) * (this.noiseState ? 1 : -1);
    }
  };

  global.AY38910 = AY38910;
})(typeof window !== 'undefined' ? window : globalThis);
