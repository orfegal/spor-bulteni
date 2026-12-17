'use strict';
// "Günün Yorumu": her gün 08:00'de (TSİ) bir kez hazırlanır ve gün boyunca sabit kalır.
// O günün futbol maçlarının hepsi için veriye dayalı Türkçe yorum saklanır; ziyaretçinin favorileri tarayıcıda öne alınır.
// Favori yoksa "Türkiye'de günün en çok ilgi gören maçları" gösterilir. İlgi puanı bahis oynanma verisi DEĞİLDİR:
// Türk takımı/Süper Lig önceliği, ligin önemi ve son 24 saatte Türkçe haberlerde anılma sayısından hesaplanır.
const { TZ, ymd } = require('./util');

const DAILY_HOUR = 8;
const hourOf = (d) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(d));
const hm = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });

function commentary(m, trMentions) {
  const t = (m.note || []).filter((x) => !/haberde anıldı/.test(x));
  const out = [];
  if (m.status === 'pre') out.push(...t);
  else out.push(`${m.competition}: ${m.home.name} – ${m.away.name}, ${hm.format(new Date(m.start))} (TSİ).`, ...t);
  if (trMentions) out.push(`Türkçe spor basınında son 24 saatte ${trMentions} haberde yer aldı.`);
  if (m.turkish && !m.turkishCompetition) out.push('Türk temsilcisinin Avrupa maçı.');
  return out;
}

// prev: bir önceki üretimdeki daily (varsa). Aynı gün için 08:00 sonrası üretilmişse aynen korunur.
function makeDaily(prev, matches, trBuzz, now = new Date()) {
  const today = ymd(now, TZ);
  if (prev && prev.date === today) return prev;
  if (hourOf(now) < DAILY_HOUR) return prev && prev.date ? prev : null; // 08:00'den önce: dünkü yorum korunur, arayüz geri sayım gösterir
  const trMen = new Map((trBuzz || []).map((b) => [b.id, b.mentions]));
  const items = matches
    .filter((m) => m.sport === 'football' && m.kind === 'versus' && ymd(new Date(m.start), TZ) === today && m.status !== 'canceled')
    .map((m) => ({
      id: m.id,
      start: m.start,
      competition: m.competition,
      sport: m.sport,
      kind: 'versus',
      turkish: !!m.turkish,
      home: { name: m.home.name, fullName: m.home.fullName },
      away: { name: m.away.name, fullName: m.away.fullName },
      interest: Math.round(m.priority + 6 * (trMen.get(m.id) || 0)),
      text: commentary(m, trMen.get(m.id)),
    }))
    .sort((a, b) => b.interest - a.interest || Date.parse(a.start) - Date.parse(b.start));
  return { date: today, generatedAt: now.toISOString(), hour: DAILY_HOUR, items };
}

module.exports = { makeDaily, DAILY_HOUR };
