'use strict';
// Takım adı eşleştirme ve oran ayıklama yardımcıları (maç kaynağı: lib/sources/betco.js).
// Tahmini ya da eski oran hiçbir zaman yazılmaz.

// ---------------- Takım adı eşleştirme ----------------
const STOP = new Set(['krc', 'kaa', 'kv', 'rsc', 'kvc', 'rfc', 'rkc', 'rcd', 'sv', 'vfb', 'vfl', 'tsg', 'bk', 'if', 'ff', 'nk', 'and', 'fc', 'cf', 'sc', 'afc', 'sk', 'fk', 'ac', 'as', 'ss', 'ssc', 'rc', 'cd', 'ud', 'sd', 'ca', 'club', 'de', 'the', 'calcio', '1', '04', '05', '1899', '1903', '1905', '1907']);
const ALIAS = { utd: 'united', man: 'manchester', st: 'saint', ath: 'athletic', wolves: 'wolverhampton', spurs: 'tottenham', inter: 'internazionale', munchen: 'munich' };
// Genç, kadın ve yedek takımlar iki tarafta da aynı işareti taşımalı
const FLAG = /\b(u1[5-9]|u2[0-3]|women|w|ii|reserves?|b)\b/g;

const plain = (s) => String(s || '').replace(/ı/g, 'i').replace(/İ/g, 'I').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/ø/g, 'o').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
function parse(name) {
  const p = plain(name);
  // Yedek takım işareti kaynaktan kaynağa değişir ("B" / "II")
  const flags = (p.match(FLAG) || []).map((f) => (f === 'b' || /^reserve/.test(f) ? 'ii' : f === 'w' ? 'women' : f)).sort().join(',');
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
function pickOdds(game) {
  const o = {};
  for (const k of Object.values(game.market || {})) {
    const ev = Object.fromEntries(Object.values(k.event || {}).map((v) => [v.type, Number(v.price)]));
    if (k.type === 'P1XP2' && ev.P1 > 1 && ev.X > 1 && ev.P2 > 1) { o.p1 = ev.P1; o.x = ev.X; o.p2 = ev.P2; }
    if (k.type === 'OverUnder' && Number(k.base) === 2.5 && ev.Over > 1 && ev.Under > 1) { o.over = ev.Over; o.under = ev.Under; }
  }
  return o.p1 || o.over ? o : null;
}

module.exports = { sameName, parse, pickOdds };
