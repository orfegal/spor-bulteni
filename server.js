'use strict';
// Günlük Spor Bülteni – bağımlılıksız Node.js sunucusu.
// Statik arayüzü sunar ve /api/bulletin ile harici kaynakları (önbellekli) tek uçta toplar.
// API anahtarları yalnızca sunucu ortam değişkenlerinde tutulur; tarayıcıya hiçbir anahtar gönderilmez.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// .env dosyası varsa basitçe yükle (harici paket gerektirmez)
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
} catch { /* .env isteğe bağlı */ }

const { buildBulletin } = require('./lib/bulletin');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png' };
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self'; font-src 'self'; script-src 'self'; connect-src 'self' https://site.api.espn.com https://api-live.euroleague.net; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

// Bülten nesnesi 20 sn paylaşılır: aynı anda gelen istekler kaynaklara tekrar gitmez.
let last = null; let building = null;
async function getBulletin() {
  if (last && Date.now() - last.at < 20e3) return last.data;
  if (!building) {
    building = buildBulletin().then((data) => { last = { data, at: Date.now() }; return data; }).finally(() => { building = null; });
  }
  return building;
}

function send(req, res, status, body, headers = {}) {
  const h = { ...SECURITY_HEADERS, ...headers };
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  if (buf.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '') && /json|text|javascript|svg/.test(h['Content-Type'] || '')) {
    h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding';
    res.writeHead(status, h); res.end(zlib.gzipSync(buf)); return;
  }
  res.writeHead(status, h); res.end(buf);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(req, res, 405, 'Method Not Allowed', { 'Content-Type': 'text/plain' });
    if (url.pathname === '/api/bulletin') {
      const data = await getBulletin();
      return send(req, res, 200, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    }
    if (url.pathname === '/api/health') return send(req, res, 200, JSON.stringify({ ok: true, time: new Date().toISOString() }), { 'Content-Type': 'application/json' });

    // Gömülebilir widget: index.html'in widget kipi (yalnızca bu sayfa başka sitelerde çerçevelenebilir)
    if (url.pathname === '/widget.html') {
      const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').replace('<html lang="tr"', '<html lang="tr" data-mode="widget"');
      return send(req, res, 200, html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Security-Policy': SECURITY_HEADERS['Content-Security-Policy'].replace("frame-ancestors 'none'", 'frame-ancestors *') });
    }
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC + path.sep)) return send(req, res, 403, 'Forbidden', { 'Content-Type': 'text/plain' });
    fs.readFile(file, (err, buf) => {
      if (err) return send(req, res, 404, 'Bulunamadı', { 'Content-Type': 'text/plain; charset=utf-8' });
      send(req, res, 200, buf, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    });
  } catch (e) {
    console.error(e);
    send(req, res, 500, JSON.stringify({ error: 'Bülten oluşturulamadı', detail: e.message }), { 'Content-Type': 'application/json' });
  }
});

server.listen(PORT, () => console.log(`Spor Bülteni: http://localhost:${PORT}`));
