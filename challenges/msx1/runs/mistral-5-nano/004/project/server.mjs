import http from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const SRC = path.join(ROOT, 'src');
const BIOS = path.join(ROOT, 'bios');
const ROM = path.join(ROOT, 'rom');

const CONTENT_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function inside(base, relative) {
  const target = path.resolve(base, relative);
  return target === base || target.startsWith(base + path.sep) ? target : null;
}

function sendText(response, status, body, type = 'text/plain; charset=utf-8') {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  response.end(body);
}

async function imageNames(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.rom'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

async function sendImage(response, directory, name) {
  if (!name || path.basename(name) !== name || !name.toLowerCase().endsWith('.rom')) {
    sendText(response, 400, 'Invalid image name');
    return;
  }
  const target = inside(directory, name);
  if (!target) {
    sendText(response, 400, 'Invalid image path');
    return;
  }
  try {
    const data = await readFile(target);
    response.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
    });
    response.end(data);
  } catch (error) {
    sendText(response, error.code === 'ENOENT' ? 404 : 500, 'Image not found');
  }
}

async function staticFile(response, pathname) {
  let target = null;
  if (pathname === '/' || pathname === '/index.html') target = path.join(PUBLIC, 'index.html');
  else if (pathname === '/app.js' || pathname === '/style.css') target = path.join(PUBLIC, pathname.slice(1));
  else if (pathname.startsWith('/src/')) target = inside(SRC, pathname.slice('/src/'.length));
  if (!target) return false;
  try {
    const data = await readFile(target);
    response.writeHead(200, {
      'Content-Type': CONTENT_TYPES[path.extname(target)] || 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
    });
    response.end(data);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function handle(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    sendText(response, 405, 'Method not allowed');
    return;
  }
  const url = new URL(request.url, 'http://localhost');
  try {
    if (url.pathname === '/api/health') {
      sendText(response, 200, JSON.stringify({ ok: true }), 'application/json; charset=utf-8');
      return;
    }
    if (url.pathname === '/api/files') {
      const [bios, roms] = await Promise.all([imageNames(BIOS), imageNames(ROM)]);
      sendText(response, 200, JSON.stringify({ bios, roms }), 'application/json; charset=utf-8');
      return;
    }
    const imageMatch = url.pathname.match(/^\/api\/(bios|rom)\/(.+)$/);
    if (imageMatch) {
      const name = decodeURIComponent(imageMatch[2]);
      await sendImage(response, imageMatch[1] === 'bios' ? BIOS : ROM, name);
      return;
    }
    if (await staticFile(response, url.pathname)) return;
    sendText(response, 404, 'Not found');
  } catch (error) {
    sendText(response, error instanceof URIError ? 400 : 500, 'Request failed');
  }
}

export function createAppServer() {
  return http.createServer(handle);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.HOST || '0.0.0.0';
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`MSX1 emulator: http://localhost:${port}`);
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
