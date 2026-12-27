'use strict';
// Tüm kaynakları paralel toplar, zaman penceresine göre süzer, önceliklendirir ve tek bir bülten nesnesi üretir.
const { bulletinWindow, norm, TZ, TR_NAMES } = require('./util');
const { matchPriority, scoreNews } = require('./priority');
const betco = require('./sources/betco');
const espn = require('./sources/espn');
const euroleague = require('./sources/euroleague');
const tsdb = require('./sources/thesportsdb');
const news = require('./sources/news');
const { attachNotes } = require('./notes');
const { makeDaily } = require('./daily');

let memDaily = null; // sunucu modunda günün yorumu bellekte tutulur

const SPORT_ORDER = ['football', 'basketball', 'volleyball', 'tennis', 'motorsport', 'handball', 'baseball', 'other'];

// Ücretsiz ve güvenilir bir kaynağı henüz bağlanmamış organizasyonlar (arayüzde açıkça belirtilir).
const NOT_CONNECTED = [
  { name: 'MotoGP', sport: 'motorsport' },
  { name: 'WRC', sport: 'motorsport' },
  { name: 'Boks (fikstür)', sport: 'other' },
];

function tokens(s) {
  return new Set(norm(s).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2));
}
function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let i = 0; for (const x of a) if (b.has(x)) i++;
  return i / (a.size + b.size - i);
}

function selectHighlights(items, now) {
  const scored = items.map((it) => ({ ...it, ...scoreNews(it, now) }))
    .filter((it) => it.relevant && it.score >= 5) // hiçbir branşa uymayan (ör. toplantı, tören) haberler alınmaz
    .sort((a, b) => b.score - a.score || b.published - a.published);
  // Tekilleştirme: aynı bağlantı ya da başlık/özet benzerliği yüksek olanlar birleştirilir.
  const kept = [];
  for (const it of scored) {
    const tt = tokens(it.title), ts = tokens(it.summary);
    const dup = kept.find((k) => k.link === it.link || jaccard(k._tt, tt) > 0.5 || (ts.size > 6 && jaccard(k._ts, ts) > 0.55));
    if (dup) {
      // Aynı gelişmeyi birden fazla haberin işlemesi önem sinyalidir.
      if (dup.link !== it.link) dup.score += 8;
      if (dup.source !== it.source && !dup.alsoIn.some((x) => x.source === it.source)) dup.alsoIn.push({ source: it.source, link: it.link });
      continue;
    }
    kept.push({ ...it, _tt: tt, _ts: ts, alsoIn: [] });
  }
  const clean = kept.map(({ _tt, _ts, sourceWeight, ...rest }) => rest).sort((a, b) => b.score - a.score || b.published - a.published);
  // Günün öne çıkanları: en fazla 8 haber, en az 15 puan.
  // Dünya gündemini kaçırmamak için uluslararası kaynaklardan (en az 25 puanlı) 2 haber ayrılır.
  const top = [];
  const perCat = {};
  const add = (it) => { perCat[it.category] = (perCat[it.category] || 0) + 1; top.push(it); };
  const intl = clean.filter((x) => x.lang !== 'tr' && x.score >= 25).slice(0, 2);
  for (const it of clean) {
    if (top.length >= 8 - intl.filter((x) => !top.includes(x)).length || it.score < 15) break;
    add(it);
  }
  for (const it of intl) if (!top.includes(it) && top.length < 8) add(it);
  top.sort((a, b) => b.score - a.score);
  const topIds = new Set(top.map((x) => x.id));
  return { highlights: top, more: clean.filter((x) => !topIds.has(x.id)).slice(0, 40), all: clean };
}

// ---- Gündem: en çok konuşulan maçlar ----
// Ölçüt: son 24 saatteki haberlerde maçın takımlarının/sporcularının anılma sayısı (gerçek haber sayımı).
// İki tarafın birlikte geçtiği haber, maçla doğrudan ilgili kabul edilir ve 3 kat ağırlık alır.
const GENERIC = new Set(['fc', 'fk', 'sk', 'cf', 'ac', 'as', 'sc', 'afc', 'cd', 'ud', 'rc', 'bk', 'spor', 'kulubu', 'club', 'sfk', 'jk', 'bb']);
function nameKeys(side, kind) {
  const keys = new Set();
  for (const raw of [side.fullName, side.name, side.short]) {
    if (!raw) continue;
    let n = norm(raw).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !GENERIC.has(w));
    if (!n.length) continue;
    let phrase = n.join(' ').replace(/^man /, 'manchester ');
    if (phrase.length >= 4) keys.add(phrase);
    if (n.length >= 3) keys.add(n.slice(0, 2).join(' ').replace(/^man /, 'manchester '));
    if (kind === 'athlete' && n.length >= 2 && n[n.length - 1].length >= 5) keys.add(n[n.length - 1]);
  }
  return [...keys];
}
// 6+ karakterli adlar önekle eşleşir (ör. "erzurum" → "Erzurumspor", "galatasaray'ın"); kısa adlar tam kelime olmalı.
const mentionRe = (k) => new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${k.length >= 6 ? '' : '([^a-z0-9]|$)'}`);
const SPORT_OK = { football: ['football'], basketball: ['basketball'], volleyball: ['volleyball'], handball: ['handball'], baseball: ['baseball'], tennis: ['tennis'], motorsport: ['motorsport'], other: ['other'] };

function computeBuzz(matches, news, limit = 12) {
  const texts = news.map((n) => ({ n, t: norm(`${n.title} ${n.summary}`) }));
  const out = [];
  for (const m of matches) {
    if (m.kind !== 'versus') continue;
    const kind = m.sport === 'tennis' || m.sport === 'other' ? 'athlete' : 'team';
    const hk = nameKeys(m.home, kind).map(mentionRe);
    const ak = nameKeys(m.away, kind).map(mentionRe);
    if (!hk.length || !ak.length) continue;
    const refs = [];
    let both = 0, one = 0;
    for (const { n, t } of texts) {
      if (!(SPORT_OK[m.sport] || []).includes(n.category)) continue;
      const h = hk.some((r) => r.test(t)), a = ak.some((r) => r.test(t));
      if (!h && !a) continue;
      if (h && a) both++; else one++;
      refs.push({ title: n.title, link: n.link, source: n.source, published: n.published, lang: n.lang, both: h && a });
    }
    if (!refs.length) continue;
    // Sayfada yalnız Türkçe başlık gösterildiği için onlar öne alınır
    refs.sort((x, y) => (y.lang === 'tr') - (x.lang === 'tr') || y.both - x.both || y.published - x.published);
    out.push({ id: m.id, mentions: refs.length, both, score: both * 3 + one + m.priority / 50, refs: refs.slice(0, 3) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

async function buildBulletin(now = new Date(), { prevDaily } = {}) {
  const win = bulletinWindow(now);
  const sources = [];
  const jobs = [];

  for (const l of espn.LEAGUES) jobs.push({ id: `espn:${l.path}`, name: `ESPN · ${l.name}`, sport: l.sport, kind: 'scores', run: () => espn.loadLeague(l, win) });
  for (const c of euroleague.COMPS) jobs.push({ id: `el:${c.code}`, name: `EuroLeague API · ${c.name}`, sport: 'basketball', kind: 'scores', run: () => euroleague.loadComp(c, win) });
  if (tsdb.enabled()) for (const l of tsdb.LEAGUES) jobs.push({ id: `tsdb:${l.id}`, name: `TheSportsDB · ${l.name}`, sport: l.sport, kind: 'scores', run: () => tsdb.loadLeague(l, win) });
  else for (const l of tsdb.LEAGUES.filter((x) => x.freeLimited)) jobs.push({ id: `tsdb:${l.id}`, name: `TheSportsDB · ${l.name} (sınırlı)`, sport: l.sport, kind: 'scores', run: () => tsdb.loadLimited(l) });
  for (const f of news.FEEDS) jobs.push({ id: `rss:${f.id}`, name: `${f.name} RSS${f.id === 'bbc-fb' ? ' (Futbol)' : ''}`, kind: 'news', run: () => news.loadFeed(f, now.getTime()) });

  const settled = await Promise.allSettled(jobs.map((j) => j.run()));
  const events = [];
  const newsItems = [];
  settled.forEach((r, i) => {
    const j = jobs[i];
    if (r.status === 'fulfilled') {
      const v = r.value;
      sources.push({ id: j.id, name: j.name, kind: j.kind, ok: !v.stale, stale: !!v.stale, error: v.error || null, fetchedAt: new Date(v.fetchedAt).toISOString() });
      if (j.kind === 'scores') events.push(...v.events); else newsItems.push(...v.items);
    } else {
      sources.push({ id: j.id, name: j.name, kind: j.kind, ok: false, stale: false, error: String(r.reason && r.reason.message || r.reason), fetchedAt: null });
    }
  });

  const t = (e) => Date.parse(e.start);
  const nowMs = now.getTime();
  // Maç listesi, durum, skor ve oran: Betco. Alınamazsa ESPN verisi olduğu gibi kalır ve oran gösterilmez.
  let oddsAt = null;
  try {
    const bc = await betco.loadMatches(nowMs, espn.LEAGUES);
    const merged = betco.merge(events, bc, nowMs);
    events.length = 0; events.push(...merged);
    oddsAt = new Date().toISOString();
    sources.push({ id: 'betco', name: `${betco.SOURCE} · maç listesi, skor ve oranlar (${bc.length} maç)`, kind: 'scores', ok: true, stale: false, error: null, fetchedAt: oddsAt });
  } catch (e) {
    sources.push({ id: 'betco', name: `${betco.SOURCE} · maç listesi, skor ve oranlar`, kind: 'scores', ok: false, stale: false, error: String(e.message || e), fetchedAt: null });
  }
  // ESPN'in takımları belli olmayan yer tutucu maçları (TBD – TBD) listelenmez
  for (let i = events.length - 1; i >= 0; i--) { const e = events[i]; if (e.kind === 'versus' && /^TBD$/i.test(e.home && e.home.name) && /^TBD$/i.test(e.away && e.away.name)) events.splice(i, 1); }
  // "wide" (sınırlı kaynakların sıradaki/son maçı): son 8 gün ile önümüzdeki 7 gün arasındaysa listelenir
  const inWin = events.filter((e) => Number.isFinite(t(e)) && ((t(e) >= win.from.getTime() && t(e) <= win.to.getTime())
    || (e.wide && t(e) >= nowMs - 8 * 86400e3 && t(e) <= win.ahead.getTime())));
  inWin.forEach((e) => { e.priority = matchPriority(e); });

  const live = inWin.filter((e) => e.status === 'live');
  const upcoming = inWin.filter((e) => (e.status === 'pre' && t(e) >= nowMs - 3 * 3600e3) || e.status === 'postponed' || e.status === 'canceled');
  const results = inWin.filter((e) => e.status === 'post' && t(e) <= nowMs);
  // Sonraki günler (yalnızca futbol, en çok 7 gün): Maçlar sayfasındaki gün seçimi için
  const later = events.filter((e) => e.sport === 'football' && (e.status === 'pre' || e.status === 'postponed') && t(e) > win.to.getTime() && t(e) <= win.ahead.getTime())
    .filter((e, i, a) => a.findIndex((x) => x.id === e.id) === i);
  later.forEach((e) => { e.priority = matchPriority(e); });
  // Önceki 7 günün futbol sonuçları (Sonuçlar sayfasındaki gün çubuğu için)
  const resIds = new Set(results.map((e) => e.id));
  const earlier = events.filter((e) => !e.ageLimit && e.sport === 'football' && ['post', 'postponed', 'canceled'].includes(e.status) && !resIds.has(e.id) && t(e) >= win.back.getTime() && t(e) < win.from.getTime())
    .filter((e, i, a) => a.findIndex((x) => x.id === e.id) === i);
  earlier.forEach((e) => { e.priority = matchPriority(e); });
  later.sort((a, b) => t(a) - t(b) || b.priority - a.priority);
  // UEFA'da sıradaki maç günü (7 günlük pencerenin ötesi, en çok 4 ay): her turnuvanın ilk maçından sonraki 10 gün
  const uefaNext = [];
  for (const l of espn.LEAGUES.filter((x) => x.uefa)) {
    const fut = events.filter((e) => e.league === l.path && e.status === 'pre' && t(e) > win.ahead.getTime() && t(e) <= nowMs + 125 * 86400e3)
      .filter((e, i, a) => a.findIndex((x) => x.id === e.id) === i).sort((a, b) => t(a) - t(b));
    if (!fut.length) continue;
    const first = t(fut[0]);
    uefaNext.push(...fut.filter((e) => t(e) <= first + 10 * 86400e3).slice(0, 40));
  }
  uefaNext.forEach((e) => { e.priority = matchPriority(e); });
  // Bütün futbol ligleri ve sıradaki maçları (Maçlar'daki Lig çubuğu; maçı olmayan lig tıklanınca tarih uyarısı)
  const leagueInfo = [];
  for (const l of espn.LEAGUES.filter((x) => x.sport === 'football')) {
    const fut = events.filter((e) => e.league === l.path && e.status === 'pre' && t(e) > nowMs).sort((a, b) => t(a) - t(b));
    let next = fut.length ? fut[0].start : null;
    if (!next) { try { const d = await espn.nextEventDate(l); next = d ? d.toISOString() : null; } catch { next = null; } }
    leagueInfo.push({ name: l.name, tier: l.tier, uefa: !!l.uefa, next });
  }
  // Bu hafta da sıradaki maç günü de olmayan UEFA turnuvaları: son maçı ve "fikstür henüz yok" notu
  const uefaInfo = [];
  for (const l of espn.LEAGUES.filter((x) => x.uefa && !uefaNext.some((e) => e.league === x.path) && !events.some((e) => e.league === x.path && e.status === 'pre' && t(e) > nowMs))) {
    try {
      const last = await espn.lastEvent(l);
      uefaInfo.push({ name: l.name, single: !!l.single, last: last && { start: last.start, home: last.home.name, away: last.away.name, hs: last.home.score, as: last.away.score, venue: last.venue || null } });
    } catch { uefaInfo.push({ name: l.name, single: !!l.single, last: null }); }
  }

  const byPrio = (a, b) => b.priority - a.priority || t(a) - t(b);
  live.sort(byPrio);
  upcoming.sort(byPrio);
  results.sort((a, b) => b.priority - a.priority || t(b) - t(a));

  const { highlights, more, all: scoredNews } = selectHighlights(newsItems, nowMs);
  const buzz = computeBuzz([...live, ...upcoming, ...results], scoredNews);

  // Maç notları için puan durumu: bugün ya da sonraki 7 günde maçı olan futbol ligleri.
  const standings = new Map();
  // Tüm puan durumlu ligler yüklenir: notlar için ve favori takım listesine (maçı olmasa da) bütün takımlar için
  const used = espn.LEAGUES.filter((l) => l.standings);
  const teamCatalog = [];
  const st = await Promise.allSettled(used.map((l) => espn.loadStandings(l)));
  st.forEach((r, i) => {
    const l = used[i];
    if (r.status === 'fulfilled') {
      for (const [id, row] of r.value.table) standings.set(`${l.path}|${id}`, row);
      if (!/^soccer\/uefa/.test(l.path) && r.value.teams && r.value.teams.length) teamCatalog.push({ c: l.name, sport: l.sport, t: r.value.teams.sort((x, y) => x.localeCompare(y, 'tr')) });
      sources.push({ id: `espn-st:${l.path}`, name: `ESPN · ${l.name} puan durumu`, kind: 'standings', ok: !r.value.stale, stale: !!r.value.stale, error: r.value.error || null, fetchedAt: new Date(r.value.fetchedAt).toISOString() });
    } else {
      sources.push({ id: `espn-st:${l.path}`, name: `ESPN · ${l.name} puan durumu`, kind: 'standings', ok: false, stale: false, error: String(r.reason && r.reason.message || r.reason), fetchedAt: null });
    }
  });
  attachNotes([...inWin, ...later, ...uefaNext], standings, buzz);
  // Skor ayrıntısı: canlı, biten ve önceki 7 günün futbol maçlarında istatistik tablosu ve gol/kart akışı (en çok 120 maç; biten maçlar 6 saat önbellekte)
  const detailFor = [...live, ...results, ...earlier].filter((m) => m.sport === 'football' && (m.status === 'live' || m.status === 'post') && /^soccer\//.test(m.league || '') && /^espn-/.test(m.id)).slice(0, 320);
  let detOk = 0, detErr = 0;
  for (let i = 0; i < detailFor.length; i += 8) {
    await Promise.all(detailFor.slice(i, i + 8).map(async (m) => {
      try { const d = await espn.loadMatchStats(m.league, m.id.slice(5), m.status === 'live'); if (d.stats.length) m.stats = d.stats; if (d.events.length) m.events = d.events; detOk++; } catch { detErr++; }
    }));
  }
  if (detailFor.length) sources.push({ id: 'espn-summary', name: `ESPN · maç istatistikleri (${detOk}/${detailFor.length})`, kind: 'details', ok: detErr === 0, stale: false, error: detErr ? `${detErr} maç alınamadı` : null, fetchedAt: new Date().toISOString() });
  // Sezon arasındaki ligler (ör. MLB): penceresinde maç yoksa sıradaki maç günü yazılır
  const seasonNotes = [];
  for (const l of espn.LEAGUES.filter((x) => x.seasonNote && !inWin.some((e) => e.league === x.path))) {
    try {
      const d = await espn.nextEventDate(l);
      seasonNotes.push({ name: l.name, sport: l.sport, note: d ? `sezon arası; sıradaki maç ${new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(d)}` : 'şu an maç yok' });
    } catch { /* not yazılmaz */ }
  }
  // Günün Yorumu (08:00): Türkçe haberlerdeki anılma sayısı ilgi puanına katılır.
  const trBuzz = computeBuzz(inWin, scoredNews.filter((n) => n.lang === 'tr'), 500);
  const daily = makeDaily(prevDaily !== undefined ? prevDaily : memDaily, inWin, trBuzz, now);
  memDaily = daily;

  const anyLive = live.length > 0;
  const soon = upcoming.some((e) => e.status === 'pre' && t(e) - nowMs < 20 * 60e3);
  const failed = sources.filter((s) => !s.ok);

  // Haberin tam metni yayımlanmaz: başlık, kaynağın RSS'te verdiği kısa giriş cümlesi, kaynak, saat ve bağlantı.
  const bare = ({ relevant, ...n }) => n;
  return {
    generatedAt: now.toISOString(),
    timeZone: TZ,
    window: { from: win.from.toISOString(), to: win.to.toISOString() },
    refreshInSec: anyLive || soon ? 60 : 300,
    sportOrder: SPORT_ORDER,
    matches: { live, upcoming, results, later, earlier, uefaNext },
    oddsAt,
    oddsSource: betco.SOURCE,
    uefaInfo,
    leagueInfo,
    teams: teamCatalog,
    highlights: highlights.map(bare),
    moreNews: more.map(bare),
    buzz,
    daily,
    sources,
    seasonNotes,
    trNames: TR_NAMES, // tarayıcıda açılan maç ayrıntılarındaki takım adları için
    notConnected: NOT_CONNECTED.concat(
      [{ name: 'Sultanlar Ligi (kadınlar)', sport: 'volleyball', note: 'ücretsiz ve güvenilir skor kaynağı yok' },
        { name: 'Türkiye Hentbol Süper Ligi', sport: 'handball', note: 'ücretsiz ve güvenilir skor kaynağı yok' }],
      tsdb.enabled() ? [] : [
        { name: 'Basketbol Süper Ligi', sport: 'basketball', note: 'THESPORTSDB_KEY tanımlanırsa etkinleşir' },
        { name: 'Efeler Ligi tam fikstür', sport: 'volleyball', note: 'ücretsiz veri yalnızca sıradaki ve son maçı verir; THESPORTSDB_KEY ile tamamı gelir' },
        { name: 'EHF tam fikstür', sport: 'handball', note: 'ücretsiz veri lig başına yalnızca sıradaki ve son maçı verir' },
      ]),
    warnings: failed.length ? [`${failed.length} veri kaynağına ulaşılamadı veya önbellekteki eski veri kullanılıyor.`] : [],
  };
}

module.exports = { buildBulletin };
