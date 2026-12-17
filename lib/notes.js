'use strict';
// Türkçe maç notları. Yalnızca kaynaklardan gelen doğrulanabilir verilerden kurulur:
// skor, goller, kırmızı kartlar, puan durumu, son 5 maç formu, sezon derecesi ve haber sayısı.
// Hiçbir haber metni çevrilmez veya uydurulmaz. "Veriye göre" cümlesi yalnızca bu sayıların karşılaştırmasıdır.
const { TZ } = require('./util');

const dayTime = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function formCount(form) {
  if (!form) return null;
  const c = { W: 0, D: 0, L: 0 };
  for (const ch of form.slice(-5)) c[ch]++;
  return { ...c, pts: c.W * 3 + c.D, n: Math.min(5, form.length) };
}
const formText = (f) => `${f.W} galibiyet, ${f.D} beraberlik, ${f.L} mağlubiyet`;
const tableText = (s) => `${s.rank}. sırada (${s.points} puan)`;

// Basketbol sezon derecesi "15-10" → 15 galibiyet, 10 mağlubiyet
function wl(record) {
  const m = /^(\d+)-(\d+)$/.exec(record || '');
  return m ? { w: Number(m[1]), l: Number(m[2]) } : null;
}

// Puan ortalaması ve son 5 maç formu ayrı ayrı karşılaştırılır; cümle yalnızca bu iki sayının söylediğini aktarır.
function verdict(m, sh, sa, fh, fa) {
  const hasP = sh && sa && sh.gp > 2 && sa.gp > 2;
  const hasF = fh && fa && fh.n >= 3 && fa.n >= 3;
  if (!hasP && !hasF) return null;
  const dp = hasP ? sh.points / sh.gp - sa.points / sa.gp : 0;
  const df = hasF ? fh.pts - fa.pts : 0;
  const sp = Math.abs(dp) >= 0.5 ? Math.sign(dp) : 0; // maç başı yarım puan farkı
  const sf = Math.abs(df) >= 4 ? Math.sign(df) : 0;   // son 5 maçta 4+ puan farkı
  const team = (x) => (x > 0 ? m.home.name : m.away.name);
  if (!sp && !sf) {
    const what = hasP && hasF ? 'puan ortalaması ve son 5 maç formu' : hasP ? 'puan ortalaması' : 'son 5 maç formu';
    return `Veriye göre: iki takımın ${what} birbirine yakın; sayılar dengeli bir maça işaret ediyor.`;
  }
  if (sp && sf && sp !== sf) return `Veriye göre: puan ortalamasında ${team(sp)}, son 5 maçta ise ${team(sf)} önde; sayılar net bir üstünlük göstermiyor.`;
  const dir = sp || sf;
  const what = sp && sf ? 'Puan ortalaması ve son 5 maç formu' : sp ? 'Puan ortalaması' : 'Son 5 maç formu';
  return `Veriye göre: ${what} ${team(dir)} lehine; ${team(dir)} kâğıt üzerinde bir adım önde görünüyor.`;
}

function footballNote(m, standings, mentions) {
  const out = [];
  const sh = m.home.teamId ? standings.get(`${m.league}|${m.home.teamId}`) : null;
  const sa = m.away.teamId ? standings.get(`${m.league}|${m.away.teamId}`) : null;
  const fh = formCount(m.home.form); const fa = formCount(m.away.form);
  const goals = (m.facts && m.facts.goals) || []; const reds = (m.facts && m.facts.reds) || [];
  const h = Number(m.home.score); const a = Number(m.away.score);

  if (m.status === 'pre') {
    out.push(`${m.competition} maçında ${m.home.name}, ${m.away.name} takımını ağırlıyor. Başlama: ${dayTime.format(new Date(m.start))} (TSİ)${m.venue ? `, ${m.venue}` : ''}.`);
    if (sh && sa) out.push(`Puan durumu: ${m.home.name} ${tableText(sh)}, ${m.away.name} ${tableText(sa)}.`);
    if (fh && fa) out.push(`Son 5 maç: ${m.home.name} ${formText(fh)}; ${m.away.name} ${formText(fa)}.`);
    const v = verdict(m, sh, sa, fh, fa); if (v) out.push(v);
  } else if (m.status === 'live' || m.status === 'post') {
    const sc = `${m.home.name} ${m.home.score}–${m.away.score} ${m.away.name}`;
    if (m.status === 'live') out.push(`Maç sürüyor (${m.statusText || 'canlı'}): ${sc}.`);
    else if (h === a) out.push(`${m.competition} maçı ${m.home.score}–${m.away.score} berabere bitti: ${sc}.`);
    else out.push(`${m.competition} maçını ${h > a ? m.home.name : m.away.name} kazandı: ${sc}${/pen/i.test(m.statusText || '') ? ' (penaltılarla)' : ''}.`);
    if (goals.length) out.push(`Goller: ${goals.join(', ')}.`);
    else if (m.status === 'post' && h === 0 && a === 0) out.push('Maçta gol sesi çıkmadı.');
    if (reds.length) out.push(`Kırmızı kart: ${reds.join(', ')}.`);
    if (sh && sa) out.push(`Güncel puan durumu: ${m.home.name} ${tableText(sh)}, ${m.away.name} ${tableText(sa)}.`);
  }
  if (mentions) out.push(`Maç son 24 saatte ${mentions} haberde anıldı.`);
  return out;
}

function otherNote(m, mentions) {
  const out = [];
  const rh = wl(m.home.record); const ra = wl(m.away.record);
  if (m.status === 'pre') {
    out.push(`${m.competition}: ${m.home.name} – ${m.away.name}. Başlama: ${dayTime.format(new Date(m.start))} (TSİ).`);
    if (rh && ra) out.push(`Sezon derecesi: ${m.home.name} ${rh.w} galibiyet, ${rh.l} mağlubiyet; ${m.away.name} ${ra.w} galibiyet, ${ra.l} mağlubiyet.`);
  } else if ((m.status === 'post' || m.status === 'live') && m.home.score != null) {
    const h = Number(m.home.score); const a = Number(m.away.score);
    const sc = `${m.home.name} ${m.home.score}–${m.away.score} ${m.away.name}`;
    if (m.status === 'live') out.push(`Karşılaşma sürüyor (${m.statusText || 'canlı'}): ${sc}.`);
    else out.push(h === a ? `Karşılaşma sona erdi: ${sc}.` : `Karşılaşmayı ${h > a ? m.home.name : m.away.name} kazandı: ${sc}.`);
    if (m.info && /^(En skorer|Setler)/.test(m.info)) out.push(`${m.info}.`);
  }
  if (mentions) out.push(`Son 24 saatte ${mentions} haberde anıldı.`);
  return out;
}

// matches: tüm maçlar; standings: Map("lig|takımId" → satır); buzz: [{id, mentions}]
function attachNotes(matches, standings, buzz) {
  const men = new Map((buzz || []).map((b) => [b.id, b.mentions]));
  for (const m of matches) {
    if (m.kind !== 'versus') continue;
    const note = m.sport === 'football' ? footballNote(m, standings, men.get(m.id)) : otherNote(m, men.get(m.id));
    if (note.length) m.note = note;
  }
}

module.exports = { attachNotes };
