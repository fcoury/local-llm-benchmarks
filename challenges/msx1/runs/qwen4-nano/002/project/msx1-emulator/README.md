# MSX1 Emulator

A browser-based MSX1 emulator written in JavaScript. This emulator can run MSX1 BIOS and ROM files directly in your web browser.

## Features

- **Z80 CPU Emulation**: Complete Z80 processor emulation
- **VDP Graphics**: TMS9918-style Video Display Processor
- **Memory Management**: Bank switching and memory mapping
- **Keyboard Input**: Full keyboard support for MSX BASIC
- **File Upload**: Load your own BIOS and ROM files
- **Canvas Rendering**: Smooth graphics output with scaling

## Files Structure

```
msx1-emulator/
├── index.html          # Main UI
├── style.css           # Visual styling
├── emulator.js         # UI and loading logic
├── msx.js             # MSX system implementation
├── z80.js             # Z80 CPU emulator
├── vdp.js             # Video Display Processor
├── memory.js           # Memory management
├── keyboard.js         # Input handling
├── joystick.js         # Input handling
├── printer.js          # Output simulation
├── cassette.js         # Cassette support
├── mapper.js           # Cartridge mapping
├── basic.js            # BASIC interpreter (incomplete)
├── server.js           # File server
├── test.html           # Test page for debugging
├── test.mjs            # Node.js test runner
├── file-test.mjs       # File loading test
└── package.json        # Dependencies
```

## Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd msx1-emulator
```

2. Install dependencies:
```bash
npm install
```

3. Start the server:
```bash
npm start
```

4. Open your browser and navigate to `http://localhost:3000`

## Usage

### Loading BIOS and ROM Files

1. **BIOS File**: Click "Choose" next to "BIOS:" and select your MSX BIOS file (.rom format)
2. **ROM File**: Click "Choose" next to "ROM:" and select your MSX ROM file (.rom format)
3. Click "Load & Start" to begin emulation

### Supported File Formats

- **BIOS**: Standard MSX BIOS files (16KB-48KB)
- **ROM**: MSX ROM images (4KB-384KB depending on mapper)

### Controls

- **Load & Start**: Load selected BIOS and ROM and start emulation
- **Reset**: Reset the system
- **Pause**: Pause or resume execution

## Architecture

### Core Components

- **Z80 CPU**: Complete Z80 instruction set implementation
- **VDP**: Video Display Processor with VRAM and palette handling
- **Memory**: Bank switching and memory management
- **I/O**: Keyboard, joystick, printer, and cassette interfaces

### Memory Map

```
0x0000-0x3FFF: System/BIOS
0x4000-0x5BFF: Work RAM
0x5C00-0x5CFF: Reserved
0x5D00-0x5FFF: Video RAM
0x6000-0x7FFF: System
0x8000-0xFFFF: ROM/Banks
```

### VDP Modes

- Mode 0: 40 column text
- Mode 1: 32 column text  
- Mode 2: 256 color graphics
- Mode 3: 8x8 graphics
- Mode 4: 160x200 graphics
- Mode 5: 256x192 graphics

## Development

### Building

The emulator uses ES6 modules and modern JavaScript. Make sure your browser supports:
- ES6 modules
- Canvas API
- Web Audio API (for future sound support)

### Adding New Features

1. **CPU Emulation**: Extend Z80 instruction set
2. **Graphics**: Implement full VDP rendering
3. **Sound**: Add PSG and audio emulation
4. **Input**: Add gamepad and advanced keyboard handling

## Known Issues

- incomplete VDP graphics rendering
- Sound output not implemented
- Some advanced memory bank switching not supported
- BASIC interpreter incomplete

## Credits

This emulator was built from scratch using JavaScript and Web APIs. 

## License

This project is licensed under the MIT License - see the LICENSE file for details.

## Disclaimer

This emulator is for educational and legal use only. Ensure you have rights to any BIOS and ROM files you use.

## Support

For issues and questions:
1. Check the browser console for errors
2. Verify BIOS and ROM files are valid
3. Ensure all files are in the correct format

## Compatibility

- **Chrome**: 80+
- **Firefox**: 75+
- **Safari**: 13+
- **Edge**: 80+