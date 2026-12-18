'use strict';
// ESPN herkese açık skor tablosu uç noktaları (anahtar gerektirmez).
// Not: Resmî olarak belgelenmiş bir API değildir; yapı değişirse bu kaynak hata verir ve arayüzde bildirilir.
const { fetchWithTimeout, cached, ymd, trName } = require('../util');

const BASE = 'https://site.api.espn.com/apis/site/v2/sports';

// tier: önceliklendirme taban puanı (bkz. lib/priority.js)
const LEAGUES = [
  { path: 'soccer/tur.1', sport: 'football', name: 'Türkiye Süper Lig', standings: true, tier: 100, turkish: true },
  { path: 'soccer/tur.2', sport: 'football', name: 'Türkiye 1. Lig', standings: true, tier: 74, turkish: true },
  // uefa: UEFA sekmesinde toplanır; 7 günde maç yoksa sıradaki maç günü (en çok 4 ay ilerisi) gösterilir
  { path: 'soccer/uefa.champions', sport: 'football', name: 'UEFA Şampiyonlar Ligi', standings: true, tier: 88, uefa: true },
  { path: 'soccer/uefa.europa', sport: 'football', name: 'UEFA Avrupa Ligi', standings: true, tier: 84, uefa: true },
  { path: 'soccer/uefa.europa.conf', sport: 'football', name: 'UEFA Konferans Ligi', standings: true, tier: 80, uefa: true },
  { path: 'soccer/uefa.euroq', sport: 'football', name: 'EURO 2028 Elemeleri', standings: true, tier: 86, uefa: true },
  { path: 'soccer/uefa.nations', sport: 'football', name: 'UEFA Uluslar Ligi', standings: true, tier: 78, uefa: true },
  { path: 'soccer/uefa.super_cup', sport: 'football', name: 'UEFA Süper Kupa', tier: 82, uefa: true, single: true },
  { path: 'soccer/uefa.wchampions', sport: 'football', name: 'UEFA Kadınlar Şampiyonlar Ligi', standings: true, tier: 52, uefa: true },
  { path: 'soccer/eng.1', sport: 'football', name: 'İngiltere Premier Lig', standings: true, tier: 70 },
  { path: 'soccer/esp.1', sport: 'football', name: 'İspanya La Liga', standings: true, tier: 68 },
  { path: 'soccer/ger.1', sport: 'football', name: 'Almanya Bundesliga', standings: true, tier: 63 },
  { path: 'soccer/ita.1', sport: 'football', name: 'İtalya Serie A', standings: true, tier: 63 },
  { path: 'soccer/fra.1', sport: 'football', name: 'Fransa Ligue 1', standings: true, tier: 58 },
  // Diğer ligler: Maçlar'daki Lig çubuğunda sekme olarak durur; maçı yoksa sıradaki maç tarihi uyarı olarak çıkar
  { path: 'soccer/por.1', sport: 'football', name: 'Portekiz Liga', standings: true, tier: 50 },
  { path: 'soccer/ned.1', sport: 'football', name: 'Hollanda Eredivisie', standings: true, tier: 50 },
  { path: 'soccer/ksa.1', sport: 'football', name: 'Suudi Arabistan Pro Lig', standings: true, tier: 46 },
  { path: 'soccer/eng.2', sport: 'football', name: 'İngiltere Championship', standings: true, tier: 46 },
  { path: 'soccer/bel.1', sport: 'football', name: 'Belçika Pro Lig', standings: true, tier: 44 },
  { path: 'soccer/gre.1', sport: 'football', name: 'Yunanistan Süper Lig', standings: true, tier: 44 },
  { path: 'soccer/sco.1', sport: 'football', name: 'İskoçya Premiership', standings: true, tier: 42 },
  { path: 'soccer/ger.2', sport: 'football', name: 'Almanya 2. Bundesliga', standings: true, tier: 40 },
  { path: 'soccer/bra.1', sport: 'football', name: 'Brezilya Serie A', standings: true, tier: 40 },
  { path: 'soccer/esp.2', sport: 'football', name: 'İspanya LaLiga 2', standings: true, tier: 38 },
  { path: 'soccer/ita.2', sport: 'football', name: 'İtalya Serie B', standings: true, tier: 38 },
  { path: 'soccer/aut.1', sport: 'football', name: 'Avusturya Bundesliga', standings: true, tier: 38 },
  { path: 'soccer/fra.2', sport: 'football', name: 'Fransa Ligue 2', standings: true, tier: 36 },
  { path: 'soccer/den.1', sport: 'football', name: 'Danimarka Superliga', standings: true, tier: 36 },
  { path: 'soccer/rus.1', sport: 'football', name: 'Rusya Premier Lig', standings: true, tier: 36 },
  { path: 'soccer/arg.1', sport: 'football', name: 'Arjantin Liga Profesional', standings: true, tier: 36 },
  { path: 'soccer/usa.1', sport: 'football', name: 'ABD MLS', standings: true, tier: 34 },
  { path: 'basketball/nba', sport: 'basketball', name: 'NBA (ABD Basketbol Ligi)', tier: 56 },
  { path: 'tennis/atp', sport: 'tennis', name: 'ATP Tenis (Erkekler)', tier: 45, kind: 'tennis' },
  { path: 'tennis/wta', sport: 'tennis', name: 'WTA Tenis (Kadınlar)', tier: 42, kind: 'tennis' },
  { path: 'racing/f1', sport: 'motorsport', name: 'Formula 1', tier: 60, kind: 'racing' },
  { path: 'mma/ufc', sport: 'other', name: 'UFC (Karma Dövüş)', tier: 40, kind: 'mma' },
  // Varsayılan olarak kapalı branş (Tercihlerim'den açılır); sezon arasında sıradaki maç tarihi gösterilir
  { path: 'baseball/mlb', sport: 'baseball', name: 'MLB (ABD Beyzbol Ligi)', tier: 30, seasonNote: true },
];

const STATUS_TR = {
  FT: 'MS', 'Full Time': 'MS', Final: 'Bitti', HT: 'İY', Halftime: 'Devre arası', AET: 'Uzatmalarda bitti',
  'FT-Pens': 'Penaltılarla bitti', Postponed: 'Ertelendi', Canceled: 'İptal', Abandoned: 'Tatil edildi',
  'End of Period': 'Periyot sonu', 'Final/OT': 'Uzatmada bitti',
  '1st': '1. set', '2nd': '2. set', '3rd': '3. set', '4th': '4. set', '5th': '5. set',
};
const tr = (s) => STATUS_TR[s] || s;

function mapStatus(st) {
  const t = (st && st.type) || {};
  const name = t.name || '';
  if (/POSTPONED/.test(name)) return 'postponed';
  if (/CANCEL|ABANDON|FORFEIT/.test(name)) return 'canceled';
  if (t.state === 'in') return 'live';
  if (t.state === 'post') return 'post';
  return 'pre';
}

const linkOf = (links) => {
  const l = (links || []).find((x) => (x.rel || []).includes('summary')) || (links || [])[0];
  return l ? l.href : null;
};

function footballFacts(c, status) {
  if (status !== 'live' && status !== 'post') return { goals: [], reds: [] };
  const goals = (c.details || []).filter((d) => d.scoringPlay && !d.shootout).map((d) => {
    const who = d.athletesInvolved && d.athletesInvolved[0] ? d.athletesInvolved[0].shortName || d.athletesInvolved[0].displayName : '';
    const tag = d.ownGoal ? ' (k.k.)' : d.penaltyKick ? ' (p)' : '';
    return `${who} ${d.clock ? d.clock.displayValue : ''}${tag}`.trim();
  });
  const reds = (c.details || []).filter((d) => d.redCard).map((d) => {
    const who = d.athletesInvolved && d.athletesInvolved[0] ? d.athletesInvolved[0].shortName || d.athletesInvolved[0].displayName : '';
    return `${who} ${d.clock ? d.clock.displayValue : ''}`.trim();
  });
  return { goals, reds };
}

function footballInfo(c, status) {
  const parts = [];
  const { goals, reds } = footballFacts(c, status);
  if (goals.length) parts.push(`⚽ ${goals.join(', ')}`);
  if (reds.length) parts.push(`🟥 ${reds.join(', ')}`);
  if (!parts.length && c.venue && c.venue.fullName) parts.push(`📍 ${c.venue.fullName}`);
  return parts.join(' · ');
}

function basketballInfo(c, status) {
  const parts = [];
  const note = (c.notes || []).map((n) => n.headline).filter(Boolean)[0];
  if (note) parts.push(note);
  if (status !== 'pre') {
    const leaders = c.competitors.map((t) => {
      const pts = (t.leaders || []).find((l) => l.name === 'points' || l.abbreviation === 'PTS') || (t.leaders || [])[0];
      const top = pts && pts.leaders && pts.leaders[0];
      return top ? `${top.athlete.shortName} ${top.displayValue}` : null;
    }).filter(Boolean);
    if (leaders.length) parts.push(`En skorer: ${leaders.join(' · ')}`);
  } else if (c.venue && c.venue.fullName) {
    parts.push(`📍 ${c.venue.fullName}`);
  }
  return parts.join(' · ');
}

// Takımlar tam adlarıyla gösterilir (ör. "C Palace" yerine "Crystal Palace"); kısa ad yalnızca haber eşleştirmede kullanılır.
const side = (t) => ({
  name: trName((t.team && (t.team.displayName || t.team.shortDisplayName)) || (t.athlete && t.athlete.displayName) || '?'),
  short: trName((t.team && t.team.shortDisplayName) || ''),
  teamId: t.team && t.team.id ? String(t.team.id) : null,
  form: typeof t.form === 'string' && /^[WDL]{1,10}$/.test(t.form) ? t.form : null,
  record: t.records && t.records[0] && t.records[0].summary ? t.records[0].summary : null,
  fullName: trName((t.team && t.team.displayName) || (t.athlete && t.athlete.displayName) || '?'),
  logo: (t.team && t.team.logo) || (t.athlete && t.athlete.flag && t.athlete.flag.href) || null,
  score: t.score !== undefined && t.score !== '' ? String(t.score) : null,
  winner: !!t.winner,
});

function teamEvents(league, data) {
  return (data.events || []).map((e) => {
    const c = e.competitions[0];
    const status = mapStatus(c.status || e.status);
    const home = c.competitors.find((x) => x.homeAway === 'home') || c.competitors[0];
    const away = c.competitors.find((x) => x.homeAway === 'away') || c.competitors[1];
    const st = (c.status || e.status).type;
    return {
      id: `espn-${e.id}`,
      kind: 'versus',
      sport: league.sport,
      competition: league.name,
      league: league.path,
      tier: league.tier,
      turkishCompetition: !!league.turkish,
      uefa: !!league.uefa || undefined,
      venue: c.venue && c.venue.fullName ? c.venue.fullName : null,
      facts: league.sport === 'football' ? footballFacts(c, status) : undefined,
      start: c.date || e.date,
      status,
      statusText: status === 'live' ? tr(st.shortDetail) : status === 'post' ? tr(st.shortDetail) : status === 'pre' ? null : tr(st.description),
      home: { ...side(home), score: status === 'pre' ? null : side(home).score },
      away: { ...side(away), score: status === 'pre' ? null : side(away).score },
      info: league.sport === 'football' ? footballInfo(c, status) : basketballInfo(c, status),
      link: linkOf(e.links),
      source: 'ESPN',
    };
  });
}

function tennisEvents(league, data) {
  const out = [];
  for (const e of data.events || []) {
    for (const g of e.groupings || []) {
      const gname = (g.grouping && g.grouping.displayName) || '';
      // Yalnızca tekler (çiftler Türkiye'de düşük ilgi görür).
      if (/doubles/i.test(gname)) continue;
      for (const c of g.competitions || []) {
        const status = mapStatus(c.status);
        const [a, b] = c.competitors;
        if (!a || !b) continue;
        const sets = (t) => (t.linescores || []).filter((s) => s.winner).length;
        const setLine = (a.linescores || []).map((s, i) => {
          const o = (b.linescores || [])[i] || {};
          return `${s.value}-${o.value ?? ''}`;
        }).join(' ');
        const rank = Math.min(...[a, b].map((t) => (t.curatedRank && t.curatedRank.current) || 999));
        const mk = (t) => ({
          name: t.athlete ? t.athlete.shortName || t.athlete.displayName : '?',
          fullName: t.athlete ? t.athlete.displayName : '?',
          logo: t.athlete && t.athlete.flag ? t.athlete.flag.href : null,
          score: status === 'pre' ? null : String(sets(t)),
          winner: !!t.winner,
          seed: t.curatedRank && t.curatedRank.current,
        });
        out.push({
          id: `espn-${c.id}`,
          kind: 'versus',
          sport: 'tennis',
          league: league.path,
          competition: `${league.name} · ${e.name}`,
          tier: league.tier + (e.major ? 25 : 0) + (rank <= 10 ? 8 : 0),
          start: c.date,
          status,
          statusText: status === 'pre' ? null : tr(c.status.type.shortDetail),
          home: mk(a),
          away: mk(b),
          info: status === 'pre' ? (c.venue && c.venue.court ? `🎾 ${c.venue.court}` : '') : `Setler: ${setLine}`,
          link: linkOf(e.links),
          source: 'ESPN',
        });
      }
    }
  }
  return out;
}

function racingEvents(league, data) {
  const out = [];
  const SESS = { FP1: '1. Antrenman', FP2: '2. Antrenman', FP3: '3. Antrenman', Qual: 'Sıralama', SS: 'Sprint Sıralama', Sprint: 'Sprint', Race: 'Yarış' };
  for (const e of data.events || []) {
    for (const c of e.competitions || []) {
      const status = mapStatus(c.status);
      const abbr = (c.type && c.type.abbreviation) || '';
      const podium = (c.competitors || []).slice().sort((x, y) => (x.order || 99) - (y.order || 99)).slice(0, 3)
        .map((t, i) => ({ pos: i + 1, name: t.athlete ? t.athlete.displayName : '?', logo: t.athlete && t.athlete.flag ? t.athlete.flag.href : null }));
      out.push({
        id: `espn-${c.id}`,
        kind: 'event',
        sport: 'motorsport',
        competition: league.name,
        tier: league.tier + (abbr === 'Race' ? 15 : abbr === 'Qual' ? 5 : 0),
        start: c.date,
        status,
        statusText: status === 'pre' ? null : tr(c.status.type.shortDetail),
        title: `${e.shortName || e.name} – ${SESS[abbr] || abbr || 'Seans'}`,
        podium: status === 'pre' ? [] : podium,
        info: c.venue && c.venue.fullName ? `📍 ${c.venue.fullName}` : '',
        link: linkOf(e.links),
        source: 'ESPN',
      });
    }
  }
  return out;
}

function mmaEvents(league, data) {
  const out = [];
  for (const e of data.events || []) {
    const fights = e.competitions || [];
    // ESPN'de son sıradaki dövüş ana karşılaşmadır; ana kartın üst 3 dövüşü gösterilir.
    fights.slice(-3).reverse().forEach((c, idx) => {
      const status = mapStatus(c.status);
      const [a, b] = c.competitors;
      if (!a || !b) return;
      const mk = (t) => ({
        name: t.athlete ? t.athlete.displayName : '?', fullName: t.athlete ? t.athlete.displayName : '?',
        logo: t.athlete && t.athlete.flag ? t.athlete.flag.href : null, score: null, winner: !!t.winner,
        record: t.records && t.records[0] ? t.records[0].summary : null,
      });
      const A = mk(a), B = mk(b);
      const info = [idx === 0 ? 'Ana karşılaşma' : null, c.type && c.type.abbreviation,
        A.record && B.record ? `Rekorlar: ${A.record} / ${B.record}` : null].filter(Boolean).join(' · ');
      out.push({
        id: `espn-${c.id}`, kind: 'versus', sport: 'other', competition: e.name, tier: league.tier + (idx === 0 ? 10 : 0),
        start: c.date, status, statusText: status === 'pre' ? null : tr(c.status.type.shortDetail),
        home: A, away: B, info: status === 'post' && (A.winner || B.winner) ? `Kazanan: ${A.winner ? A.name : B.name} · ${info}` : info,
        link: linkOf(e.links), source: 'ESPN',
      });
    });
  }
  return out;
}

/** ESPN gün sınırı ABD Doğu saatine göredir; pencereyi kapsayan tüm ESPN günleri istenir. */
function espnDates(win) {
  const set = new Set();
  for (let t = win.from.getTime(); t <= win.to.getTime(); t += 6 * 3600e3) set.add(ymd(new Date(t), 'America/New_York'));
  set.add(ymd(win.to, 'America/New_York'));
  return [...set];
}

async function loadLeague(league, win) {
  const todayEt = ymd(win.now, 'America/New_York');
  const results = await Promise.all(espnDates(win).map((d) => {
    const ttl = d < todayEt ? 10 * 60e3 : 45e3; // geçmiş günler daha seyrek yenilenir
    const url = `${BASE}/${league.path}/scoreboard?dates=${d}`;
    return cached(url, ttl, async () => (await fetchWithTimeout(url)).json());
  }));
  const parse = league.kind === 'tennis' ? tennisEvents : league.kind === 'racing' ? racingEvents : league.kind === 'mma' ? mmaEvents : teamEvents;
  const seen = new Set();
  const events = [];
  for (const r of results) for (const ev of parse(league, r.data)) if (!seen.has(ev.id)) { seen.add(ev.id); events.push(ev); }
  // Futbolda önceki ve önümüzdeki 7 gün: ESPN tarih aralığı kabul etmiyor, ay sorgusu (dates=YYYYMM) kullanılır; 30 dk önbellek.
  // Bu istek başarısız olursa yalnızca ileri günler eksik kalır.
  if (league.sport === 'football' && win.ahead) {
    const months = new Set([ymd(win.to, 'America/New_York').slice(0, 6), ymd(win.ahead, 'America/New_York').slice(0, 6), ...(win.back ? [ymd(win.back, 'America/New_York').slice(0, 6)] : [])]);
    // UEFA turnuvaları: sıradaki maç günü için 4 ay ilerisi de istenir (6 saat önbellek)
    const far = new Set();
    if (league.uefa) for (let i = 1; i <= 4; i++) { const d = new Date(win.ahead); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + i); const mo = ymd(d, 'America/New_York').slice(0, 6); if (!months.has(mo)) far.add(mo); }
    const extra = await Promise.allSettled([...months, ...far].map((mo) => {
      const url = `${BASE}/${league.path}/scoreboard?dates=${mo}`;
      return cached(url, far.has(mo) ? 6 * 3600e3 : 30 * 60e3, async () => (await fetchWithTimeout(url)).json());
    }));
    for (const r of extra) if (r.status === 'fulfilled') for (const ev of parse(league, r.value.data)) if (!seen.has(ev.id)) { seen.add(ev.id); events.push(ev); }
  }
  return {
    events,
    fetchedAt: Math.min(...results.map((r) => r.fetchedAt)),
    stale: results.some((r) => r.stale),
    error: results.map((r) => r.error).filter(Boolean)[0],
  };
}

// Puan durumu (sıra, puan, G-B-M). Maç notlarında kullanılır; 30 dk önbellek.
async function loadStandings(league) {
  const url = `https://site.api.espn.com/apis/v2/sports/${league.path}/standings`;
  const r = await cached(url, 30 * 60e3, async () => (await fetchWithTimeout(url)).json());
  const table = new Map(); const teams = new Set();
  const groups = (r.data && (r.data.children || [r.data])) || [];
  for (const g of groups) {
    for (const e of (g.standings && g.standings.entries) || []) {
      if (!e.team || !e.team.id) continue;
      if (e.team.displayName) teams.add(trName(e.team.displayName));
      const st = {};
      for (const x of e.stats || []) st[x.name] = Number(x.value);
      if (!Number.isFinite(st.rank) && !Number.isFinite(st.points)) continue;
      table.set(String(e.team.id), { rank: st.rank, points: st.points, w: st.wins, d: st.ties, l: st.losses, gp: st.gamesPlayed });
    }
  }
  return { table, teams: [...teams], fetchedAt: r.fetchedAt, stale: r.stale, error: r.error };
}

// Sezon arası notu: tarihsiz skor tablosu ESPN'de sıradaki maç gününü döndürür (6 saat önbellek)
async function nextEventDate(league) {
  const url = `${BASE}/${league.path}/scoreboard`;
  const r = await cached(url, 6 * 3600e3, async () => (await fetchWithTimeout(url)).json());
  const now = Date.now();
  let ts = ((r.data && r.data.events) || []).map((e) => Date.parse(e.date)).filter((t) => t > now).sort((a, b) => a - b);
  // Tarihsiz uç nokta geçmiş maç gününü verirse sonraki 3 ayın fikstürüne bakılır
  for (let i = 0; i <= 3 && !ts.length; i++) {
    const d = new Date(now); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + i);
    const mu = `${BASE}/${league.path}/scoreboard?dates=${ymd(d, 'America/New_York').slice(0, 6)}`;
    try {
      const m = await cached(mu, 6 * 3600e3, async () => (await fetchWithTimeout(mu)).json());
      ts = ((m.data && m.data.events) || []).map((e) => Date.parse(e.date)).filter((t) => t > now).sort((a, b) => a - b);
    } catch { /* sonraki ay denenir */ }
  }
  return ts.length ? new Date(ts[0]) : null;
}

// Fikstürü henüz açıklanmamış turnuvanın son maçı: tarihsiz skor tablosu (6 saat önbellek)
async function lastEvent(league) {
  const url = `${BASE}/${league.path}/scoreboard`;
  const r = await cached(url, 6 * 3600e3, async () => (await fetchWithTimeout(url)).json());
  const done = teamEvents(league, r.data || {}).filter((e) => e.status === 'post').sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  return done[0] || null;
}

// Maç istatistikleri ve olay akışı (ESPN maç özeti): yalnızca kaynakta olan değerler
const STAT_ROWS = [
  ['possessionPct', 'Topa sahip olma', (v) => `%${Math.round(Number(v))}`],
  ['totalShots', 'Şut'], ['shotsOnTarget', 'İsabetli şut'], ['wonCorners', 'Korner'],
  ['foulsCommitted', 'Faul'], ['yellowCards', 'Sarı kart'], ['redCards', 'Kırmızı kart'],
  ['offsides', 'Ofsayt'], ['saves', 'Kurtarış'],
];
function matchStats(s) {
  const teams = (s.boxscore && s.boxscore.teams) || [];
  const side = (h) => teams.find((t) => t.homeAway === (h ? 'home' : 'away'));
  const H = side(true), A = side(false);
  const val = (t, n) => { const x = t && (t.statistics || []).find((y) => y.name === n); return x ? x.displayValue : null; };
  const stats = [];
  if (H && A) {
    for (const [n, label, fmt] of STAT_ROWS) {
      const h = val(H, n), a = val(A, n);
      if (h == null || a == null || h === '' || a === '') continue;
      stats.push([label, fmt ? fmt(h) : h, fmt ? fmt(a) : a]);
    }
    const pa = (t) => { const ok = Number(val(t, 'accuratePasses')), all = Number(val(t, 'totalPasses')); return all > 0 ? `%${Math.round((ok / all) * 100)}` : null; };
    if (pa(H) && pa(A)) stats.push(['Pas isabeti', pa(H), pa(A)]);
  }
  // Maç başlamadıysa (tüm değerler 0) tablo verilmez
  const any = stats.some(([, h, a]) => !/^%?0$/.test(h) || !/^%?0$/.test(a));
  const homeId = H && H.team && String(H.team.id);
  const events = [];
  for (const k of s.keyEvents || []) {
    const ty = (k.type && k.type.type) || '';
    const ic = k.scoringPlay ? (/own/i.test(ty) ? 'kk' : /penalty/i.test(ty) ? 'pen' : 'gol') : /yellow-red|second-yellow/i.test(ty) ? 'sk' : /red/i.test(ty) ? 'kirmizi' : /yellow/i.test(ty) ? 'sari' : '';
    if (!ic || /shootout/i.test(ty)) continue;
    const p = (k.participants || [])[0];
    events.push({ min: (k.clock && k.clock.displayValue) || '', t: ic, side: k.team && String(k.team.id) === homeId ? 'h' : 'a', p: (p && p.athlete && (p.athlete.shortName || p.athlete.displayName)) || '' });
  }
  return { stats: any ? stats : [], events };
}
async function loadMatchStats(league, eventId, live) {
  const url = `${BASE}/${league}/summary?event=${encodeURIComponent(eventId)}`;
  const r = await cached(url, live ? 4 * 60e3 : 6 * 3600e3, async () => (await fetchWithTimeout(url)).json());
  return matchStats(r.data);
}

module.exports = { LEAGUES, loadLeague, loadStandings, nextEventDate, matchStats, loadMatchStats, lastEvent };
