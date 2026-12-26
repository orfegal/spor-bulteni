'use strict';
// Gerçek kaynaklardan bülteni üretir ve tek dosyalık, dış istek yapmayan bir anlık görüntü sayfası oluşturur (dist/index.html).
const fs = require('fs');
const path = require('path');
const { buildBulletin } = require('../lib/bulletin');
const { readArchive } = require('../lib/archive');
const { loadKey } = require('../lib/kilit');
const { readCatalog } = require('../lib/sources/casino');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, 'public', f), 'utf8');

buildBulletin().then((data) => {
  // Artifact sayfaları uzaktan resim yükleyemez: logolar yerine baş harfler gösterilir.
  const strip = (o) => { if (Array.isArray(o)) o.forEach(strip); else if (o && typeof o === 'object') for (const k of Object.keys(o)) { if (k === 'logo' || k === 'image') o[k] = null; else strip(o[k]); } };
  // Sitenin biriktirdiği sonuç arşivi (docs/arsiv) varsa son 7 gün gömülür
  data.archive = readArchive(path.join(root, 'docs'), loadKey());
  data.archiveDays = Object.keys(data.archive).sort().reverse();
  strip(data);
  // Casino listesi yeniden indirilmez; sitenin günde bir yazdığı dosyadan gömülür
  const casino = readCatalog(path.join(root, 'docs'), loadKey());
  if (casino) { data.casino = casino; data.casinoAt = casino.at; }
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const gen = new Date(data.generatedAt);
  const stamp = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'long', timeStyle: 'short' }).format(gen);

  let html = read('index.html');
  // Yazı tipleri tek dosyalık anlık görüntüye data: adresi olarak gömülür.
  const css = read('styles.css').replace(/url\(fonts\/([\w.-]+\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(root, 'public', 'fonts', f)).toString('base64')})`);
  // Özelleştir aracı yalnızca burada vardır (claude.ai'nin yapay zekâ özelliğini kullanır)
  const js = `${read('ozel.js')}\n${read('app.js')}`;
  const shim = `const SNAP = ${json};
window.fetch = async (u) => { if (String(u).startsWith('/api/bulletin')) return { ok: true, json: async () => SNAP }; throw new Error('Anlık görüntüde ağ erişimi yok'); };
`;
  const banner = `<p class="note" role="note">Son güncelleme: <b>${stamp}</b> (TSİ). Sayfa her saat kendiliğinden yenilenir. Dakika dakika canlı skor için: <a href="https://orfegal.github.io/spor-bulteni/#canli">orfegal.github.io/spor-bulteni</a></p>`;
  const ozLink = '<a href="#ozel" data-page="ozel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19h4L19 9l-4-4L5 15zM13 7l4 4"/></svg><span class="long">Özelleştir</span><span class="short">Özel</span></a>\n      ';
  html = html
    .replace('<a href="#tercihler" data-page="tercihler">', () => `${ozLink}<a href="#tercihler" data-page="tercihler">`)
    .replace('<html lang="tr"', '<html lang="tr" data-site="https://orfegal.github.io/spor-bulteni/"')
    .replace('<link rel="stylesheet" href="/styles.css">', () => `<style>${css}</style>`)
    .replace('  <script src="/app.js" defer></script>\n', '')
    .replace('<title>Günün Spor Bülteni</title>', '<title>Günün Spor Bülteni</title>\n  <meta name="claude:search" content="Koyu temalı, sade ve çok sayfalı günlük spor bülteni: ana sayfa özeti, haberlerde en çok anılan gündemdeki maçlar, bugünün maçları, sonuçlar ve haberler. Ziyaretçi branş ve favori takım seçer, maçları yıldızla takip eder. Mobilde alt sekme çubuğu olan bir skor ve haber uygulaması.">')
    .replace('<div id="alerts" role="status"></div>', `${banner}\n    <div id="alerts" role="status"></div>`)
    .replace('</body>', `<script>{\n${shim}\n${js}\n}</script>\n</body>`);
  fs.writeFileSync(path.join(root, 'dist', 'index.html'), html);
  console.log('dist/index.html', html.length, 'bytes ·', stamp, '· canlı', data.matches.live.length, 'yaklaşan', data.matches.upcoming.length, 'sonuç', data.matches.results.length, 'haber', data.highlights.length, '· hatalı kaynak', data.sources.filter((s) => !s.ok).length);
});
