'use strict';
// Casino oyun listesi ve her oyunun yayınlanan (teorik) RTP değeri: sitenin giriş istemeyen oyun listesinden.
// Belgelenmemiş bir arayüzdür; değişebilir ya da kapanabilir. RTP'si olmayan oyuna değer uydurulmaz, listeye alınmaz.
// Liste büyük ve seyrek değiştiği için günde bir kez alınır ve ayrı, şifreli bir dosyada (casino.bin) tutulur.
const fs = require('fs');
const path = require('path');
const { seal, open } = require('../kilit');

const BASE = 'https://go-cms.kscvacyqafcuagcuagc.com/api/public/v1/eng/casino/partners/1877082/platforms/0';
const ORIGIN = 'https://www.norabahis799.com';
const SOURCE = 'Norabahis oyun listesi';
const MAX_AGE = 24 * 3600e3;
const PARALLEL = 4;

async function page(n) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${BASE}/games/pages/${n}`, { headers: { Origin: ORIGIN }, signal: AbortSignal.timeout(20000) });
      const j = await res.json();
      if (!res.ok || !j.success || !Array.isArray(j.data && j.data.data)) throw new Error(`oyun listesi yanıtı geçersiz (${res.status}/${j.code})`);
      return j.data;
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((ok) => setTimeout(ok, attempt * 1000));
    }
  }
}

async function fetchCatalog() {
  const first = await page(1);
  const rows = [...first.data];
  let next = 2;
  // Bir sayfa bile alınamazsa hata verilir: eksik liste "tam liste" diye yayınlanmaz
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next <= first.lastPage) { const d = await page(next++); rows.push(...d.data); }
  }));
  const seen = new Set(); const providers = []; const games = []; let noRtp = 0;
  for (const g of rows) {
    if (!g || seen.has(g.id) || !g.name) continue;
    seen.add(g.id);
    const rtp = Number(g.rtp);
    if (!(rtp > 0 && rtp <= 100)) { noRtp++; continue; }
    const p = String((g.provider && (g.provider.title || g.provider.name)) || 'Diğer');
    let i = providers.indexOf(p); if (i < 0) i = providers.push(p) - 1;
    games.push([String(g.name), i, rtp]);
  }
  if (!games.length) throw new Error('oyun listesinde RTP bilgisi yok');
  return { at: new Date().toISOString(), source: SOURCE, noRtp, providers, games };
}

const readCatalog = (dir, key) => { try { return open(key, fs.readFileSync(path.join(dir, 'casino.bin'))); } catch { return null; } };

// Dosya bir günden yeniyse dokunulmaz. Yenisi alınamazsa eskisi kalır; sayfada alındığı tarih yazar.
async function refreshCatalog(dir, key, maxAge = MAX_AGE) {
  const old = readCatalog(dir, key);
  if (old && Date.now() - Date.parse(old.at) < maxAge) return { catalog: old, error: null };
  try {
    const catalog = await fetchCatalog();
    fs.writeFileSync(path.join(dir, 'casino.bin'), seal(key, catalog));
    return { catalog, error: null };
  } catch (e) {
    return { catalog: old, error: String(e.message || e) };
  }
}

module.exports = { fetchCatalog, readCatalog, refreshCatalog, SOURCE };
