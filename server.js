// Khulna Polytechnic Institute website. Run: node server.js [port]
// Needs Node.js 24 or newer. No packages to install: it uses Node's built-in http and SQLite.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { handleAdmin } from './server/admin.js';
import { config, ROOT, UPLOAD_DIR } from './server/config.js';
import { database } from './server/db.js';
import { HttpError, send, sendJson } from './server/http.js';
import { PAGES, renderPage, saveContact } from './server/public.js';

const [major] = process.versions.node.split('.').map(Number);
if (major < 24) { console.error('Node.js 24 or newer is needed. Install it with: winget install OpenJS.NodeJS.LTS'); process.exit(1); }

const port = Number(process.argv[2] || config('PORT', '8080'));
if (!Number.isInteger(port) || port < 1024 || port > 65535) { console.error('Choose a port between 1024 and 65535. Example: node server.js 8081'); process.exit(1); }

const TYPES = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.pdf': 'application/pdf', '.svg': 'image/svg+xml' };
const ASSETS = resolve(ROOT, 'assets') + sep;

function serveFile(req, res, file, cacheSeconds, extraHeaders = {}) {
  const type = TYPES[extname(file)];
  if (!type || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'Page not found.');
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': statSync(file).size, 'Cache-Control': `public, max-age=${cacheSeconds}`, ...extraHeaders });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).pipe(res);
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

async function handle(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
  const url = new URL(req.url, 'http://localhost');
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Bad request.'); }
  const method = req.method;

  if (path.startsWith('/admin') || path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  if (method === 'POST' && !sameOrigin(req)) return sendJson(res, 403, { error: 'Request origin is not allowed.' });
  if (path === '/admin' || path.startsWith('/admin/')) return handleAdmin(req, res, url);
  if (path === '/api/contact' && method === 'POST') return saveContact(req, res);
  if (!['GET', 'HEAD'].includes(method)) { res.setHeader('Allow', 'GET, HEAD'); return send(res, 405, 'Method not allowed.'); }

  const file = path === '/' ? 'index.html' : path.slice(1);
  if (PAGES.includes(file)) return send(res, 200, renderPage(file));

  // Uploaded notice files: only names the server created itself.
  const upload = /^\/uploads\/notices\/([a-f0-9]{32}\.(?:pdf|png|jpg))$/.exec(path);
  if (upload) {
    const row = database().prepare('SELECT file_name FROM notices WHERE file = ?').get(upload[1]);
    if (!row) return send(res, 404, 'Page not found.');
    return serveFile(req, res, join(UPLOAD_DIR, upload[1]), 300, { 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(row.file_name || upload[1])}` });
  }

  const asset = resolve(ROOT, file);
  if (asset.startsWith(ASSETS)) return serveFile(req, res, asset, 3600);
  send(res, 404, 'Page not found.');
}

try {
  database(); // creates tables and sample data on first start
} catch (error) {
  console.error('Startup failed: ' + error.message);
  process.exit(1);
}

createServer((req, res) => {
  handle(req, res).catch((error) => {
    if (error instanceof HttpError) return req.url.startsWith('/api/') ? sendJson(res, error.status, { error: error.message }) : send(res, error.status, error.message);
    console.error(error);
    if (req.url.startsWith('/api/')) return sendJson(res, 500, { error: 'Unable to complete your request. Please try again.' });
    send(res, 500, 'Something went wrong. Please try again.');
  });
}).listen(port, config('HOST', 'localhost'), () => {
  console.log(`Website: http://localhost:${port}\nAdmin:   http://localhost:${port}/admin\nLogin details are in .env. Keep this window open; press Ctrl+C to stop.\n`);
}).on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is busy. Try: node server.js ${port + 1}` : error.message);
  process.exit(1);
});
