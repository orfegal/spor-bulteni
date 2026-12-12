'use strict';
// Tüm kaynakları paralel toplar, zaman penceresine göre süzer, önceliklendirir ve tek bir bülten nesnesi üretir.
const { bulletinWindow, norm, TZ } = require('./util');
const { matchPriority, scoreNews } = require('./priority');
const espn = require('./sources/espn');
const euroleague = require('./sources/euroleague');
const tsdb = require('./sources/thesportsdb');
const news = require('./sources/news');

const SPORT_ORDER = ['football', 'basketball', 'tennis', 'motorsport', 'other'];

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
    .filter((it) => it.score >= 5)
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
  // Günün öne çıkanları: en fazla 8 haber, en az 15 puan; çeşitlilik için futboldan en fazla 5.
  // Dünya gündemini kaçırmamak için uluslararası kaynaklardan (en az 25 puanlı) 2 haber ayrılır.
  const top = [];
  const perCat = {};
  const add = (it) => { perCat[it.category] = (perCat[it.category] || 0) + 1; top.push(it); };
  const intl = clean.filter((x) => x.lang !== 'tr' && x.score >= 25).slice(0, 2);
  for (const it of clean) {
    if (top.length >= 8 - intl.filter((x) => !top.includes(x)).length || it.score < 15) break;
    if (it.category === 'football' && (perCat.football || 0) >= 5) continue;
    add(it);
  }
  for (const it of intl) if (!top.includes(it) && top.length < 8) add(it);
  top.sort((a, b) => b.score - a.score);
  const topIds = new Set(top.map((x) => x.id));
  return { highlights: top, more: clean.filter((x) => !topIds.has(x.id)).slice(0, 40) };
}

async function buildBulletin(now = new Date()) {
  const win = bulletinWindow(now);
  const sources = [];
  const jobs = [];

  for (const l of espn.LEAGUES) jobs.push({ id: `espn:${l.path}`, name: `ESPN · ${l.name}`, sport: l.sport, kind: 'scores', run: () => espn.loadLeague(l, win) });
  for (const c of euroleague.COMPS) jobs.push({ id: `el:${c.code}`, name: `EuroLeague API · ${c.name}`, sport: 'basketball', kind: 'scores', run: () => euroleague.loadComp(c, win) });
  if (tsdb.enabled()) for (const l of tsdb.LEAGUES) jobs.push({ id: `tsdb:${l.id}`, name: `TheSportsDB · ${l.name}`, sport: l.sport, kind: 'scores', run: () => tsdb.loadLeague(l, win) });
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
  const inWin = events.filter((e) => Number.isFinite(t(e)) && t(e) >= win.from.getTime() && t(e) <= win.to.getTime());
  inWin.forEach((e) => { e.priority = matchPriority(e); });

  const live = inWin.filter((e) => e.status === 'live');
  const upcoming = inWin.filter((e) => (e.status === 'pre' && t(e) >= nowMs - 3 * 3600e3) || e.status === 'postponed' || e.status === 'canceled');
  const results = inWin.filter((e) => e.status === 'post' && t(e) <= nowMs);

  const byPrio = (a, b) => b.priority - a.priority || t(a) - t(b);
  live.sort(byPrio);
  upcoming.sort(byPrio);
  results.sort((a, b) => b.priority - a.priority || t(b) - t(a));

  const { highlights, more } = selectHighlights(newsItems, nowMs);

  const anyLive = live.length > 0;
  const soon = upcoming.some((e) => e.status === 'pre' && t(e) - nowMs < 20 * 60e3);
  const failed = sources.filter((s) => !s.ok);

  return {
    generatedAt: now.toISOString(),
    timeZone: TZ,
    window: { from: win.from.toISOString(), to: win.to.toISOString() },
    refreshInSec: anyLive || soon ? 60 : 300,
    sportOrder: SPORT_ORDER,
    matches: { live, upcoming, results },
    highlights,
    moreNews: more,
    sources,
    notConnected: NOT_CONNECTED.concat(tsdb.enabled() ? [] : [
      { name: 'Basketbol Süper Ligi skorları', sport: 'basketball', note: 'THESPORTSDB_KEY tanımlanırsa etkinleşir' },
      { name: 'Voleybol ligleri skorları', sport: 'other', note: 'THESPORTSDB_KEY tanımlanırsa etkinleşir' },
    ]),
    warnings: failed.length ? [`${failed.length} veri kaynağına ulaşılamadı veya önbellekteki eski veri kullanılıyor.`] : [],
  };
}

module.exports = { buildBulletin };
