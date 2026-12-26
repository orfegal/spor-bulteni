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
const LIVE_CATEGORY = 28; // sitenin canlı casino sayfasının kategori numarası

async function page(n, query = '') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${BASE}/games/pages/${n}${query}`, { headers: { Origin: ORIGIN }, signal: AbortSignal.timeout(20000) });
      const j = await res.json();
      if (!res.ok || !j.success || !Array.isArray(j.data && j.data.data)) throw new Error(`oyun listesi yanıtı geçersiz (${res.status}/${j.code})`);
      return j.data;
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((ok) => setTimeout(ok, attempt * 1000));
    }
  }
}

// Bir listenin bütün sayfaları. Bir sayfa bile alınamazsa hata verilir: eksik liste "tam liste" diye yayınlanmaz
async function allPages(query) {
  const first = await page(1, query);
  const rows = [...first.data];
  let next = 2;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next <= first.lastPage) { const d = await page(next++, query); rows.push(...d.data); }
  }));
  return rows;
}

async function fetchCatalog() {
  // Canlı casino sitede ayrı bir kategoridir; ana listede çoğu yoktur
  const live = await allPages(`?category=${LIVE_CATEGORY}`);
  const main = await allPages('');
  if (!live.length) throw new Error('canlı casino listesi boş');
  const liveIds = new Set(live.map((g) => g.id));
  const seen = new Set(); const providers = []; const games = []; let noRtp = 0;
  for (const g of [...live, ...main]) {
    if (!g || seen.has(g.id) || !g.name) continue;
    seen.add(g.id);
    const isLive = liveIds.has(g.id) || Number(g.typeId) === 1;
    const raw = Number(g.rtp); const rtp = raw > 0 && raw <= 100 ? raw : 0;
    // RTP'si yayınlanmamış oyun yalnızca canlı casinoda listelenir (rtp 0 = "yok"); diğerlerinde atlanır
    if (!rtp) { noRtp++; if (!isLive) continue; }
    const p = String((g.provider && (g.provider.title || g.provider.name)) || 'Diğer');
    let i = providers.indexOf(p); if (i < 0) i = providers.push(p) - 1;
    games.push([String(g.name), i, rtp, isLive ? 1 : Number(g.typeId) || 0, String(g.id)]); // tür: 1 canlı, 6 slot
  }
  if (!games.some((g) => g[2])) throw new Error('oyun listesinde RTP bilgisi yok');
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
