'use strict';
// Maç listesi, saat, durum, skor ve oran kaynağı: BetConstruct (Norabahis) sunucusu, giriş yapılmadan.
// Belgelenmemiş bir arayüzdür ve veri sorgularını yalnızca sitenin kendi Origin başlığıyla yanıtlar; her an
// değişebilir ya da kapanabilir. O durumda bülten ESPN verisiyle ve oransız üretilir.
// Sanal ve simülasyon maçları (Betual, SRL, e-spor) gerçek maç olmadığı için alınmaz.
const { trName } = require('../util');
const { sameName, parse, pickOdds } = require('./oran');

const URL_WS = 'wss://eu-swarm-ws-re.betconstruct.com/';
const SITE_ID = 1877082;
const ORIGIN = 'https://www.norabahis799.com';
const SOURCE = 'Norabahis (BetConstruct)';
const DAYS = 8;
const TIMEOUT = 60000;
const KICKOFF_TOLERANCE = 10 * 60e3;
// İleri tarihli maçlarda kaynakların saati ayrışabiliyor; iki takım da aynıysa aynı maç sayılır
const DATE_TOLERANCE = 36 * 3600e3;

const SPORTS = [
  { id: 1, alias: 'Soccer', sport: 'football', back: DAYS, tier: 20, label: '' },
  { id: 3, alias: 'Basketball', sport: 'basketball', back: 2, tier: 30, label: 'Basketbol' },
  { id: 4, alias: 'Tennis', sport: 'tennis', back: 2, tier: 22, label: 'Tenis' },
  { id: 5, alias: 'Volleyball', sport: 'volleyball', back: 2, tier: 28, label: 'Voleybol' },
  { id: 29, alias: 'Handball', sport: 'handball', back: 2, tier: 24, label: 'Hentbol' },
];
const bySportAlias = new Map(SPORTS.map((s) => [s.alias, s]));

// Betco lig kimliği → ESPN lig yolu (ad, öncelik ve puan durumu oradan gelir)
const LEAGUE_PATH = {
  538: 'soccer/eng.1', 539: 'soccer/eng.2', 545: 'soccer/esp.1', 553: 'soccer/esp.2', 541: 'soccer/ger.1', 542: 'soccer/ger.2',
  543: 'soccer/ita.1', 544: 'soccer/ita.2', 548: 'soccer/fra.1', 549: 'soccer/fra.2', 557: 'soccer/bel.1', 560: 'soccer/por.1',
  1957: 'soccer/ned.1', 2971: 'soccer/ksa.1', 3025: 'soccer/usa.1', 555: 'soccer/sco.1', 556: 'soccer/aut.1', 1884: 'soccer/gre.1',
  566: 'soccer/uefa.champions', 1861: 'soccer/uefa.europa', 18278410: 'soccer/uefa.europa.conf', 27844: 'soccer/uefa.nations',
  18284622: 'soccer/uefa.euroq', 1864: 'soccer/uefa.wchampions', 3013: 'soccer/tur.1', 3014: 'soccer/tur.2',
};
// ESPN listesinde olmayan Türkiye turnuvaları
const TR_EXTRA = { 3015: ['Türkiye Kupası', 76], 9288: ['Türkiye 2. Lig', 50], 9289: ['Türkiye 3. Lig', 40] };

const NOT_REAL = /virtual|betual|\bsrl\b|cyber|e-?sports?\b|outright|special|statistic|baller|\blfl\b|\d ?x ?\d|short football|student|matchday|ballon|\(corners?\)|\(cards?\)|cards and corners/i;
const SUFFIX = [[/\(wom(en)?\)/gi, '(Kadınlar)'], [/\(youth\)/gi, '(Genç)'], [/\(reserves?\)/gi, '(Yedek)'], [/\(amateurs?\)/gi, '(Amatör)']];
// Kaynaktaki yazım hataları ve eksik boşluklar
const tidy = (s) => String(s)
  .replace(/- Women\b/g, '- Kadınlar').replace(/\bBolota\b/g, 'Botola').replace(/Emperors Kupası/g, 'İmparator Kupası')
  .replace(/İskoç Şampiyonası/g, 'Championship').replace(/Emirlikleri (BAE|UAE)\b/g, 'Emirlikleri').replace(/Serisi\./g, 'Serisi,')
  .replace(/(\d)\.(?=[A-ZÇĞİÖŞÜ])/g, '$1. ').replace(/(^| )(\d) Lig\b/g, '$1$2. Lig').replace(/\s*\(/g, ' (')
  .replace(/(\S)-(?=(Sert|Toprak|Çim|Magic)\b)/g, '$1 - ').replace(/\s+/g, ' ').trim();
const doubles = (sport, ...parts) => sport === 'tennis' && /çiftler|doubles|\//i.test(parts.join(' | '));
const hhmm = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });
const teamName = (n) => SUFFIX.reduce((s, [re, to]) => s.replace(re, to), trName(String(n || '').trim())).trim();

// ---------------- Bağlantı ----------------
function connect(language) {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket !== 'function') { reject(new Error('WebSocket desteği yok (Node 22 gerekir)')); return; }
    const ws = new WebSocket(URL_WS, { headers: { Origin: ORIGIN } });
    const waiting = new Map();
    let seq = 0;
    const failAll = (msg) => { for (const w of waiting.values()) w.reject(new Error(msg)); waiting.clear(); reject(new Error(msg)); };
    const ask = (command, params) => new Promise((res, rej) => {
      const rid = `r${++seq}`;
      const timer = setTimeout(() => { waiting.delete(rid); rej(new Error('maç sunucusu zaman aşımı')); }, TIMEOUT);
      waiting.set(rid, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } });
      ws.send(JSON.stringify({ command, params, rid }));
    });
    const close = () => { try { ws.close(); } catch { /* zaten kapalı */ } };
    const opening = setTimeout(() => { failAll('maç sunucusu zaman aşımı'); close(); }, TIMEOUT);
    ws.onopen = () => ask('request_session', { site_id: SITE_ID, language }).then(() => { clearTimeout(opening); resolve({ ask, close }); }, (e) => { clearTimeout(opening); close(); reject(e); });
    ws.onerror = () => failAll('maç sunucusuna bağlanılamadı');
    ws.onclose = () => failAll('maç sunucusu bağlantıyı kapattı');
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      const w = waiting.get(m.rid);
      if (!w) return;
      waiting.delete(m.rid);
      if (m.code !== 0) w.reject(new Error(`maç sunucusu reddetti (kod ${m.code})`)); else w.resolve(m.data);
    };
  });
}

const values = (o) => Object.values(o || {});

// Sunucudan ham veriyi alır: yaklaşan/canlı maçlar, futbol oranları, biten maçlar ve Türkçe lig adları
async function fetchRaw(nowMs) {
  const [en, tr] = await Promise.all([connect('eng'), connect('tur')]);
  try {
    const now = Math.floor(nowMs / 1000);
    const sport = { alias: { '@in': SPORTS.map((s) => s.alias) } };
    const window = { type: { '@in': [0, 1, 2] }, start_ts: { '@gte': now - 6 * 3600, '@lte': now + DAYS * 86400 } };
    const turkey = { region: { alias: 'Turkey' }, sport, game: window };
    const [games, odds, names, trGames] = await Promise.all([
      en.ask('get', { source: 'betting', what: { sport: ['alias'], region: ['alias', 'name'], competition: ['id', 'name'], game: ['id', 'team1_name', 'team2_name', 'start_ts', 'type', 'is_started', 'info'] }, where: { sport, game: window } }),
      en.ask('get', { source: 'betting', what: { game: ['id'], market: ['type', 'base'], event: ['type', 'price'] }, where: { sport: { alias: 'Soccer' }, game: { type: { '@in': [0, 2] }, start_ts: { '@gte': now, '@lte': now + DAYS * 86400 } }, market: { type: { '@in': ['P1XP2', 'OverUnder'] } } } }),
      tr.ask('get', { source: 'betting', what: { region: ['name'], competition: ['id', 'name'] }, where: { sport } }),
      tr.ask('get', { source: 'betting', what: { game: ['id', 'team1_name', 'team2_name'] }, where: turkey }),
    ]);
    // Takım adları Türkçe oturumdan yalnızca Türkiye maçları için alınır (yabancı kulüp adlarını bozabiliyor)
    const trTeams = new Map();
    for (const g of values(trGames && trGames.data && trGames.data.game)) trTeams.set(String(g.id), [g.team1_name, g.team2_name]);
    // Biten maçlar gün gün istenir (sunucu tek yanıtta en çok 9999 kayıt veriyor)
    const results = [];
    for (const s of SPORTS) {
      const ask = (conn) => Promise.all([...Array(s.back).keys()].map((d) => conn.ask('get_result_games', { is_date_ts: 1, from_date: now - (d + 1) * 86400, to_date: now - d * 86400, sport_id: s.id, live: 0 })));
      const [days, trDays] = await Promise.all([ask(en), ask(tr)]);
      const list = (all) => all.flatMap((day) => [].concat((day && day.games && day.games.game) || []));
      for (const g of list(days)) results.push({ ...g, _sport: s });
      for (const g of list(trDays)) if (g.region_alias === 'Turkey') trTeams.set(String(g.game_id), [g.team1_name, g.team2_name]);
    }
    return { games, odds, names, results, trTeams };
  } finally { en.close(); tr.close(); }
}

// ---------------- Biçimlendirme ----------------
function leagueFor(sport, regionAlias, compId, compName, trNames, leagues) {
  const path = sport === 'football' ? LEAGUE_PATH[compId] : (sport === 'basketball' && /^nba$/i.test(compName.trim()) ? 'basketball/nba' : null);
  const known = path && leagues.find((l) => l.path === path);
  if (known) return { league: known.path, competition: known.name, tier: known.tier, turkishCompetition: !!known.turkish, uefa: !!known.uefa || undefined, minor: false };
  if (TR_EXTRA[compId]) return { league: `bc/${compId}`, competition: TR_EXTRA[compId][0], tier: TR_EXTRA[compId][1], turkishCompetition: true, minor: false };
  if (sport === 'basketball' && /euroleague|eurocup/i.test(compName)) return { league: `bc/${compId}`, competition: /eurocup/i.test(compName) ? 'EuroCup' : 'EuroLeague', tier: /eurocup/i.test(compName) ? 58 : 70, turkishCompetition: false, minor: false };
  const n = trNames.get(Number(compId));
  const region = n ? n.region.trim() : regionAlias;
  const name = (n ? n.name : compName).trim();
  const sp = SPORTS.find((s) => s.sport === sport);
  // Aynı adlı liglerin branşlar arasında karışmaması için futbol dışındakilere branş yazılır
  const full = name.includes(region) ? name.replace(new RegExp(`^${sp.label || '$^'}\\s+`), '') : `${region} ${name}`;
  const competition = `${tidy(full)}${sp.label ? ` · ${sp.label}` : ''}`;
  const turkey = /^turkey$/i.test(regionAlias);
  return { league: `bc/${compId}`, competition, tier: turkey && !/u1\d|u2\d|youth|reserve/i.test(compName) ? 45 : sp.tier, turkishCompetition: turkey, minor: !turkey };
}

function clockText(sport, info) {
  const state = String((info && info.current_game_state) || '');
  const set = Number((/^set(\d)/.exec(state) || [])[1]);
  if (/timeout|half|break|pause/i.test(state)) return sport === 'football' ? 'Devre arası' : 'Ara';
  if (!set) return 'Canlı';
  if (sport === 'football') {
    const min = parseInt(info.current_game_time, 10);
    return Number.isFinite(min) && (set === 1 || min > 45) ? `${min}'` : `${set}. yarı`;
  }
  return sport === 'basketball' ? `${set}. periyot` : sport === 'handball' ? `${set}. yarı` : `${set}. set`;
}

// name: ekranda görünen ad; alt: diğer kaynakla eşleştirmede kullanılan İngilizce ad (merge sonunda silinir)
const sideOf = (name, alt, score, other) => ({
  name: teamName(name), short: '', fullName: teamName(name), alt: teamName(alt), teamId: null, form: null, record: null, logo: null,
  score, winner: score !== null && other !== null && Number(score) > Number(other),
});

function event({ id, sport, start, status, statusText, t1, t2, a1 = t1, a2 = t2, s1, s2, info, league }) {
  return {
    id: `bc-${id}`, bc: Number(id), kind: 'versus', sport, ...league, venue: null, facts: undefined,
    start: new Date(start * 1000).toISOString(), status, statusText,
    home: sideOf(t1, a1, s1, s2), away: sideOf(t2, a2, s2, s1), info: info || '', link: null, source: 'Norabahis',
  };
}

// Biten maç skoru: "2:1 (1:0)", "1:1 (0:0)(P 5:4)", "Void" (iptal); boş skor atlanır
function parseResult(scores) {
  const s = String(scores || '').trim();
  if (/^void$/i.test(s)) return { status: 'canceled', statusText: 'İptal', s1: null, s2: null };
  const m = /^(\d+):(\d+)/.exec(s);
  if (!m) return null;
  const pen = /\(P (\d+:\d+)\)/.exec(s);
  return { status: 'post', statusText: pen ? `Penaltılar ${pen[1].replace(':', '-')}` : 'MS', s1: m[1], s2: m[2] };
}

function normalize(raw, leagues, nowMs = Date.now()) {
  const asOf = `${hhmm.format(nowMs)} itibarıyla`; // canlı skor derleme anına aittir
  const trNames = new Map();
  for (const r of values(raw.names && raw.names.data && raw.names.data.region)) for (const c of values(r.competition)) trNames.set(c.id, { region: r.name, name: c.name });
  const odds = new Map();
  for (const g of values(raw.odds && raw.odds.data && raw.odds.data.game)) { const o = pickOdds(g); if (o) odds.set(g.id, o); }

  const out = new Map();
  const listed = new Set(); // bahis listesindeki ligler
  for (const s of values(raw.games && raw.games.data && raw.games.data.sport)) {
    const sp = bySportAlias.get(s.alias); if (!sp) continue;
    for (const r of values(s.region)) for (const c of values(r.competition)) {
      for (const g of values(c.game)) {
        if (!g.team1_name || !g.team2_name || NOT_REAL.test([r.alias, r.name, c.name, g.team1_name, g.team2_name].join(' | ')) || doubles(sp.sport, c.name, g.team1_name, g.team2_name)) continue;
        listed.add(c.id);
        const live = g.type === 1 && !!g.is_started;
        const info = g.info || {};
        const ev = event({
          id: g.id, sport: sp.sport, start: g.start_ts, status: live ? 'live' : 'pre', statusText: live ? `${clockText(sp.sport, info)} · ${asOf}` : null,
          t1: (raw.trTeams.get(String(g.id)) || [])[0] || g.team1_name, t2: (raw.trTeams.get(String(g.id)) || [])[1] || g.team2_name, a1: g.team1_name, a2: g.team2_name, s1: live ? String(info.score1 ?? '0') : null, s2: live ? String(info.score2 ?? '0') : null,
          league: leagueFor(sp.sport, r.alias || '', c.id, c.name || '', trNames, leagues),
        });
        if (!live && odds.has(g.id)) ev.odds = odds.get(g.id);
        out.set(ev.id, ev);
      }
    }
  }
  for (const g of raw.results) {
    const sp = g._sport;
    if (!g.team1_name || !g.team2_name || NOT_REAL.test([g.region_alias, g.region_name, g.competition_name, g.game_name].join(' | '))) continue;
    if (doubles(sp.sport, g.competition_name, g.team1_name, g.team2_name)) continue;
    const res = parseResult(g.scores); if (!res || res.status === 'canceled') continue; // "Void" kayıtları gösterilmez
    const league = leagueFor(sp.sport, g.region_alias || '', g.competition_id, g.competition_name || '', trNames, leagues);
    // Yalnızca sitede listelenen, bilinen ya da Türkiye ligleri; geri kalan binlerce alt lig sonucu alınmaz
    if (league.minor && !listed.has(g.competition_id)) continue;
    const ev = event({ id: g.game_id, sport: sp.sport, start: g.date, status: res.status, statusText: res.statusText, t1: (raw.trTeams.get(String(g.game_id)) || [])[0] || g.team1_name, t2: (raw.trTeams.get(String(g.game_id)) || [])[1] || g.team2_name, a1: g.team1_name, a2: g.team2_name, s1: res.s1, s2: res.s2, league });
    ev.ageLimit = !!league.minor; // alt lig sonuçları yalnızca güncel pencerede gösterilir
    out.set(ev.id, ev);
  }
  return [...out.values()];
}

async function loadMatches(nowMs, leagues) {
  const events = normalize(await fetchRaw(nowMs), leagues, nowMs);
  if (!events.length) throw new Error('maç listesi boş geldi');
  return events;
}

// ---------------- ESPN / diğer kaynaklarla birleştirme ----------------
const bare = ({ alt, ...side }) => side;
const variants = (...names) => [...new Set(names.filter(Boolean))].map(parse);
const sameTeam = (a, b) => {
  const mine = variants(a.name, a.fullName);
  const theirs = variants(b.name, b.fullName, b.alt);
  return mine.some((x) => theirs.some((y) => sameName(x, y)));
};

// Başka kaynaktaki maç ile Betco maçı aynı mı? Basketbolda (NBA) Betco ev sahibi/deplasmanı ters yazabiliyor.
// Aynı ligde aynı saatte bir takım yalnızca bir maç oynar: o durumda tek adın tutması yeterlidir.
function findSame(b, others, pool, used) {
  const t = Date.parse(b.start);
  const near = pool.filter((i) => !used.has(i) && others[i].sport === b.sport && Math.abs(Date.parse(others[i].start) - t) <= DATE_TOLERANCE);
  const exact = (i) => Math.abs(Date.parse(others[i].start) - t) <= KICKOFF_TOLERANCE;
  const straight = (i) => sameTeam(others[i].home, b.home) && sameTeam(others[i].away, b.away);
  const swapped = (i) => b.sport === 'basketball' && sameTeam(others[i].home, b.away) && sameTeam(others[i].away, b.home);
  for (const [test, flip] of [[(i) => exact(i) && straight(i), false], [(i) => exact(i) && swapped(i), true], [straight, false], [swapped, true]]) {
    const found = near.filter(test);
    if (found.length) return { found, flip };
  }
  const oneSide = near.filter((i) => exact(i) && others[i].league === b.league && (sameTeam(others[i].home, b.home) || sameTeam(others[i].away, b.away)));
  return oneSide.length === 1 ? { found: oneSide, flip: false } : null;
}

function combine(e, raw, flip) {
  // Ev sahibi bilgisi diğer kaynaktan alınır; ters yazılmışsa Betco skoru ona göre çevrilir
  const b = flip ? { ...raw, home: raw.away, away: raw.home } : raw;
  // Betco henüz başlamadı diyorsa diğer kaynağın "ertelendi / iptal" bilgisi korunur
  if (b.status === 'pre' && (e.status === 'postponed' || e.status === 'canceled')) return { ...e, bc: b.bc, start: b.start };
  const score = (side, from) => ({ ...side, score: from.score, winner: from.winner });
  const out = { ...e, bc: b.bc, start: b.start, status: b.status, statusText: b.statusText, home: score(e.home, b.home), away: score(e.away, b.away), source: `Norabahis + ${e.source}` };
  if (b.status === 'post' && e.status === 'post' && e.statusText) out.statusText = e.statusText;
  if (b.odds && !flip) out.odds = b.odds;
  return out;
}

// Maç listesinin sahibi Betco'dur. Aynı maç diğer kaynakta da varsa logo, stadyum, golcü ve puan durumu oradan eklenir.
// Betco'nun kapsadığı branş ve tarih aralığında yalnızca diğer kaynakta olan maçlar listeden çıkar (ertelenen/iptal hariç);
// aralığın dışındakiler (ör. aylar sonraki UEFA maçları) ve F1, UFC, MLB olduğu gibi kalır.
function merge(others, betco, nowMs) {
  const covered = new Map(SPORTS.map((s) => [s.sport, s.back]));
  const used = new Set();
  const byTime = [...others.keys()].filter((i) => others[i].kind === 'versus' && covered.has(others[i].sport));
  const out = [];
  for (const b of betco) {
    const same = findSame(b, others, byTime, used);
    if (same) { same.found.forEach((i) => used.add(i)); out.push(combine(others[same.found[0]], b, same.flip)); } else out.push(b);
  }
  others.forEach((e, i) => {
    if (used.has(i)) return;
    const back = covered.get(e.sport);
    const t = Date.parse(e.start);
    const inside = back && e.kind === 'versus' && t >= nowMs - back * 86400e3 && t <= nowMs + DAYS * 86400e3;
    if (!inside || e.status === 'postponed' || e.status === 'canceled') out.push(e);
  });
  return out.map((e) => (e.home && e.home.alt !== undefined ? { ...e, home: bare(e.home), away: bare(e.away) } : e));
}

module.exports = { loadMatches, merge, normalize, parseResult, SOURCE };
