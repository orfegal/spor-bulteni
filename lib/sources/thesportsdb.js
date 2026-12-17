'use strict';
// TheSportsDB (Basketbol Süper Ligi, Efeler Ligi).
// THESPORTSDB_KEY (premium) tanımlıysa günün tüm maçları gelir. Anahtar yalnızca sunucuda tutulur.
// Anahtar yoksa yalnızca voleybol için herkese açık test anahtarı ("123") kullanılır: lig başına yalnızca
// sıradaki ve son maç gelir; bu maçlar arayüzde "ücretsiz veri" notuyla, tam fikstür gibi gösterilmeden yer alır.
const { fetchWithTimeout, cached, zonedParts, TZ } = require('../util');

const KEY = process.env.THESPORTSDB_KEY || '';
const LEAGUES = [
  { id: 4475, name: 'Basketbol Süper Ligi', sport: 'basketball', tier: 72 },
  { id: 4543, name: 'Efeler Ligi (Erkekler)', sport: 'volleyball', tier: 50, freeLimited: true },
  // Hentbol: varsayılan olarak kapalı branş
  { id: 4980, name: 'EHF Şampiyonlar Ligi (Hentbol)', sport: 'handball', tier: 26, freeLimited: true },
  { id: 5275, name: 'EHF Avrupa Ligi (Hentbol)', sport: 'handball', tier: 22, freeLimited: true },
];
const enabled = () => KEY.length > 0 && KEY !== '3' && KEY !== '123';

function mapStatus(s) {
  const v = String(s || '').toUpperCase();
  if (!v || v === 'NS' || v === 'NOT STARTED' || v === 'TBD') return 'pre';
  if (['FT', 'AOT', 'MATCH FINISHED', 'FINISHED', 'AET', 'AP'].includes(v)) return 'post';
  if (v.includes('POSTP')) return 'postponed';
  if (v.includes('CANC') || v.includes('ABD')) return 'canceled';
  return 'live';
}

const cleanName = (s) => String(s || '').replace(/\s+Volleyball$/i, '');
// Favori seçiminde futbol takımıyla karışmasın diye tam ad branşı da taşır (ör. "Galatasaray (Voleybol)")
const fullName = (league, s) => (league.sport === 'volleyball' ? `${cleanName(s)} (Voleybol)` : cleanName(s));
function mapEvent(league, e, extra = {}) {
  const status = mapStatus(e.strStatus);
  const iso = e.strTimestamp ? `${e.strTimestamp.replace(/Z?$/, '')}Z` : null;
  if (!iso) return null;
  return {
    id: `tsdb-${e.idEvent}`, kind: 'versus', sport: league.sport, competition: league.name, tier: league.tier,
    turkishCompetition: true, start: iso, status, statusText: status === 'live' ? e.strStatus : status === 'post' ? 'Bitti' : null,
    home: { name: cleanName(e.strHomeTeam), fullName: fullName(league, e.strHomeTeam), logo: e.strHomeTeamBadge, score: status === 'pre' ? null : e.intHomeScore, winner: +e.intHomeScore > +e.intAwayScore },
    away: { name: cleanName(e.strAwayTeam), fullName: fullName(league, e.strAwayTeam), logo: e.strAwayTeamBadge, score: status === 'pre' ? null : e.intAwayScore, winner: +e.intAwayScore > +e.intHomeScore },
    info: e.strVenue ? `📍 ${e.strVenue}` : '', link: `https://www.thesportsdb.com/event/${e.idEvent}`, source: 'TheSportsDB', ...extra,
  };
}

// Anahtarsız (sınırlı) mod: sıradaki ve son maç; 30 dk önbellek. "wide": günün penceresi dışında olsa da listelenir.
async function loadLimited(league) {
  const base = 'https://www.thesportsdb.com/api/v1/json/123';
  const results = await Promise.all(['eventsnextleague', 'eventspastleague'].map((ep) => {
    const url = `${base}/${ep}.php?id=${league.id}`;
    return cached(url, 30 * 60e3, async () => (await fetchWithTimeout(url)).json());
  }));
  const events = [];
  for (const r of results) for (const e of (r.data && (r.data.events || r.data.results)) || []) {
    const ev = mapEvent(league, e, { wide: true, limited: true }); if (ev) events.push(ev);
  }
  return { events, fetchedAt: Math.min(...results.map((r) => r.fetchedAt)), stale: results.some((r) => r.stale), error: results.map((r) => r.error).filter(Boolean)[0] };
}

async function loadLeague(league, win) {
  const days = [win.from, win.now, win.to].map((d) => { const p = zonedParts(d, TZ); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; });
  const results = await Promise.all([...new Set(days)].map((d) => {
    const url = `https://www.thesportsdb.com/api/v1/json/${KEY}/eventsday.php?d=${d}&l=${league.id}`;
    return cached(`tsdb:${league.id}:${d}`, 60e3, async () => (await fetchWithTimeout(url)).json());
  }));
  const events = [];
  for (const r of results) for (const e of (r.data && r.data.events) || []) { const ev = mapEvent(league, e); if (ev) events.push(ev); }
  return { events, fetchedAt: Math.min(...results.map((r) => r.fetchedAt)), stale: results.some((r) => r.stale), error: results.map((r) => r.error).filter(Boolean)[0] };
}

module.exports = { LEAGUES, enabled, loadLeague, loadLimited };
