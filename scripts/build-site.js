'use strict';
// GitHub Pages gibi statik barındırma için siteyi üretir: docs/ klasörüne index.html, app.js, styles.css ve data.json.
// Tarayıcı veriyi data.json'dan okur; dosyayı GitHub Actions düzenli aralıklarla yeniden üretir.
const fs = require('fs');
const path = require('path');
const { buildBulletin } = require('../lib/bulletin');
const { updateArchive, trDate } = require('../lib/archive');
const root = path.join(__dirname, '..');
// Çıktı klasörü: varsayılan docs/ (GitHub Pages "Deploy from a branch: main /docs" ayarı için)
const out = path.join(root, process.env.OUT_DIR || 'docs');

// Günün Yorumu gün içinde sabit kalsın diye bir önceki yayındaki yorum okunur (08:00'den sonra günde bir kez yenilenir).
let prevDaily = null;
try { prevDaily = JSON.parse(fs.readFileSync(path.join(out, 'data.json'), 'utf8')).daily || null; } catch { /* ilk yayın */ }

buildBulletin(new Date(), { prevDaily }).then((data) => {
  if (data.sources.every((s) => !s.ok && !s.stale)) {
    console.error('Hiçbir kaynaktan veri alınamadı; yayın atlanıyor (önceki sürüm yayında kalır).');
    process.exit(1);
  }
  fs.mkdirSync(out, { recursive: true });
  // Senkron sunucusunun adresi: kurulum iş akışı (sync-worker.yml) yayınladıktan sonra worker/url.txt'ye yazar
  let syncUrl = '';
  try { const u = fs.readFileSync(path.join(root, 'worker', 'url.txt'), 'utf8').trim(); if (/^https:\/\/[a-z0-9.-]+\.workers\.dev$/i.test(u)) syncUrl = u; } catch { /* henüz kurulmadı */ }
  const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8')
    .replace('<html lang="tr"', '<html lang="tr" data-src="data.json"')
    .replace('href="/styles.css"', 'href="styles.css"')
    .replace('src="/app.js"', 'src="app.js"')
    // Güvenlik: GitHub Pages HTTP başlığı ayarlamaya izin vermediği için politika meta etiketleriyle verilir.
    // Yalnızca sitenin kendi dosyaları yüklenebilir; satır içi/harici betik, form gönderimi, eklenti ve <base> değişikliği engellenir.
    .replace('<meta charset="utf-8">', `<meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self' https://site.api.espn.com https://api-live.euroleague.net${syncUrl ? ` ${syncUrl}` : ''}; base-uri 'none'; form-action 'none'; object-src 'none'; upgrade-insecure-requests">
  <meta name="referrer" content="strict-origin-when-cross-origin">${syncUrl ? `\n  <meta name="sync-url" content="${syncUrl}">` : ''}`);
  fs.writeFileSync(path.join(out, 'index.html'), html);
  for (const f of ['app.js', 'styles.css', 'og.png', 'sw.js']) fs.copyFileSync(path.join(root, 'public', f), path.join(out, f));
  fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
  for (const f of fs.readdirSync(path.join(root, 'public', 'fonts'))) fs.copyFileSync(path.join(root, 'public', 'fonts', f), path.join(out, 'fonts', f));
  // Sonuç arşivi (bugün hariç son 7 gün sekme olarak gösterilir)
  const today = trDate(Date.now());
  data.archiveDays = updateArchive(out, data).filter((x) => x < today).slice(0, 7);
  fs.writeFileSync(path.join(out, 'data.json'), JSON.stringify(data));
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  const m = data.matches;
  console.log(`${path.basename(out)}/ hazır · ${data.generatedAt} · canlı ${m.live.length}, yaklaşan ${m.upcoming.length}, sonuç ${m.results.length}, haber ${data.highlights.length}, günün yorumu ${data.daily ? `${data.daily.date} (${data.daily.items.length} maç)` : 'yok'}`);
}).catch((e) => { console.error(e); process.exit(1); });
