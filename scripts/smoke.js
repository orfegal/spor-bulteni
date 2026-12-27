'use strict';
// Yayın öncesi duman testi: docs/ klasörünü yerelde sunar, her sayfayı başsız Chrome ile açar
// ve sayfanın gerçekten çizildiğini denetler. Bağımlılık yok; Chrome yolu CHROME ile verilebilir.
// Site üyelere özel olduğu için: önce kodsuz açılışta kilit ekranı (veri görünmemeli) denetlenir, sonra
// yalnızca bu test için üretilen geçici bir kodla (uyeler.json'a bellekte eklenir, diske yazılmaz) her sayfa açılır.
// Kullanım: node scripts/smoke.js [klasör]   (varsayılan: docs; DATA_KEY ya da uye-kodlari.txt gerekir)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const crypto = require('crypto');
const { loadKey, open, idFor, wrapFor } = require('../lib/kilit');

const ROOT = path.resolve(process.argv[2] || 'docs');
const CHROME = process.env.CHROME || ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find((c) => {
  try { require('child_process').execFileSync('which', [c], { stdio: 'ignore' }); return true; } catch { return false; }
});
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
// Sayfa → çizildiğinde görünmesi gereken başlık
const PAGES = { ana: 'Günün Özeti', canli: 'Canlı', maclar: 'Maçlar', sonuclar: 'Sonuçlar', haberler: 'Gündem', diger: 'Diğer Sporlar', casino: 'Casino', ozel: 'Özelleştir', tercihler: 'Tercihlerim' };

function fail(msg) { console.error(`HATA: ${msg}`); process.exitCode = 1; }

// 1) Veri dosyası (şifreli; şifresiz kopya yayında olmamalı)
const KEY = loadKey();
if (!KEY) { console.error('HATA: veri anahtarı yok (DATA_KEY)'); process.exit(1); }
if (fs.existsSync(path.join(ROOT, 'data.json'))) fail('şifresiz data.json yayında');
if (fs.readdirSync(path.join(ROOT, 'arsiv')).some((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))) fail('şifresiz arşiv dosyası yayında');
const data = open(KEY, fs.readFileSync(path.join(ROOT, 'data.bin')));
for (const k of ['generatedAt', 'matches', 'highlights', 'sources']) if (!(k in data)) fail(`data.json içinde "${k}" yok`);
if (data.matches) for (const k of ['live', 'upcoming', 'results']) if (!Array.isArray(data.matches[k])) fail(`data.json matches.${k} dizi değil`);
const age = (Date.now() - Date.parse(data.generatedAt)) / 60e3;
if (!(age < 30)) fail(`data.json eski: ${Math.round(age)} dk`);
const bad = (data.sources || []).filter((s) => !s.ok).length;
console.log(`data.json: canlı ${data.matches.live.length}, yaklaşan ${data.matches.upcoming.length}, sonuç ${data.matches.results.length}, haber ${data.highlights.length}, hatalı kaynak ${bad}/${(data.sources || []).length}`);

// 2) Sayfalar
// Geçici test kodu: yalnızca bu sunucunun verdiği uyeler.json'da bulunur
const TEST_CODE = crypto.randomBytes(16).toString('hex').toUpperCase();
const keys = JSON.parse(fs.readFileSync(path.join(ROOT, 'uyeler.json'), 'utf8'));
keys.k[idFor(TEST_CODE)] = wrapFor(KEY, TEST_CODE, 'Duman testi');
const server = http.createServer((req, res) => {
  if (req.url.split('?')[0] === '/uyeler.json') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(keys)); }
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
  // Kodsuz açılış: yalnızca kilit ekranı
  {
    const html = await dump(`${base}#maclar`);
    const i = html.indexOf('id="view"'); const view = i < 0 ? '' : html.slice(i, html.indexOf('<footer', i));
    const leaked = (data.matches.upcoming[0] || data.matches.results[0] || {}).home;
    if (!view.includes('Üyelere özel') || !view.includes('gate-code')) fail('kodsuz açılışta kilit ekranı yok');
    else if (/class="row/.test(view) || (leaked && leaked.name && html.includes(`>${leaked.name}<`))) fail('kodsuz açılışta veri görünüyor');
    else console.log('✓ kilit ekranı (kodsuz)');
  }
  // Yanlış kod reddedilmeli
  {
    const html = await dump(`${base}#giris=${'A'.repeat(20)}`);
    if (!/Kod geçersiz/.test(html)) fail('yanlış kod reddedilmedi'); else console.log('✓ yanlış kod reddedildi');
  }
  for (const [page, title] of Object.entries(PAGES)) {
    const html = await dump(`${base}#giris=${TEST_CODE}/${page}`);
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
