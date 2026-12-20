// Simple test to verify emulator components
import { MSXEmulator } from './msx.js';
import { Z80 } from './z80.js';
import { VDP } from './vdp.js';
import { Memory } from './memory.js';

console.log('Testing MSX1 Emulator components...\n');

// Test Z80 CPU
try {
    const z80 = new Z80();
    console.log('✓ Z80 CPU created');
    console.log(`  - Program counter: 0x${z80.getPC().toString(16)}`);
    console.log(`  - Stack pointer: 0x${z80.getSP().toString(16)}`);
} catch (e) {
    console.log('✗ Z80 CPU error:', e.message);
}

// Test VDP
try {
    const vdp = new VDP();
    console.log('✓ VDP created');
    console.log(`  - Screen size: ${vdp.width}x${vdp.height}`);
    console.log(`  - VRAM size: ${vdp.vram.length}`);
} catch (e) {
    console.log('✗ VDP error:', e.message);
}

// Test Memory
try {
    const memory = new Memory();
    console.log('✓ Memory created');
    console.log(`  - BIOS size: ${memory.bios.length} bytes`);
    console.log(`  - ROM size: ${memory.rom.length} bytes`);
    console.log(`  - RAM size: ${memory.ramBanks ? memory.ramBanks.length * 16384 : 0} bytes`);
} catch (e) {
    console.log('✗ Memory error:', e.message);
}

// Test MSX system creation
try {
    // Mock canvas for Node.js environment
    const canvas = { 
        getContext: () => ({
            createImageData: () => ({ data: new Uint8ClampedArray(256 * 192 * 4) }),
            fillRect: () => {},
            drawImage: () => {}
        })
    };
    const msx = new MSXEmulator(canvas);
    console.log('✓ MSX system created');
    console.log(`  - BIOS loaded: ${msx.biosUsed ? 'Yes' : 'No'}`);
    console.log(`  - ROM loaded: ${msx.romUsed ? 'Yes' : 'No'}`);
} catch (e) {
    console.log('✗ MSX system error:', e.message);
}

console.log('\n=== Component test completed ===');