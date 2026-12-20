import http from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, 'public');
const port = Number(process.env.PORT || process.argv[2] || 8000);

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.rom': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

async function listImages(directory) {
  const entries = await readdir(path.join(root, directory), { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.rom'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(res, 405, 'Method not allowed');
      return;
    }
    if (url.pathname === '/api/files') {
      const [bios, roms] = await Promise.all([listImages('bios'), listImages('rom')]);
      send(res, 200, JSON.stringify({ bios, roms }), mime['.json']);
      return;
    }

    let filePath;
    if (url.pathname === '/' || url.pathname === '/index.html') {
      filePath = path.join(publicDir, 'index.html');
    } else if (/^\/(src|bios|rom)\//.test(url.pathname)) {
      filePath = path.resolve(root, `.${url.pathname}`);
    } else {
      filePath = path.resolve(publicDir, `.${url.pathname}`);
    }
    const allowedRoot = /^\/(src|bios|rom)\//.test(url.pathname) ? root : publicDir;
    if (filePath !== allowedRoot && !filePath.startsWith(`${allowedRoot}${path.sep}`)) {
      send(res, 403, 'Forbidden');
      return;
    }
    const data = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': mime[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') send(res, 404, 'Not found');
    else {
      console.error(error);
      send(res, 500, 'Server error');
    }
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`MSX1 emulator: http://127.0.0.1:${port}/`);
});
