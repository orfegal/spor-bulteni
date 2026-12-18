'use strict';
// Güvenilir haber kaynaklarının RSS akışları. Yayın tarihi olmayan veya 24 saatten eski haberler elenir.
const { fetchWithTimeout, cached, stripHtml } = require('../util');

const FEEDS = [
  { id: 'aa', name: 'Anadolu Ajansı', url: 'https://www.aa.com.tr/tr/rss/default?cat=spor', lang: 'tr', weight: 8 },
  { id: 'trt', name: 'TRT Haber', url: 'https://www.trthaber.com/spor_articles.rss', lang: 'tr', weight: 8 },
  { id: 'bbc', name: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/rss.xml', lang: 'en', weight: 0 },
  { id: 'bbc-fb', name: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/football/rss.xml', lang: 'en', weight: 0 },
];
const MAX_AGE_MS = 24 * 3600e3;
// Dedikodu / söylenti içerikleri bültene alınmaz (doğrulanmış gelişmeler esastır).
const GOSSIP = /gossip|rumou?rs?\b|paper talk|transfer talk|dedikodu|söylenti|kulis/i;

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1].trim() : '';
};
const attr = (xml, name, a) => {
  const m = xml.match(new RegExp(`<${name}\\s[^>]*${a}="([^"]+)"`, 'i'));
  return m ? m[1] : '';
};

/** İlk en fazla 3 cümle, ~320 karakter. */
// "16. hafta", "3. Lig", "T. Maxey" gibi sıra sayısı ve baş harf noktaları cümle sonu sayılmaz
const DOT = '\u2024';
function summarize(text) {
  const safe = text.replace(/(\d|\b[A-ZÇĞİÖŞÜ])\.(?=\s+\S)/g, `$1${DOT}`);
  const sentences = (safe.match(/[^.!?…]+[.!?…]+(\s|$)/g) || [safe]).map((s) => s.split(DOT).join('.'));
  text = safe.split(DOT).join('.');
  let out = '';
  for (const s of sentences.slice(0, 3)) { if ((out + s).length > 320 && out) break; out += s; }
  out = out.trim() || text.slice(0, 320);
  return out.length > 330 ? `${out.slice(0, 320).replace(/\s+\S*$/, '')}…` : out;
}

function parseRss(xml, feed) {
  const items = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const it = m[0];
    const title = stripHtml(tag(it, 'title'));
    const link = stripHtml(tag(it, 'link')) || stripHtml(tag(it, 'guid'));
    const published = Date.parse(stripHtml(tag(it, 'pubDate')));
    if (!title || !link || !Number.isFinite(published)) continue; // tarihsiz haber gösterilmez
    if (GOSSIP.test(title)) continue;
    const desc = stripHtml(tag(it, 'description'));
    const image = attr(it, 'media:thumbnail', 'url') || attr(it, 'media:content', 'url') || attr(it, 'enclosure', 'url') || stripHtml(tag(it, 'image')) || null;
    items.push({
      id: `${feed.id}:${link}`,
      title,
      summary: summarize(desc && desc !== title ? desc : ''),
      link,
      image: image && /^https:\/\//.test(image) ? image : null,
      published,
      source: feed.name,
      lang: feed.lang,
      sourceWeight: feed.weight,
    });
  }
  return items;
}

async function loadFeed(feed, now = Date.now()) {
  const r = await cached(feed.url, 10 * 60e3, async () => {
    const xml = await (await fetchWithTimeout(feed.url, { accept: 'application/rss+xml, application/xml, text/xml' })).text();
    const items = parseRss(xml, feed);
    if (!items.length && !/<rss|<feed/i.test(xml)) throw new Error('geçersiz RSS');
    return items;
  });
  // Gelecek tarihli (saat hatası) veya 24 saatten eski haberler elenir.
  const fresh = r.data.filter((x) => x.published <= now + 10 * 60e3 && now - x.published <= MAX_AGE_MS);
  return { items: fresh, total: r.data.length, fetchedAt: r.fetchedAt, stale: r.stale, error: r.error };
}

module.exports = { FEEDS, loadFeed, parseRss, MAX_AGE_MS };
