const express = require('express');
const path = require('path');
const fs = require('fs');
const app = express();
const port = process.env.PORT || 3000;

// Serve static files
app.use(express.static('.'));

// API endpoints for file listing
app.get('/api/bios', (req, res) => {
    try {
        const biosDir = path.join(__dirname, '..', 'bios');
        const files = fs.readdirSync(biosDir)
            .filter(file => file.toLowerCase().endsWith('.rom'))
            .map(file => `bios/${file}`);
        res.json(files);
    } catch (error) {
        res.status(500).json({ error: 'Failed to list BIOS files' });
    }
});

app.get('/api/roms', (req, res) => {
    try {
        const romDir = path.join(__dirname, '..', 'rom');
        const files = fs.readdirSync(romDir)
            .filter(file => file.toLowerCase().endsWith('.rom'))
            .map(file => `rom/${file}`);
        res.json(files);
    } catch (error) {
        res.status(500).json({ error: 'Failed to list ROM files' });
    }
});

// Serve BIOS and ROM files
app.get('/bios/:file', (req, res) => {
    const file = path.join(__dirname, '..', 'bios', req.params.file);
    res.sendFile(file);
});

app.get('/rom/:file', (req, res) => {
    const file = path.join(__dirname, '..', 'rom', req.params.file);
    res.sendFile(file);
});

app.listen(port, () => {
    console.log(`MSX1 Emulator server running at http://localhost:${port}`);
});