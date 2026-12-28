'use strict';
// Akıllı filtreleme: Türkiye'deki ve dünyadaki ilgi düzeyine göre puanlama.
// Sıralama ölçütü (yüksekten düşüğe):
//  1) Türkiye'deki önemli karşılaşmalar / Türk takımları ve sporcuları
//  2) Büyük Avrupa ligleri ve UEFA turnuvaları
//  3) NBA ve EuroLeague
//  4) Dünya çapında önemli gelişmeler
//  5) Diğer branşlar
const { norm } = require('./util');

// Türk kulüpleri / milli takım: yalnızca uluslararası turnuvalarda (UEFA, EuroLeague, EuroCup) ek puan için.
const TURKISH_TEAMS = [
  'galatasaray', 'fenerbahce', 'besiktas', 'trabzonspor', 'basaksehir', 'samsunspor', 'goztepe',
  'anadolu efes', 'bahcesehir', 'turk telekom', 'karsiyaka', 'tofas', 'manisa', 'vakifbank',
  'eczacibasi', 'halkbank', 'ziraat bankasi', 'turkiye', 'turkey',
];
// Türkiye'nin en çok takip edilen kulüpleri (yurt içi maçlarda da ek öncelik).
const TR_BIG = ['galatasaray', 'fenerbahce', 'besiktas', 'trabzonspor'];
const BIG_CLUBS = [
  'real madrid', 'barcelona', 'atletico', 'manchester city', 'man city', 'manchester united', 'man united',
  'liverpool', 'arsenal', 'chelsea', 'tottenham', 'bayern', 'dortmund', 'paris saint-germain', 'psg',
  'inter', 'ac milan', 'juventus', 'napoli', 'olympiacos', 'panathinaikos',
];
// Türk oyuncuların forma giydiği NBA takımları (ör. Alperen Şengün – Houston Rockets).
const NBA_TR_TEAMS = ['houston rockets'];

const hasWord = (text, list) => list.some((k) => new RegExp(`(^|[^a-z])${k}([^a-z]|$)`).test(text));

function isTurkishSide(name) { return hasWord(norm(name), TURKISH_TEAMS); }

/** Karşılaşma önceliği: lig katmanı + Türk takımı/büyük kulüp bonusu. */
function matchPriority(m) {
  let p = m.tier || 10;
  const names = [m.home && m.home.name, m.away && m.away.name].filter(Boolean);
  // Adı "… Pro" ile biten iki takım: kısa formatlı özel ligler ("Turkiye Pro" milli takım değildir)
  const staged = names.length === 2 && names.every((n) => /\bPro( \(Kadınlar\))?$/.test(String(n || '')));
  if (m.turkish === undefined) m.turkish = !staged && (!!m.turkishCompetition || names.some(isTurkishSide));
  if (m.turkish && !m.turkishCompetition) p += 45; // ör. UEFA'da Galatasaray, EuroLeague'de Fenerbahçe
  if (names.some((n) => hasWord(norm(n), BIG_CLUBS))) p += 8;
  if (names.some((n) => hasWord(norm(n), TR_BIG))) p += 10;
  if (m.sport === 'basketball' && names.some((n) => hasWord(norm(n), NBA_TR_TEAMS))) { p += 12; m.turkishPlayer = true; }
  if (m.status === 'live') p += 5;
  return p;
}

// ---- Haber puanlama ----
const KW = [
  // [anahtar kelimeler, puan, spor kategorisi, zayıfKategori]
  // zayıfKategori=true: kulüp adları gibi birden çok branşta geçen kelimeler; puan tam verilir,
  // ancak kategori belirlemede etkisi düşüktür (ör. "Beşiktaş ... basketbol" → Basketbol).
  [['galatasaray', 'fenerbahce', 'besiktas', 'trabzonspor', 'basaksehir'], 40, 'football', true],
  [['super lig', 'trendyol', 'a milli', 'ay-yildizli', 'montella', 'arda guler', 'kenan yildiz', 'calhanoglu', 'ferdi kadioglu'], 38, 'football'],
  [['milli takim', 'milli sporcu', 'milliler', 'milli tak'], 12, null], // branşı belirsiz (milli atlet, milli voleybolcu…)
  [['sampiyonlar ligi', 'champions league', 'avrupa ligi', 'europa league', 'konferans ligi', 'conference league', 'uefa'], 30, 'football'],
  [['dunya kupasi', 'world cup', 'fifa'], 26, 'football'],
  [['premier lig', 'premier league', 'la liga', 'laliga', 'bundesliga', 'serie a', 'ligue 1'], 22, 'football'],
  [['real madrid', 'barcelona', 'liverpool', 'arsenal', 'manchester', 'chelsea', 'bayern', 'juventus', 'inter milan', 'internazionale', 'ac milan', 'tottenham', 'napoli', 'psg$'], 14, 'football', true],
  [['futbol', 'football', 'gol$', 'golu', 'teknik direktor', 'hakem', 'tff$', 'var$', 'pfdk', 'forvet', 'stoper', 'kaleci'], 8, 'football'],
  [['anadolu efes', 'fenerbahce beko', 'tarfin', 'basketbol super ligi', 'bsl$', '12 dev adam', 'alperen', 'sengun'], 34, 'basketball'],
  [['euroleague', 'euroliga', 'eurocup', 'thy avrupa ligi'], 26, 'basketball'],
  [['nba$', 'basketbol', 'basketball', 'basketbolcu', 'lebron', 'wembanyama', 'jokic', 'doncic', 'triple-double'], 20, 'basketball'],
  [['filenin sultanlari', 'filenin efeleri', 'sultanlar ligi', 'efeler ligi', 'vakifbank', 'eczacibasi', 'voleybol', 'volleyball', 'cev$', 'ebrar karakurt', 'melissa vargas', 'zehra gunes', 'eda erdem'], 26, 'volleyball'],
  [['formula 1', 'formula one', 'f1$', 'grand prix', 'verstappen', 'hamilton', 'motogp', 'wrc$', 'ralli', 'razgatlioglu', 'superbike'], 20, 'motorsport'],
  [['tenis', 'tennis', 'atp$', 'wta$', 'wimbledon', 'roland garros', 'us open', 'australian open', 'sinner', 'alcaraz', 'djokovic', 'sabalenka', 'swiatek'], 18, 'tennis'],
  [['grand slam'], 8, 'tennis', true],
  [['hentbol', 'handball', 'ehf$'], 14, 'handball'],
  [['beyzbol', 'baseball', 'mlb$', 'world series', 'ohtani'], 12, 'baseball'],
  [['boks', 'boxing', 'heavyweight', 'agir siklet', 'usyk', 'fury$', 'joshua$', 'canelo'], 20, 'other'],
  [['ufc$', 'mma$', 'gures', 'judo', 'tekvando', 'taekwondo', 'karate', 'okculuk', 'eskrim', 'halter', 'atletizm', 'yuzme', 'yuzucu', 'olimpiyat', 'olympic', 'cimnastik', 'atlet', 'paralimpik', 'paralympic', 'bisiklet', 'kayak', 'buz pateni', 'satranc'], 14, 'other'],
  // Konu bonusları (kategori atamaz)
  [['transfer', 'imza', 'sozlesme', 'kiralik', 'bonservis', 'signs', 'signing', 'deal'], 10, null],
  [['sakat', 'sakatlik', 'injury', 'injured', 'ameliyat', 'sahalardan uzak'], 9, null],
  [['sampiyon', 'champion', 'final', 'rekor', 'record', 'tarihi', 'kupa', 'title', 'madalya', 'gold'], 7, null],
  [['istifa', 'gorevden', 'ayrildi', 'sacked', 'resigns', 'appointed'], 9, null],
  [['world champion', 'dunya sampiyonu', 'dunya sampiyon', 'avrupa sampiyonu', 'title fight', 'unvan'], 12, null],
];
const EXPLICIT = [
  [/(^|[^a-z])(basketbol|basketball|euroleague|eurocup|nba)/, 'basketball'],
  [/(^|[^a-z])(voleybol|volleyball|filenin)/, 'volleyball'],
  [/(^|[^a-z])(hentbol|handball)/, 'handball'],
  [/(^|[^a-z])(beyzbol|baseball)/, 'baseball'],
  [/(^|[^a-z])(tenis|tennis)([^a-z]|$)/, 'tennis'],
  [/(^|[^a-z])(formula 1|motogp|superbike|ralli)/, 'motorsport'],
  [/(^|[^a-z])(atlet|paralimpik|gures|judo|boks|yuzme|yuzucu|halter|okculuk|eskrim|tekvando|karate|cimnastik)/, 'other'],
];
// Türkiye'de ilgisi düşük branşlar (BBC vb. kaynaklarda yoğun): puan düşürülür.
const LOW_INTEREST = ['cricket', 'rugby', 'darts', 'snooker', 'golf', 'horse racing', 'racing tips', 'netball', 'ashes$', 'afl$', 'nfl$', 'mlb$', 'nhl$'];

// Anahtar kelime eşleştirici: kelime başından eşleşir (Türkçe ekleri yakalamak için önek eşleşmesi);
// '$' ile biten anahtarlar tam kelime olarak eşleşir (ör. 'gol$' → 'golf' ile eşleşmez).
const reCache = new Map();
function kwRe(k) {
  if (!reCache.has(k)) {
    const exact = k.endsWith('$');
    const w = (exact ? k.slice(0, -1) : k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    reCache.set(k, new RegExp(`(^|[^a-z0-9])${w}${exact ? '([^a-z0-9]|$)' : ''}`));
  }
  return reCache.get(k);
}
const anyKw = (text, words) => words.some((w) => kwRe(w).test(text));

function scoreNews(item, now = Date.now()) {
  const text = norm(`${item.title} ${item.summary}`);
  const titleN = norm(item.title);
  let score = 0;
  const catScore = {};
  for (const [words, pts, cat, weak] of KW) {
    const hitTitle = anyKw(titleN, words);
    const hit = hitTitle || anyKw(text, words);
    if (!hit) continue;
    const s = hitTitle ? pts : Math.round(pts * 0.5);
    score += s;
    if (cat) catScore[cat] = (catScore[cat] || 0) + (weak ? s * 0.3 : s);
  }
  if (anyKw(text, LOW_INTEREST)) score -= 35;
  score += item.sourceWeight || 0;
  if (/\/videos?\//.test(item.link || '')) score -= 10; // yalnızca video içerikli öğeler daha az bilgi verir
  // Yenilik: son 3 saat tam puan, 24 saatte doğrusal olarak düşer.
  const ageH = (now - item.published) / 3600e3;
  score += Math.max(0, 12 - Math.max(0, ageH - 3) * 0.6);
  // Başlık branşı açıkça söylüyorsa (ör. "Basketbol Avrupa Ligi", "milli voleybolcu") o branş geçerlidir.
  const explicit = EXPLICIT.find(([re]) => re.test(titleN));
  const category = explicit ? [explicit[1]] : Object.entries(catScore).sort((a, b) => b[1] - a[1])[0];
  // relevant=false: hiçbir spor anahtar kelimesi tutmadı; bu haberler sayfalarda gösterilmez.
  return { score, category: category ? category[0] : 'other', relevant: !!category };
}

module.exports = { matchPriority, scoreNews, isTurkishSide };
