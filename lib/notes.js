'use strict';
// Maç dakikası (38') notlara yazılmaz: anlık görüntüde bayatlar
const liveSt = (m) => (m.statusText && m.statusText !== 'Canlı' && !/^\d+'?(\s*\+\s*\d+'?)?$/.test(m.statusText.trim()) ? m.statusText : '');
// Türkçe maç notları. Yalnızca kaynaklardan gelen doğrulanabilir verilerden kurulur:
// skor, goller, kırmızı kartlar, puan durumu, son 5 maç formu, sezon derecesi ve haber sayısı.
// Hiçbir haber metni çevrilmez veya uydurulmaz. "Veriye göre" cümlesi yalnızca bu sayıların karşılaştırmasıdır.


function formCount(form) {
  if (!form) return null;
  const c = { W: 0, D: 0, L: 0 };
  for (const ch of form.slice(-5)) c[ch]++;
  return { ...c, pts: c.W * 3 + c.D, n: Math.min(5, form.length) };
}

// Basketbol sezon derecesi "15-10" → 15 galibiyet, 10 mağlubiyet
function wl(record) {
  const m = /^(\d+)-(\d+)$/.exec(record || '');
  return m ? { w: Number(m[1]), l: Number(m[2]) } : null;
}

// Karşılaştırma tablosu: [{k: başlık, h: ev sahibi, a: deplasman, best: 'h' | 'a' | ''}]
// Son 5 maç hücresi {W, D, L} nesnesidir; arayüz renkli G/B/M olarak çizer.
const better = (x, y, lowerWins = false) => (x === y ? '' : (lowerWins ? x < y : x > y) ? 'h' : 'a');
function footballCmp(sh, sa, fh, fa) {
  const rows = [];
  if (sh && sa) {
    rows.push({ k: 'Sıra', h: `${sh.rank}.`, a: `${sa.rank}.`, best: better(sh.rank, sa.rank, true) });
    rows.push({ k: 'Puan', h: `${sh.points}${sh.gp ? ` (${sh.gp} maç)` : ''}`, a: `${sa.points}${sa.gp ? ` (${sa.gp} maç)` : ''}`,
      best: sh.gp && sa.gp ? better(sh.points / sh.gp, sa.points / sa.gp) : better(sh.points, sa.points) });
  }
  if (fh && fa) rows.push({ k: 'Son 5 maç', h: { W: fh.W, D: fh.D, L: fh.L }, a: { W: fa.W, D: fa.D, L: fa.L }, best: better(fh.pts, fa.pts) });
  return rows;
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
    return 'Veriye göre: denk maç.';
  }
  if (sp && sf && sp !== sf) return `Veriye göre: puanda ${team(sp)}, formda ${team(sf)} önde.`;
  const dir = sp || sf;
  const what = sp && sf ? 'puan ve form' : sp ? 'puan' : 'form';
  return `Veriye göre: ${team(dir)} önde (${what}).`;
}

function footballNote(m, standings, mentions) {
  const out = [];
  const sh = m.home.teamId ? standings.get(`${m.league}|${m.home.teamId}`) : null;
  const sa = m.away.teamId ? standings.get(`${m.league}|${m.away.teamId}`) : null;
  const fh = formCount(m.home.form); const fa = formCount(m.away.form);
  const goals = (m.facts && m.facts.goals) || []; const reds = (m.facts && m.facts.reds) || [];
  const h = Number(m.home.score); const a = Number(m.away.score);

  if (m.status === 'pre') {
    const cmp = footballCmp(sh, sa, fh, fa); if (cmp.length) m.cmp = cmp;
    const v = verdict(m, sh, sa, fh, fa); if (v) out.push(v);
  } else if (m.status === 'live' || m.status === 'post') {
    const sc = `${m.home.name} ${m.home.score}–${m.away.score} ${m.away.name}`;
    if (m.status === 'live') out.push(`Canlı${liveSt(m) ? ` (${liveSt(m)})` : ''}: ${sc}.`);
    else if (h === a) out.push(`Berabere: ${sc}.`);
    else out.push(`Kazanan: ${h > a ? m.home.name : m.away.name}${/pen/i.test(m.statusText || '') ? ' (penaltılar)' : ''}.`);
    if (goals.length) out.push(`Goller: ${goals.join(', ')}.`);
    else if (m.status === 'post' && h === 0 && a === 0) out.push('Gol yok.');
    if (reds.length) out.push(`Kırmızı kart: ${reds.join(', ')}.`);
    const cmp = footballCmp(sh, sa, null, null); if (cmp.length) m.cmp = cmp;
  }
  if (mentions) out.push(`24 saatte ${mentions} haberde geçti.`);
  return out;
}

function otherNote(m, mentions) {
  const out = [];
  const rh = wl(m.home.record); const ra = wl(m.away.record);
  if (m.status === 'pre') {
    if (rh && ra) m.cmp = [{ k: 'Sezon', h: `${rh.w}G ${rh.l}M`, a: `${ra.w}G ${ra.l}M`, best: better(rh.w / (rh.w + rh.l || 1), ra.w / (ra.w + ra.l || 1)) }];
  } else if ((m.status === 'post' || m.status === 'live') && m.home.score != null) {
    const h = Number(m.home.score); const a = Number(m.away.score);
    const sc = `${m.home.name} ${m.home.score}–${m.away.score} ${m.away.name}`;
    if (m.status === 'live') out.push(`Canlı${liveSt(m) ? ` (${liveSt(m)})` : ''}: ${sc}.`);
    else out.push(h === a ? `Bitti: ${sc}.` : `Kazanan: ${h > a ? m.home.name : m.away.name}.`);
    if (m.info && /^(En skorer|Setler)/.test(m.info)) out.push(`${m.info}.`);
  }
  if (mentions) out.push(`24 saatte ${mentions} haberde geçti.`);
  return out;
}

// matches: tüm maçlar; standings: Map("lig|takımId" → satır); buzz: [{id, mentions}]
function attachNotes(matches, standings, buzz) {
  const men = new Map((buzz || []).map((b) => [b.id, b.mentions]));
  for (const m of matches) {
    if (m.kind !== 'versus') continue;
    const note = m.sport === 'football' ? footballNote(m, standings, men.get(m.id)) : otherNote(m, men.get(m.id));
    if (note.length || m.cmp) m.note = note;
  }
}

module.exports = { attachNotes };
