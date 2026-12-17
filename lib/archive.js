'use strict';
// Sonuç arşivi: biten maçlar Türkiye tarihine göre docs/arsiv/YYYY-MM-DD.json dosyalarında birikir.
// Her yayında o günün dosyası güncellenir (aynı maç kimliği tekrar yazılmaz, son hali tutulur); 60 günden eski dosyalar silinir.
const fs = require('fs');
const path = require('path');

const KEEP_DAYS = 60;
const trDate = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(t));
const slim = (m) => { const c = JSON.parse(JSON.stringify(m)); for (const s of [c.home, c.away]) if (s) delete s.logo; delete c.image; return c; };

function updateArchive(outDir, data, now = Date.now()) {
  const dir = path.join(outDir, 'arsiv');
  fs.mkdirSync(dir, { recursive: true });
  const byDay = new Map();
  for (const m of data.matches.results || []) {
    if (m.status !== 'post' || !m.start) continue;
    const k = trDate(m.start);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(slim(m));
  }
  for (const [k, list] of byDay) {
    const f = path.join(dir, `${k}.json`);
    let prev = [];
    try { prev = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* yeni gün */ }
    const map = new Map(prev.map((m) => [m.id, m]));
    for (const m of list) map.set(m.id, m);
    const all = [...map.values()].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    fs.writeFileSync(f, JSON.stringify(all));
  }
  const cut = trDate(now - KEEP_DAYS * 864e5);
  const days = [];
  for (const f of fs.readdirSync(dir)) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.json$/);
    if (!m) continue;
    if (m[1] < cut) { fs.unlinkSync(path.join(dir, f)); continue; }
    days.push(m[1]);
  }
  days.sort().reverse();
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(days));
  // Sonuçlar sayfası futbol gösterir: sekme yalnızca futbol maçı olan günler için
  return days.filter((d) => { try { return JSON.parse(fs.readFileSync(path.join(dir, `${d}.json`), 'utf8')).some((m) => m.sport === 'football'); } catch { return false; } });
}

// Bugün hariç son n günün arşivi (anlık görüntüye gömmek için)
function readArchive(outDir, n = 7, now = Date.now()) {
  const dir = path.join(outDir, 'arsiv'); const today = trDate(now); const out = {};
  let days = [];
  try { days = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')); } catch { return out; }
  for (const d of days.filter((x) => x < today).slice(0, n * 3)) {
    if (Object.keys(out).length >= n) break;
    try { const l = JSON.parse(fs.readFileSync(path.join(dir, `${d}.json`), 'utf8')).filter((m) => m.sport === 'football'); if (l.length) out[d] = l; } catch { /* atla */ }
  }
  return out;
}

module.exports = { updateArchive, readArchive, trDate };
