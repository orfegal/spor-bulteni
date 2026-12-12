'use strict';
// Tüm veri kaynaklarını bir kez çağırır ve durumlarını raporlar: `npm run check`
const { buildBulletin } = require('../lib/bulletin');

buildBulletin().then((b) => {
  const pad = (s, n) => String(s).padEnd(n);
  console.log(`Bülten: ${b.generatedAt}  (pencere ${b.window.from} → ${b.window.to})\n`);
  for (const s of b.sources) console.log(`${s.ok ? '✔' : s.stale ? '~' : '✖'} ${pad(s.name, 42)} ${s.error || ''}`);
  const m = b.matches;
  console.log(`\nCanlı: ${m.live.length}  Yaklaşan: ${m.upcoming.length}  Sonuç: ${m.results.length}  Öne çıkan: ${b.highlights.length}`);
  const line = (e) => `  ${e.start.slice(0, 16)}Z ${pad(e.competition, 26)} ${e.home ? `${e.home.name} ${e.home.score ?? ''}-${e.away.score ?? ''} ${e.away.name}` : e.title}`;
  console.log('\nİlk 5 yaklaşan:'); m.upcoming.slice(0, 5).forEach((e) => console.log(line(e)));
  console.log('\nİlk 5 sonuç:'); m.results.slice(0, 5).forEach((e) => console.log(line(e)));
  console.log('\nÖne çıkanlar:'); b.highlights.forEach((h, i) => console.log(`  ${i + 1}. [${h.source}] ${h.title}`));
  process.exit(b.sources.every((s) => !s.ok && !s.stale) ? 1 : 0);
}).catch((e) => { console.error(e); process.exit(1); });
