'use strict';
// EuroLeague / EuroCup resmî açık API'si (api-live.euroleague.net, anahtar gerektirmez).
const { fetchWithTimeout, cached, trName } = require('../util');
// EuroLeague'in kısa adları ("Crvena", "Real", "Efes") yerine okurun tanıdığı adlar; sponsor adları eklenmez
const EL_NAMES = {
  Crvena: 'Kızılyıldız', Efes: 'Anadolu Efes', Milan: 'Olimpia Milano', Real: 'Real Madrid', Barca: 'Barcelona',
  Bayern: 'Bayern Münih', Maccabi: 'Maccabi Tel Aviv', Hapoel: 'Hapoel Tel Aviv', Paris: 'Paris Basketball',
  Dubai: 'Dubai Basketball', Virtus: 'Virtus Bologna', Zalgiris: 'Žalgiris', Valencia: 'Valencia Basket',
};
const roundTr = (r) => String(r || '').replace(/^Round (\d+)$/, '$1. Hafta');

const COMPS = [
  { code: 'E', name: 'EuroLeague', tier: 57, site: 'https://www.euroleaguebasketball.net/euroleague/' },
  { code: 'U', name: 'EuroCup', tier: 45, site: 'https://www.euroleaguebasketball.net/eurocup/' },
];

// Sezon Temmuz'da başlar: 2026-27 sezonu → E2026
const seasonCode = (code, now) => `${code}${now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1}`;
const LIVE_WINDOW_MS = 2.75 * 3600e3; // bir basketbol maçının olağan süresi + pay

function normalize(comp, g, now) {
  const start = new Date(g.utcDate);
  let status = 'pre';
  let statusText = null;
  const hs = g.local && g.local.score; const as = g.road && g.road.score;
  if (g.played) { status = 'post'; statusText = 'Bitti'; }
  else if (now >= start && now - start < LIVE_WINDOW_MS) {
    status = 'live';
    // Bu uç nokta canlı skoru gecikmeli güncelleyebilir; skor yoksa açıkça belirtilir.
    statusText = hs || as ? 'Canlı' : 'Başladı · skor maç sonunda';
  }
  const quarters = (s) => {
    const p = s && s.partials; if (!p) return null;
    return [p.partials1, p.partials2, p.partials3, p.partials4].filter((x) => x !== undefined && x !== null);
  };
  let info = `${roundTr(g.roundAlias)}${g.venue && g.venue.name ? ` · 📍 ${g.venue.name}` : ''}`.replace(/^ · /, '');
  if (status === 'post') {
    const ql = quarters(g.local), qr = quarters(g.road);
    if (ql && qr && ql.length) info = `${roundTr(g.roundAlias)} · Periyotlar: ${ql.map((v, i) => `${v}-${qr[i]}`).join(', ')}`;
  }
  const side = (s) => ({
    name: (() => { const n = s.club.editorialName || s.club.abbreviatedName || s.club.name; return EL_NAMES[n] || trName(n); })(),
    fullName: trName(s.club.name),
    logo: s.club.images && s.club.images.crest,
    score: status === 'pre' || (!hs && !as && status === 'live') ? null : String(s.score ?? ''),
    winner: status === 'post' && s.score > (s === g.local ? g.road.score : g.local.score),
  });
  return {
    id: `el-${g.identifier}`,
    kind: 'versus',
    sport: 'basketball',
    competition: comp.name,
    tier: comp.tier,
    start: g.utcDate,
    status,
    statusText,
    home: side(g.local),
    away: side(g.road),
    info,
    link: comp.site,
    source: 'EuroLeague resmî API',
  };
}

async function loadComp(comp, win) {
  const url = `https://api-live.euroleague.net/v2/competitions/${comp.code}/seasons/${seasonCode(comp.code, win.now)}/games`;
  const r = await cached(url, 90e3, async () => {
    const j = await (await fetchWithTimeout(url, { timeout: 20000 })).json();
    // Bellekte yalnızca ±3 günlük maçlar tutulur (tam sezon listesi ~750 KB).
    const lo = win.now.getTime() - 3 * 86400e3, hi = win.now.getTime() + 3 * 86400e3;
    return (j.data || []).filter((g) => { const t = Date.parse(g.utcDate); return t >= lo && t <= hi; });
  });
  return { events: r.data.map((g) => normalize(comp, g, win.now)), fetchedAt: r.fetchedAt, stale: r.stale, error: r.error };
}

module.exports = { COMPS, loadComp };
