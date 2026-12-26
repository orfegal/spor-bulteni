'use strict';
// Maç öncesi futbol oranları (1X2 ve 2,5 alt/üst): BetConstruct oran sunucusu, giriş yapılmadan.
// Belgelenmemiş bir arayüzdür ve sunucu yalnızca sitenin kendi Origin başlığıyla yanıt verir; her an değişebilir
// ya da kapanabilir. O durumda oran gösterilmez; tahmini ya da eski oran hiçbir zaman yazılmaz.
const { trName } = require('../util');

const URL_WS = 'wss://eu-swarm-ws-re.betconstruct.com/';
const SITE_ID = 1877082;
const ORIGIN = 'https://www.norabahis799.com';
const SOURCE = 'Norabahis (BetConstruct)';
const DAYS = 8;
const TIMEOUT = 25000;
const KICKOFF_TOLERANCE = 10 * 60e3;

// Bütün maç öncesi futbol maçlarını tek istekte alır
function fetchGames(nowMs) {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket !== 'function') { reject(new Error('WebSocket desteği yok (Node 22 gerekir)')); return; }
    const ws = new WebSocket(URL_WS, { headers: { Origin: ORIGIN } });
    let done = false;
    const end = (err, val) => {
      if (done) return;
      done = true; clearTimeout(timer);
      try { ws.close(); } catch { /* zaten kapalı */ }
      if (err) reject(err); else resolve(val);
    };
    const timer = setTimeout(() => end(new Error('oran sunucusu zaman aşımı')), TIMEOUT);
    const send = (o) => ws.send(JSON.stringify(o));
    ws.onopen = () => send({ command: 'request_session', params: { site_id: SITE_ID, language: 'eng' }, rid: 's' });
    ws.onerror = () => end(new Error('oran sunucusuna bağlanılamadı'));
    ws.onclose = () => end(new Error('oran sunucusu bağlantıyı kapattı'));
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.rid !== 's' && m.rid !== 'g') return;
      if (m.code !== 0) { end(new Error(`oran sunucusu reddetti (kod ${m.code})`)); return; }
      if (m.rid === 's') {
        const from = Math.floor(nowMs / 1000);
        send({
          command: 'get', rid: 'g', params: {
            source: 'betting',
            what: { game: ['team1_name', 'team2_name', 'start_ts'], market: ['type', 'base'], event: ['type', 'price'] },
            where: { sport: { alias: 'Soccer' }, game: { type: { '@in': [0, 2] }, start_ts: { '@gte': from, '@lte': from + DAYS * 86400 } }, market: { type: { '@in': ['P1XP2', 'OverUnder'] } } },
          },
        });
        return;
      }
      end(null, Object.values((m.data && m.data.data && m.data.data.game) || {}));
    };
  });
}

// ---------------- Takım adı eşleştirme ----------------
const STOP = new Set(['krc', 'kaa', 'kv', 'rsc', 'kvc', 'rfc', 'rkc', 'rcd', 'sv', 'vfb', 'vfl', 'tsg', 'bk', 'if', 'ff', 'nk', 'and', 'fc', 'cf', 'sc', 'afc', 'sk', 'fk', 'ac', 'as', 'ss', 'ssc', 'rc', 'cd', 'ud', 'sd', 'ca', 'club', 'de', 'the', 'calcio', '1', '04', '05', '1899', '1903', '1905', '1907']);
const ALIAS = { utd: 'united', man: 'manchester', st: 'saint', ath: 'athletic', wolves: 'wolverhampton', spurs: 'tottenham', inter: 'internazionale', munchen: 'munich' };
// Genç, kadın ve yedek takımlar iki tarafta da aynı işareti taşımalı
const FLAG = /\b(u1[5-9]|u2[0-3]|women|w|ii|reserves?|b)\b/g;

const plain = (s) => String(s || '').replace(/ı/g, 'i').replace(/İ/g, 'I').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/ø/g, 'o').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
function parse(name) {
  const p = plain(name);
  const flags = (p.match(FLAG) || []).sort().join(',');
  const tokens = p.replace(FLAG, ' ').split(' ').filter((t) => t && !STOP.has(t)).map((t) => ALIAS[t] || t);
  return { flags, tokens };
}
const tokenEq = (a, b) => a === b || (a.length >= 4 && b.startsWith(a)) || (b.length >= 4 && a.startsWith(b));
// Kısa adın bütün sözcükleri uzun adda bulunmalı ("Manchester United" ≠ "Manchester City")
function sameName(a, b) {
  if (!a.tokens.length || !b.tokens.length || a.flags !== b.flags) return false;
  const [s, l] = a.tokens.length <= b.tokens.length ? [a.tokens, b.tokens] : [b.tokens, a.tokens];
  return s.every((x) => l.some((y) => tokenEq(x, y)));
}
const variants = (...names) => [...new Set(names.filter(Boolean))].map(parse);
const sameTeam = (side, bc) => {
  const mine = variants(side.name, side.fullName);
  const theirs = variants(bc, trName(bc));
  return mine.some((a) => theirs.some((b) => sameName(a, b)));
};

function pick(game) {
  const o = {};
  for (const k of Object.values(game.market || {})) {
    const ev = Object.fromEntries(Object.values(k.event || {}).map((v) => [v.type, Number(v.price)]));
    if (k.type === 'P1XP2' && ev.P1 > 1 && ev.X > 1 && ev.P2 > 1) { o.p1 = ev.P1; o.x = ev.X; o.p2 = ev.P2; }
    if (k.type === 'OverUnder' && Number(k.base) === 2.5 && ev.Over > 1 && ev.Under > 1) { o.over = ev.Over; o.under = ev.Under; }
  }
  return o.p1 || o.over ? o : null;
}

// Başlamamış futbol maçlarına m.odds ekler. Saat ve iki takım da tutmuyorsa ya da birden çok aday varsa oran yazılmaz.
async function attachOdds(matches, nowMs) {
  const targets = matches.filter((m) => m.sport === 'football' && m.kind === 'versus' && m.status === 'pre' && Date.parse(m.start) > nowMs);
  targets.forEach((m) => { delete m.odds; });
  if (!targets.length) return { total: 0, matched: 0 };
  const games = await fetchGames(nowMs);
  let matched = 0;
  for (const m of targets) {
    const t = Date.parse(m.start);
    const found = games.filter((g) => Math.abs(g.start_ts * 1000 - t) <= KICKOFF_TOLERANCE && sameTeam(m.home, g.team1_name) && sameTeam(m.away, g.team2_name));
    if (found.length !== 1) continue;
    const odds = pick(found[0]);
    if (odds) { m.odds = odds; matched++; }
  }
  return { total: targets.length, matched };
}

module.exports = { attachOdds, sameName, parse, SOURCE };
