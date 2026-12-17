'use strict';
// Yayın öncesi duman testi: docs/ klasörünü yerelde sunar, her sayfayı başsız Chrome ile açar
// ve sayfanın gerçekten çizildiğini denetler. Bağımlılık yok; Chrome yolu CHROME ile verilebilir.
// Kullanım: node scripts/smoke.js [klasör]   (varsayılan: docs)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ROOT = path.resolve(process.argv[2] || 'docs');
const CHROME = process.env.CHROME || ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find((c) => {
  try { require('child_process').execFileSync('which', [c], { stdio: 'ignore' }); return true; } catch { return false; }
});
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
// Sayfa → çizildiğinde görünmesi gereken başlık
const PAGES = { ana: 'Günün Özeti', canli: 'Canlı', maclar: 'Maçlar', sonuclar: 'Sonuçlar', haberler: 'Gündem', diger: 'Diğer Sporlar', tercihler: 'Tercihlerim' };

function fail(msg) { console.error(`HATA: ${msg}`); process.exitCode = 1; }

// 1) Veri dosyası
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json'), 'utf8'));
for (const k of ['generatedAt', 'matches', 'highlights', 'sources']) if (!(k in data)) fail(`data.json içinde "${k}" yok`);
if (data.matches) for (const k of ['live', 'upcoming', 'results']) if (!Array.isArray(data.matches[k])) fail(`data.json matches.${k} dizi değil`);
const age = (Date.now() - Date.parse(data.generatedAt)) / 60e3;
if (!(age < 30)) fail(`data.json eski: ${Math.round(age)} dk`);
const bad = (data.sources || []).filter((s) => !s.ok).length;
console.log(`data.json: canlı ${data.matches.live.length}, yaklaşan ${data.matches.upcoming.length}, sonuç ${data.matches.results.length}, haber ${data.highlights.length}, hatalı kaynak ${bad}/${(data.sources || []).length}`);

// 2) Sayfalar
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(p, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(buf);
  });
});

const dump = (url) => new Promise((resolve) => {
  execFile(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--disable-extensions', `--user-data-dir=${fs.mkdtempSync('/tmp/smoke-')}`,
    '--virtual-time-budget=6000', '--dump-dom', url], { timeout: 60e3, maxBuffer: 64 * 1024 * 1024 }, (err, out) => resolve(err && !out ? '' : String(out)));
});

server.listen(0, '127.0.0.1', async () => {
  if (!CHROME) { fail('Chrome bulunamadı (CHROME ile yol verin)'); server.close(); return; }
  const base = `http://127.0.0.1:${server.address().port}/`;
  for (const [page, title] of Object.entries(PAGES)) {
    const html = await dump(`${base}#${page}`);
    const i = html.indexOf('id="view"'); const j = html.indexOf('<footer', i);
    const view = i < 0 ? '' : html.slice(i, j > i ? j : undefined);
    const problems = [];
    if (!html) problems.push('Chrome çıktı vermedi');
    if (!view.includes(title)) problems.push(`"${title}" başlığı yok`);
    if (/Veri alınamadı/.test(html)) problems.push('"Veri alınamadı" görünüyor');
    if (view.replace(/<[^>]+>/g, '').trim().length < 40) problems.push('içerik boş');
    if (problems.length) fail(`#${page}: ${problems.join('; ')}`); else console.log(`✓ #${page}`);
  }
  server.close();
  if (process.exitCode) console.error('Duman testi başarısız: site yayınlanmayacak.'); else console.log('Duman testi geçti.');
});
