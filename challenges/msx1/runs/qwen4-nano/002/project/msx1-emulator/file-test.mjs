// Test emulator with real BIOS and ROM files
import { MSXEmulator } from './msx.js';
import fs from 'fs';
import path from 'path';

console.log('Testing MSX1 Emulator with real files...\n');

// Test BIOS loading
try {
    const biosPath = '../bios/cbios_msx1.rom';
    const biosData = fs.readFileSync(biosPath);
    console.log(`✓ BIOS file loaded: ${biosPath} (${biosData.length} bytes)`);
} catch (e) {
    console.log('✗ BIOS file error:', e.message);
}

// Test ROM loading
try {
    const romPath = '../rom/blockbuster.rom';
    const romData = fs.readFileSync(romPath);
    console.log(`✓ ROM file loaded: ${romPath} (${romData.length} bytes)`);
} catch (e) {
    console.log('✗ ROM file error:', e.message);
}

// Test emulator creation
try {
    const canvas = { 
        getContext: () => ({
            createImageData: () => ({ data: new Uint8ClampedArray(256 * 192 * 4) }),
            fillRect: () => {},
            drawImage: () => {}
        })
    };
    const msx = new MSXEmulator(canvas);
    console.log('✓ MSX system created');
    
    // Test BIOS loading
    const biosData = fs.readFileSync('../bios/cbios_msx1.rom');
    msx.setBIOS(new Uint8Array(biosData));
    console.log('✓ BIOS loaded to system');
    
    // Test ROM loading
    const romData = fs.readFileSync('../rom/blockbuster.rom');
    msx.setROM(new Uint8Array(romData));
    console.log('✓ ROM loaded to system');
    
    console.log('✓ All components loaded successfully');
    
} catch (e) {
    console.log('✗ System error:', e.message);
    console.log('Stack:', e.stack);
}

console.log('\n=== File test completed ===');