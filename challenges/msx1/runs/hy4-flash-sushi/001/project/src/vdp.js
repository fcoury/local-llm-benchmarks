/*
 * TMS9918A / TMS9928A video display processor.
 *
 * The register/base-address conventions follow the classic MSX VDP mapping
 * used by the original jsMSX project (see JSMSX-README.md and LICENSE).
 */
'use strict';

(function (global) {
  var WIDTH = 256;
  var HEIGHT = 192;

  // Standard TMS9918A 15-colour palette ( colour 0 is transparent/black ).
  var PALETTE = [
    [0, 0, 0],       // 0  transparent
    [0, 0, 0],       // 1  black
    [33, 200, 66],   // 2  medium green
    [94, 220, 120],  // 3  light green
    [84, 85, 237],   // 4  dark blue
    [125, 118, 252], // 5  light blue
    [212, 82, 77],   // 6  dark red
    [66, 208, 237],  // 7  cyan
    [252, 85, 84],   // 8  medium red
    [255, 121, 120], // 9  light red
    [212, 193, 0],   // 10 dark yellow
    [252, 231, 84],  // 11 light yellow
    [0, 174, 0],     // 12 dark green
    [201, 110, 209], // 13 magenta
    [184, 184, 184], // 14 grey
    [252, 252, 252]  // 15 white
  ];

  // Extract sprite bit `index` (counting from the left edge of the sprite).
  // 8x8 patterns occupy only the low byte; 16x16 patterns use both bytes.
  function spritePixel(bits, index, width) {
    return (bits & (1 << (width - 1 - index))) !== 0;
  }

  function TMS9918(ctx) {
    this.ctx = ctx;
    this.imageData = ctx.createImageData(WIDTH, HEIGHT);
    this.vram = new Uint8Array(0x4000);
    this.regs = new Uint8Array(8);
    this.pixels = new Uint8Array(WIDTH * HEIGHT);
    this.touched = new Uint8Array(WIDTH);
    this.status = 0;
    this.address = 0;
    this.lowByte = 0;
    this.addressLatch = false;
    this.readAhead = 0;
    this.frameCount = 0;
    this.reset();
  }

  TMS9918.prototype = {
    reset: function () {
      this.vram.fill(0);
      this.regs.fill(0);
      this.regs[1] = 0x80; // screen blanked until the BIOS sets it up
      this.status = 0;
      this.address = 0;
      this.lowByte = 0;
      this.addressLatch = false;
      this.readAhead = 0;
      this.frameCount = 0;
      this.pixels.fill(0);
      this.draw();
    },

    interruptEnabled: function () {
      return !!(this.regs[1] & 0x20);
    },

    // ---- CPU ports -------------------------------------------------------

    escrevePortaComandos: function (value) { // port 0x99
      value &= 0xff;
      if (!this.addressLatch) {
        this.lowByte = value;
        this.addressLatch = true;
        return;
      }
      this.addressLatch = false;
      var code = (value >> 6) & 3;
      var high = value & 0x3f;
      if (code === 0) {           // VRAM read
        this.address = (high << 8) | this.lowByte;
        this.readAhead = this.vram[this.address];
        this.address = (this.address + 1) & 0x3fff;
      } else if (code === 1) {    // VRAM write
        this.address = (high << 8) | this.lowByte;
      } else if (code === 2) {    // register write
        this.regs[value & 7] = this.lowByte;
      }
    },

    escrevePortaDados: function (value) { // port 0x98
      this.vram[this.address] = value & 0xff;
      this.address = (this.address + 1) & 0x3fff;
    },

    lePortaDados: function () { // port 0x98
      var result = this.readAhead;
      this.readAhead = this.vram[this.address];
      this.address = (this.address + 1) & 0x3fff;
      return result;
    },

    lePortaComandos: function () { // port 0x99 / status register
      var result = this.status | ((this.frameCount & 1) ? 0x80 : 0);
      this.status = 0;
      this.addressLatch = false;
      return result;
    },

    // ---- Rendering -------------------------------------------------------

    montaUsandoMemoria: function () {
      this.frameCount++;
      this.draw();
    },

    draw: function () {
      var r = this.regs;
      var pixels = this.pixels;
      var vram = this.vram;

      // TMS9918 R1 bit 6 is 1 while the display is enabled (0 blanks it).
      if (!(r[1] & 0x40)) {
        pixels.fill(r[7] & 0x0f);
      } else if (r[0] & 0x02) {
        // M1 in R0 selects screen 2 (graphics 2) when M2 in R1 is clear.
        this.drawGraphics2();
      } else if ((r[1] & 0x18) === 0x10) {
        this.drawText();
      } else if ((r[1] & 0x18) === 0x08) {
        this.drawMulticolor();
      } else {
        this.drawGraphics1();
      }

      this.drawSprites();

      var data = this.imageData.data;
      for (var i = 0, p = 0; i < pixels.length; i++, p += 4) {
        var c = PALETTE[pixels[i] & 0x0f];
        data[p] = c[0];
        data[p + 1] = c[1];
        data[p + 2] = c[2];
        data[p + 3] = 255;
      }
      this.ctx.putImageData(this.imageData, 0, 0);
    },

    drawText: function () {
      var vram = this.vram;
      var pixels = this.pixels;
      var nameBase = (this.regs[2] & 0x0f) << 10;
      var patternBase = (this.regs[4] & 0x07) << 11;
      var fg = (this.regs[7] >> 4) & 0x0f;
      var bg = this.regs[7] & 0x0f;
      var index = 0;
      for (var row = 0; row < 24; row++) {
        for (var col = 0; col < 40; col++) {
          var character = vram[nameBase + row * 40 + col];
          var pattern = patternBase + character * 8;
          for (var line = 0; line < 8; line++) {
            var bits = vram[pattern + line];
            var p = (row * 8 + line) * WIDTH + col * 6;
            for (var bit = 0; bit < 6; bit++) {
              pixels[p + bit] = (bits & (0x80 >> bit)) ? fg : bg;
            }
          }
          // The two trailing pixels of each 6-pixel cell keep the background.
          for (line = 0; line < 8; line++) {
            pixels[(row * 8 + line) * WIDTH + col * 6 + 6] = bg;
            pixels[(row * 8 + line) * WIDTH + col * 6 + 7] = bg;
            index++;
          }
        }
      }
    },

    drawGraphics1: function () {
      var vram = this.vram;
      var pixels = this.pixels;
      var nameBase = (this.regs[2] & 0x0f) << 10;
      var colorBase = this.regs[3] << 6;
      var patternBase = (this.regs[4] & 0x07) << 11;
      for (var tile = 0; tile < 768; tile++) {
        var name = vram[nameBase + tile];
        var pattern = patternBase + name * 8;
        var color = vram[colorBase + (name >> 3)];
        var fg = (color >> 4) & 0x0f;
        var bg = color & 0x0f;
        var x0 = (tile % 32) * 8;
        var y0 = Math.floor(tile / 32) * 8;
        for (var line = 0; line < 8; line++) {
          var bits = vram[pattern + line];
          var p = (y0 + line) * WIDTH + x0;
          for (var bit = 0; bit < 8; bit++) {
            pixels[p + bit] = (bits & (0x80 >> bit)) ? fg : bg;
          }
        }
      }
    },

    drawGraphics2: function () {
      var vram = this.vram;
      var pixels = this.pixels;
      var nameBase = (this.regs[2] & 0x0f) << 10;
      var colorBase = (this.regs[3] & 0x80) << 6;   // 0x0000 or 0x2000
      var patternBase = (this.regs[4] & 0x04) << 11; // 0x0000 or 0x2000
      for (var tile = 0; tile < 768; tile++) {
        var name = vram[nameBase + tile];
        var bank = Math.floor(tile / 256);
        var pattern = patternBase + bank * 0x800 + name * 8;
        var color = vram[colorBase + bank * 0x800 + name * 8];
        var fg = (color >> 4) & 0x0f;
        var bg = color & 0x0f;
        var x0 = (tile % 32) * 8;
        var y0 = Math.floor(tile / 32) * 8;
        for (var line = 0; line < 8; line++) {
          var bits = vram[pattern + line];
          var c = vram[colorBase + bank * 0x800 + name * 8 + line];
          var lineFg = (c >> 4) & 0x0f;
          var lineBg = c & 0x0f;
          var p = (y0 + line) * WIDTH + x0;
          for (var bit = 0; bit < 8; bit++) {
            pixels[p + bit] = (bits & (0x80 >> bit)) ? lineFg : lineBg;
          }
        }
      }
    },

    drawMulticolor: function () {
      var vram = this.vram;
      var pixels = this.pixels;
      var nameBase = (this.regs[2] & 0x0f) << 10;
      var patternBase = (this.regs[4] & 0x07) << 11;
      var colorBase = this.regs[3] << 6;
      for (var tile = 0; tile < 768; tile++) {
        var name = vram[nameBase + tile];
        var pattern = patternBase + name * 8;
        var color = vram[colorBase + (name >> 3)];
        var x0 = (tile % 32) * 8;
        var y0 = Math.floor(tile / 32) * 8;
        for (var line = 0; line < 8; line += 4) {
          var bits = vram[pattern + (line >> 2)];
          for (var pair = 0; pair < 4; pair++) {
            var value = (bits >> (6 - pair * 2)) & 3;
            var paletteColor = (color >> ((3 - value) * 2)) & 0x0f;
            for (var dy = 0; dy < 4; dy++) {
              var p = (y0 + line + dy) * WIDTH + x0 + pair * 4;
              pixels[p] = paletteColor;
              pixels[p + 1] = paletteColor;
              pixels[p + 2] = paletteColor;
              pixels[p + 3] = paletteColor;
            }
          }
        }
      }
    },

    drawSprites: function () {
      var r = this.regs;
      var vram = this.vram;
      var pixels = this.pixels;
      var attr = (r[5] & 0x7f) << 7;
      var patternBase = (r[6] & 0x07) << 11;
      // TMS9918 R1 bit 1 selects 16x16 sprites; bit 0 doubles either size.
      var big = !!(r[1] & 0x02);
      var magnify = !!(r[1] & 0x01);
      var size = (big ? 16 : 8) << (magnify ? 1 : 0);
      var scale = magnify ? 2 : 1;
      var touched = this.touched;
      var spriteCount = new Uint8Array(HEIGHT);

      var patternBits = big ? 16 : 8;

      for (var y = 0; y < HEIGHT; y++) {
        touched.fill(0);
        var visible = [];
        var count = 0;
        var fifth = -1;

        // The VDP checks sprites from 0 upwards and stops after four on a
        // scanline.  Lower sprite numbers have priority when drawn.
        for (var s = 0; s < 32; s++) {
          var a = attr + s * 4;
          var sy = vram[a];
          if (sy === 0xd0) break; // terminator
          // Y values 225..255 place the sprite just above the screen.
          var top = (sy > 0xe0 ? sy - 256 : sy) + 1;
          if (y < top || y >= top + size) continue;

          if (count >= 4) {
            if (fifth < 0) fifth = s;
            continue;
          }
          count++;
          visible.push({ index: s, top: top });
        }
        if (fifth >= 0) {
          this.status = (this.status & 0xc0) | (fifth & 0x1f) | 0x40;
        }
        spriteCount[y] = count;

        // Draw high indices first so that lower-numbered sprites end up on
        // top, matching the TMS9918 priority rule.
        for (var i = visible.length - 1; i >= 0; i--) {
          var sprite = visible[i];
          var sa = attr + sprite.index * 4;
          var name = vram[sa + 2];
          var colorByte = vram[sa + 3];
          var color = colorByte & 0x0f;
          var row = Math.floor((y - sprite.top) / scale);
          var bits = 0;
          if (big) {
            // Four 8x8 patterns per 16x16 sprite.  The VDP reads them as
            // top-left=P0, top-right=P2, bottom-left=P1, bottom-right=P3.
            var base = (name & 0xfc) * 8;
            var half = row >> 3;
            var line = row & 7;
            var left = vram[patternBase + base + (half ? 8 : 0) + line];
            var right = vram[patternBase + base + (half ? 24 : 16) + line];
            bits = (left << 8) | right; // upper byte = left half
          } else {
            bits = vram[patternBase + name * 8 + row];
          }

          var x = vram[sa + 1];
          if (colorByte & 0x80) x -= 32;
          for (var pBit = 0; pBit < patternBits; pBit++) {
            if (!spritePixel(bits, pBit, patternBits)) continue;
            var px = x + pBit * scale;
            for (var sx = 0; sx < scale; sx++) {
              var xx = px + sx;
              if (xx < 0 || xx >= WIDTH) continue;
              if (touched[xx]) this.status |= 0x20; // sprite collision
              touched[xx] = 1;
              // Color 0 is transparent for sprites, but still participates
              // in collision and fifth-sprite checks.
              if (color !== 0) pixels[y * WIDTH + xx] = color;
            }
          }
        }
      }
    }
  };

  global.TMS9918 = TMS9918;
})(typeof window !== 'undefined' ? window : globalThis);
