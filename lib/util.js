'use strict';
// Ortak yardımcılar: zaman dilimi hesapları, metin normalizasyonu, HTTP çekme ve önbellek.

const TZ = process.env.TZ_DISPLAY || 'Europe/Istanbul';
const UA = 'SporBulteni/0.1 (+self-hosted MVP)';

/** Verilen andın belirtilen saat dilimindeki takvim bileşenleri. */
function zonedParts(date, timeZone) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

/** Saat dilimi ofseti (ms): yerel - UTC. */
function tzOffsetMs(date, timeZone) {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Belirtilen saat dilimindeki günün 00:00 anı (UTC Date olarak). */
function startOfZonedDay(date, timeZone) {
  const p = zonedParts(date, timeZone);
  const guess = Date.UTC(p.y, p.m - 1, p.d);
  return new Date(guess - tzOffsetMs(new Date(guess), timeZone));
}

/** YYYYMMDD (verilen saat diliminde). */
function ymd(date, timeZone) {
  const p = zonedParts(date, timeZone);
  return `${p.y}${String(p.m).padStart(2, '0')}${String(p.d).padStart(2, '0')}`;
}

/**
 * Bülten zaman penceresi:
 *  - Sonuçlar: dün 12:00'den (TR) itibaren başlayan ve biten karşılaşmalar (dün akşamki Avrupa maçları + gece NBA).
 *  - Bugünün maçları: şu andan ertesi gün 08:00'e (TR) kadar başlayacaklar (gece yarısından sonraki NBA maçları dahil).
 */
function bulletinWindow(now = new Date()) {
  const dayStart = startOfZonedDay(now, TZ);
  return {
    now,
    dayStart,
    from: new Date(dayStart.getTime() - 12 * 3600e3),
    to: new Date(dayStart.getTime() + 32 * 3600e3),
    // Yaklaşan maçlar için ileri pencere: bugün ve sonraki 7 gün (yalnızca futbol)
    ahead: new Date(dayStart.getTime() + 8 * 86400e3),
    // Geçmiş sonuçlar için geri pencere: önceki 7 gün (yalnızca futbol)
    back: new Date(dayStart.getTime() - 7 * 86400e3),
  };
}

/** Türkçe karakterleri sadeleştirip küçük harfe çevirir (anahtar kelime eşleştirmesi için). */
function norm(s) {
  return String(s || '')
    .toLocaleLowerCase('tr')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i');
}

function stripHtml(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, ' ').trim();
}

async function fetchWithTimeout(url, { timeout = 12000, accept = 'application/json' } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA, Accept: accept } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('zaman aşımı');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Basit bellek içi önbellek. Hata durumunda son başarılı veriyi "stale" olarak döndürür;
 * böylece kaynak geçici olarak çökse de kullanıcıya verinin ne zaman alındığı açıkça gösterilir.
 */
const cache = new Map();
const inflight = new Map();
async function cached(key, ttlMs, loader) {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < ttlMs) return { data: hit.data, fetchedAt: hit.at, stale: false };
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    try {
      const data = await loader();
      cache.set(key, { data, at: Date.now() });
      return { data, fetchedAt: Date.now(), stale: false };
    } catch (err) {
      if (hit) return { data: hit.data, fetchedAt: hit.at, stale: true, error: err.message };
      throw err;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

// Kaynaklar Türk takım adlarını çoğunlukla ASCII olarak verir; görüntüleme için doğru yazıma çevrilir.
const TR_NAMES = {
  Besiktas: 'Beşiktaş', Fenerbahce: 'Fenerbahçe', Basaksehir: 'Başakşehir', Kasimpasa: 'Kasımpaşa',
  Eyupspor: 'Eyüpspor', Goztepe: 'Göztepe', Karagumruk: 'Karagümrük', Genclerbirligi: 'Gençlerbirliği',
  Caykur: 'Çaykur', Istanbul: 'İstanbul', Istanbulspor: 'İstanbulspor', Karsiyaka: 'Karşıyaka', Tofas: 'Tofaş',
  Bahcesehir: 'Bahçeşehir', Turk: 'Türk', Corum: 'Çorum', Igdir: 'Iğdır', Bodrumspor: 'Bodrumspor',
  Sanliurfaspor: 'Şanlıurfaspor', Umraniyespor: 'Ümraniyespor', Erzurumspor: 'Erzurumspor', Petkimspor: 'Petkimspor',
  Bursaspor: 'Bursaspor', Mersin: 'Mersin', Manisa: 'Manisa', Buyuksehir: 'Büyükşehir', Belediyesi: 'Belediyesi',
  // Türkçede yerleşik yazımı olan yabancı kulüp ve şehir adları
  Munich: 'Münih', Internazionale: 'Inter', Cologne: 'Köln', Athens: 'Atina', Prague: 'Prag', Belgrade: 'Belgrad',
  Moscow: 'Moskova', Lisbon: 'Lizbon', Copenhagen: 'Kopenhag', Bucharest: 'Bükreş', Warsaw: 'Varşova', Vienna: 'Viyana',
};
// Tam adı Türkçede farklı bilinen kulüpler (kelime kelime çevrilemeyenler)
const TR_FULL = {
  'Red Star Belgrade': 'Kızılyıldız', 'Crvena Zvezda': 'Kızılyıldız', 'FC Cologne': 'Köln',
  // UEFA milli takımları (Uluslar Ligi, EURO elemeleri)
  Turkey: 'Türkiye', Albania: 'Arnavutluk', Andorra: 'Andorra', Armenia: 'Ermenistan', Austria: 'Avusturya', Azerbaijan: 'Azerbaycan',
  Belarus: 'Belarus', Belgium: 'Belçika', 'Bosnia-Herzegovina': 'Bosna-Hersek', Bulgaria: 'Bulgaristan', Croatia: 'Hırvatistan',
  Cyprus: 'Kıbrıs Rum Kesimi', Czechia: 'Çekya', 'Czech Republic': 'Çekya', Denmark: 'Danimarka', England: 'İngiltere', Estonia: 'Estonya',
  'Faroe Islands': 'Faroe Adaları', Finland: 'Finlandiya', France: 'Fransa', Georgia: 'Gürcistan', Germany: 'Almanya',
  Gibraltar: 'Cebelitarık', Greece: 'Yunanistan', Hungary: 'Macaristan', Iceland: 'İzlanda', Israel: 'İsrail', Italy: 'İtalya',
  Kazakhstan: 'Kazakistan', Kosovo: 'Kosova', Latvia: 'Letonya', Liechtenstein: 'Lihtenştayn', Lithuania: 'Litvanya',
  Luxembourg: 'Lüksemburg', Malta: 'Malta', Moldova: 'Moldova', Montenegro: 'Karadağ', Netherlands: 'Hollanda',
  'North Macedonia': 'Kuzey Makedonya', 'Northern Ireland': 'Kuzey İrlanda', Norway: 'Norveç', Poland: 'Polonya',
  Portugal: 'Portekiz', 'Republic of Ireland': 'İrlanda', Romania: 'Romanya', 'San Marino': 'San Marino', Scotland: 'İskoçya',
  Serbia: 'Sırbistan', Slovakia: 'Slovakya', Slovenia: 'Slovenya', Spain: 'İspanya', Sweden: 'İsveç', Switzerland: 'İsviçre',
  Ukraine: 'Ukrayna', Wales: 'Galler',
};
const trName = (s) => { const x = String(s || ''); return TR_FULL[x] || x.replace(/[A-Za-z]+/g, (w) => TR_NAMES[w] || w); };

module.exports = { TZ, TR_NAMES, trName, zonedParts, startOfZonedDay, ymd, bulletinWindow, norm, stripHtml, fetchWithTimeout, cached };
