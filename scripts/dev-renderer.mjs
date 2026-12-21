import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, realpathSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distRendererDir = path.join(appRoot, 'dist', 'renderer');

// Build the Nimi overlay bundle before starting the loopback dev asset server.
const buildResult = spawnSync(
  process.execPath,
  [path.join(appRoot, 'scripts', 'build-overlay.mjs')],
  { cwd: appRoot, stdio: 'inherit', windowsHide: true },
);
if (buildResult.status !== 0) {
  process.exit(buildResult.status ?? 1);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const realDistRendererDir = realpathSync(distRendererDir);

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', 'http://127.0.0.1:4444');
  let pathname;
  try {
    pathname = reqUrl.pathname === '/' ? '/index.html' : decodeURIComponent(reqUrl.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }
  if (pathname.includes('\0') || pathname.includes('\\')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }
  const candidate = path.resolve(realDistRendererDir, `.${pathname}`);
  let realCandidate;
  try {
    realCandidate = realpathSync(candidate);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const relative = path.relative(realDistRendererDir, realCandidate);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) || !existsSync(realCandidate) || !statSync(realCandidate).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(realCandidate).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  createReadStream(realCandidate).pipe(res);
});

server.listen(4444, '127.0.0.1', () => {
  process.stdout.write('[grocy] Dev overlay asset server listening on http://127.0.0.1:4444\n');
});

const shutdown = () => {
  server.close(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
