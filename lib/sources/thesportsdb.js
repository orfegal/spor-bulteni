'use strict';
// İsteğe bağlı kaynak: TheSportsDB (Basketbol Süper Ligi, Türkiye voleybol ligi).
// Ücretsiz test anahtarı lig başına yalnızca 1 maç döndürdüğü için eksik/yanıltıcı bir tablo oluşturur;
// bu yüzden kaynak yalnızca THESPORTSDB_KEY (premium) tanımlıysa etkinleşir. Anahtar yalnızca sunucuda tutulur.
const { fetchWithTimeout, cached, zonedParts, TZ } = require('../util');

const KEY = process.env.THESPORTSDB_KEY || '';
const LEAGUES = [
  { id: 4475, name: 'Basketbol Süper Ligi', sport: 'basketball', tier: 72 },
  { id: 4543, name: 'Türkiye Voleybol Ligi', sport: 'other', tier: 48 },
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

async function loadLeague(league, win) {
  const days = [win.from, win.now, win.to].map((d) => { const p = zonedParts(d, TZ); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; });
  const results = await Promise.all([...new Set(days)].map((d) => {
    const url = `https://www.thesportsdb.com/api/v1/json/${KEY}/eventsday.php?d=${d}&l=${league.id}`;
    return cached(`tsdb:${league.id}:${d}`, 60e3, async () => (await fetchWithTimeout(url)).json());
  }));
  const events = [];
  for (const r of results) for (const e of (r.data && r.data.events) || []) {
    const status = mapStatus(e.strStatus);
    const iso = e.strTimestamp ? `${e.strTimestamp.replace(/Z?$/, '')}Z` : null;
    if (!iso) continue;
    events.push({
      id: `tsdb-${e.idEvent}`, kind: 'versus', sport: league.sport, competition: league.name, tier: league.tier,
      turkishCompetition: true, start: iso, status, statusText: status === 'live' ? e.strStatus : status === 'post' ? 'Bitti' : null,
      home: { name: e.strHomeTeam, fullName: e.strHomeTeam, logo: e.strHomeTeamBadge, score: status === 'pre' ? null : e.intHomeScore, winner: +e.intHomeScore > +e.intAwayScore },
      away: { name: e.strAwayTeam, fullName: e.strAwayTeam, logo: e.strAwayTeamBadge, score: status === 'pre' ? null : e.intAwayScore, winner: +e.intAwayScore > +e.intHomeScore },
      info: e.strVenue ? `📍 ${e.strVenue}` : '', link: `https://www.thesportsdb.com/event/${e.idEvent}`, source: 'TheSportsDB',
    });
  }
  return { events, fetchedAt: Math.min(...results.map((r) => r.fetchedAt)), stale: results.some((r) => r.stale), error: results.map((r) => r.error).filter(Boolean)[0] };
}

module.exports = { LEAGUES, enabled, loadLeague };
