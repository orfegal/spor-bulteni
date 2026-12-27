'use strict';
// "Günün Yorumu": her gün 08:00'de (TSİ) bir kez hazırlanır ve gün boyunca sabit kalır.
// O günün futbol maçlarının hepsi için veriye dayalı Türkçe yorum saklanır; ziyaretçinin favorileri tarayıcıda öne alınır.
// Favori yoksa "Türkiye'de günün en çok ilgi gören maçları" gösterilir. İlgi puanı bahis oynanma verisi DEĞİLDİR:
// Türk takımı/Süper Lig önceliği, ligin önemi ve son 24 saatte Türkçe haberlerde anılma sayısından hesaplanır.
const { TZ, ymd } = require('./util');

const DAILY_HOUR = 8;
const hourOf = (d) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(d));

const commentary = (m) => (m.note || []).filter((x) => !/haberde geçti/.test(x));

// prev: bir önceki üretimdeki daily (varsa). Aynı gün için 08:00 sonrası üretilmişse aynen korunur.
function makeDaily(prev, matches, trBuzz, now = new Date()) {
  const today = ymd(now, TZ);
  // Küçük ligler yoruma girmez (bugün daha önce eklendiyse de çıkarılır)
  const minor = new Set(matches.filter((m) => m.minor).map((m) => m.id));
  if (prev && prev.date === today) return { ...prev, items: prev.items.filter((x) => !minor.has(x.id)) };
  if (hourOf(now) < DAILY_HOUR) return prev && prev.date ? prev : null; // 08:00'den önce: dünkü yorum korunur, arayüz geri sayım gösterir
  const trMen = new Map((trBuzz || []).map((b) => [b.id, b.mentions]));
  const items = matches
    .filter((m) => m.sport === 'football' && !m.minor && m.kind === 'versus' && ymd(new Date(m.start), TZ) === today && m.status !== 'canceled')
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
      text: commentary(m),
    }))
    .sort((a, b) => b.interest - a.interest || Date.parse(a.start) - Date.parse(b.start));
  return { date: today, generatedAt: now.toISOString(), hour: DAILY_HOUR, items };
}

module.exports = { makeDaily, DAILY_HOUR };
