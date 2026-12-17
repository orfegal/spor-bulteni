'use strict';
(() => {
  // ================= Ayarlar ve yardımcılar =================
  const TZ = 'Europe/Istanbul';
  // Uygulama futbol odaklıdır; diğer branşlar ayrı "Diğer Sporlar" sayfasında yer alır.
  const OTHER = { basketball: 'Basketbol', tennis: 'Tenis', motorsport: 'Motor Sporları', other: 'Diğer' };
  const PAGES = ['ana', 'canli', 'maclar', 'sonuclar', 'haberler', 'diger', 'tercihler'];
  const isFoot = (x) => (x.sport || x.category) === 'football';
  const PER_LEAGUE = 5;
  const DATA_URL = document.documentElement.dataset.src || '/api/bulletin';
  const KEY = 'spor-bulteni-tercihler-v1';
  const $ = (id) => document.getElementById(id);

  // Widget (widget.html): saat ve günün özeti kartı; başka sitelere <iframe> ile eklenebilir.
  const WIDGET = document.documentElement.dataset.mode === 'widget';
  const QS = new URLSearchParams(location.search);
  // Tek dosyalık anlık görüntüde widget kodu yayındaki siteyi gösterir (data-site)
  const SITE = document.documentElement.dataset.site || '';
  // Tıklama tuzağına (clickjacking) karşı: ana site başka bir sayfanın içine gömülürse içerik gösterilmez.
  // Tek istisna widget'tır: içinde form, hesap ya da ayar yoktur.
  if (!WIDGET && document.documentElement.dataset.src && window.top !== window.self) {
    document.body.textContent = 'Bu sayfa yalnızca kendi adresinde açılabilir.';
    return;
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Ziyaretçi başka siteye yönlendirilmez: sitede dış bağlantı yoktur.
  const ICON = { football: '⚽', basketball: '🏀', tennis: '🎾', motorsport: '🏎️', other: '🥊' };
  const comp = (m) => `<span class="ico" aria-hidden="true">${ICON[m.sport] || '🏅'}</span>${esc(m.competition)}`;
  const f = (o) => new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, ...o });
  const hm = f({ hour: '2-digit', minute: '2-digit' });
  const dayF = f({ year: 'numeric', month: '2-digit', day: '2-digit' });
  const wdF = f({ weekday: 'short' });
  const dmF = f({ day: 'numeric', month: 'short' });
  const wdDay = (d) => `${wdF.format(d)} ${dmF.format(d)}`;
  const longDate = f({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const ts = (m) => Date.parse(m.start);
  // Türkiye saatine göre parçalar (saat ve günün yorumu için)
  const partsF = f({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const trParts = (t) => Object.fromEntries(partsF.formatToParts(t).map((x) => [x.type, x.value]));
  const trYmd = (t) => { const p = trParts(t); return `${p.year}${p.month}${p.day}`; };

  function when(iso) {
    const d = new Date(iso); const now = Date.now(); const k = dayF.format(d);
    if (k === dayF.format(now)) return hm.format(d);
    if (k === dayF.format(now - 864e5)) return `Dün ${hm.format(d)}`;
    if (k === dayF.format(now + 864e5)) return `Yarın ${hm.format(d)}`;
    if (d.getTime() > now && d.getTime() - now < 7 * 864e5) return `${wdF.format(d)} ${hm.format(d)}`;
    return f({ day: 'numeric', month: 'short' }).format(d);
  }
  function ago(ms) { const m = Math.round((Date.now() - ms) / 6e4); return m < 60 ? `${Math.max(m, 1)} dk önce` : `${Math.floor(m / 60)} sa önce`; }
  function countdown(iso) {
    const m = Math.round((Date.parse(iso) - Date.now()) / 6e4);
    if (m <= 0) return 'başlamak üzere';
    if (m < 60) return `${m} dk sonra`;
    if (m >= 1440) return ''; // bir günden uzaksa saat sütunundaki gün yeterli
    return `${Math.floor(m / 60)} sa ${m % 60} dk sonra`;
  }

  // ================= Tercihler (yalnızca bu tarayıcıda saklanır) =================
  const DEFAULTS = { sports: { basketball: true, tennis: true, motorsport: true, other: true }, teams: [], follow: [], turkeyFirst: true, notify: false, notifyAll: false };
  function loadPrefs() {
    try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); if (p) return { ...DEFAULTS, ...p, sports: { ...DEFAULTS.sports, ...p.sports } }; } catch { /* depolama kapalı olabilir */ }
    return JSON.parse(JSON.stringify(DEFAULTS));
  }
  let prefs = loadPrefs();
  function savePrefs() { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* yoksay */ } }
  // Favori maç bildirimleri günlüğü: yalnızca bu tarayıcıda, yalnızca bugünün kayıtları
  const LOG_KEY = `${KEY}-olaylar`;
  function loadLog() {
    try { const a = JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); return Array.isArray(a) ? a.filter((e) => e && trYmd(e.t) === trYmd(Date.now())) : []; } catch { return []; }
  }
  function logEvent(e) {
    const a = [e, ...loadLog()].slice(0, 30);
    try { localStorage.setItem(LOG_KEY, JSON.stringify(a)); } catch { /* yoksay */ }
  }

  // ================= Temalar =================
  // [kimlik, ad, açıklama, tarayıcı çubuğu rengi]
  const THEMES = [
    ['altin', 'Altın Gece', 'Siyah ve altın', '#141519'],
    ['gece', 'Gece Maçı', 'Yeşil saha', '#07120d'],
    ['lacivert', 'Lacivert Arena', 'Lacivert ve altın', '#070b18'],
    ['derbi', 'Kırmızı Derbi', 'Bordo ve kırmızı', '#0d0809'],
    ['gunduz', 'Gündüz', 'Açık renk', '#f3f5f2'],
  ];
  function applyTheme() {
    // Widget'ta ?tema=gece gibi bir parametre önceliklidir; yoksa ziyaretçinin seçimi, o da yoksa Altın Gece
    const want = WIDGET && THEMES.some((x) => x[0] === QS.get('tema')) ? QS.get('tema') : prefs.themeSel;
    const t = THEMES.find((x) => x[0] === want) || THEMES[0];
    document.documentElement.setAttribute('data-theme', t[0]);
    const mc = document.querySelector('meta[name="theme-color"]'); if (mc) mc.setAttribute('content', t[3]);
  }
  applyTheme();

  const state = { data: null, page: 'ana', tab: {}, open: new Set(), timer: null, busy: false, prevScores: new Map(), changed: new Set(), teamQuery: '', notes: new Set(), wMatches: true, acc: new Set() };

  // ================= Veri yardımcıları =================
  const allMatches = () => (state.data ? [...state.data.matches.live, ...state.data.matches.upcoming, ...state.data.matches.results, ...(state.data.matches.later || [])] : []);
  const sportOn = (s) => s === 'football' || prefs.sports[s] !== false;
  const isFav = (m) => m.kind === 'versus' && (prefs.teams.includes(m.home.fullName) || prefs.teams.includes(m.away.fullName));
  const isFollowed = (m) => prefs.follow.includes(m.id);
  const rank = (m) => (isFav(m) || isFollowed(m) ? 1000 : 0) + (prefs.turkeyFirst ? m.priority : m.tier || m.priority);
  const scoreKey = (m) => (m.kind === 'versus' ? `${m.home.score}-${m.away.score}-${m.status}` : m.status);

  // ================= Parçalar =================
  function row(m, { detail = false, countdownOn = false } = {}) {
    let t = esc(when(m.start)); let cls = 't'; let longSt = '';
    if (m.status === 'live') {
      // Sol sütun dar: yalnızca kısa durum (67', İY, 1. set) orada; uzun durum takımların altına yazılır
      const stx = m.statusText && m.statusText !== 'Canlı' ? m.statusText : '';
      if (stx.length > 8) longSt = stx;
      t = `CANLI${stx && !longSt ? ` ${esc(stx)}` : ''}`; cls += ' live';
    }
    else if (m.status === 'postponed') t = 'Ertelendi';
    else if (m.status === 'canceled') t = 'İptal';
    let teams; let score = '';
    if (m.kind === 'event') teams = esc(m.title);
    else {
      const nm = (s) => (m.status === 'post' && s.winner ? `<span class="w">${esc(s.name)}</span>` : esc(s.name));
      teams = `${nm(m.home)} – ${nm(m.away)}`;
      if (m.home.score != null && m.away.score != null && m.status !== 'pre') score = `${esc(m.home.score)} – ${esc(m.away.score)}`;
    }
    let d = '';
    if (detail) {
      if (m.kind === 'event' && m.podium && m.podium.length) d = m.podium.map((p) => `${p.pos}. ${p.name}`).join(' · ');
      else if (m.info && /^(⚽|En skorer|Kazanan|Setler)/.test(m.info)) d = m.info;
    }
    if (longSt) d = d ? `${longSt} · ${d}` : longSt;
    const cd = countdownOn && m.status === 'pre' ? ` <span class="cd" data-start="${esc(m.start)}">${countdown(m.start)}</span>` : '';
    const fl = isFollowed(m);
    return `<div class="row${isFav(m) ? ' fav' : ''}${m.status === 'live' ? ' is-live' : ''}" data-id="${esc(m.id)}">
      <span class="${cls}">${t}</span>
      <span class="m">${m.note ? `<button class="mt" type="button" data-note="${esc(m.id)}" aria-expanded="${state.notes.has(m.id)}">${teams}</button>` : teams}${cd}</span>
      <span class="s">${score}</span>
      <button class="follow" type="button" data-follow="${esc(m.id)}" aria-pressed="${fl}" aria-label="${fl ? 'Takibi bırak' : 'Maçı takip et'}" title="${fl ? 'Takibi bırak' : 'Takip et'}">${fl ? '★' : '☆'}</button>
      ${d ? `<span class="d">${esc(d)}</span>` : ''}
      ${m.note && state.notes.has(m.id) ? `<div class="mnote">${noteBody(m, noteLines(m))}${detailHtml(m)}</div>` : ''}
    </div>`;
  }

  function grouped(list, key, opts) {
    const groups = new Map();
    for (const m of list) {
      if (!groups.has(m.competition)) groups.set(m.competition, { name: m.competition, items: [], r: -1 });
      const g = groups.get(m.competition); g.items.push(m); g.r = Math.max(g.r, rank(m));
    }
    return [...groups.values()].sort((a, b) => b.r - a.r).map((g) => {
      g.items.sort((a, b) => (b.status === 'live') - (a.status === 'live') || (isFav(b) || isFollowed(b)) - (isFav(a) || isFollowed(a))
        || (key === 'res' ? ts(b) - ts(a) : ts(a) - ts(b)));
      const k = `${key}|${g.name}`;
      const shown = state.open.has(k) ? g.items : g.items.slice(0, PER_LEAGUE);
      const rest = g.items.length - shown.length;
      return `<section><h3>${comp(g.items[0])}</h3>${shown.map((m) => row(m, opts)).join('')}${rest > 0 ? `<button class="more" type="button" data-open="${esc(k)}">+ ${rest} maç daha</button>` : ''}</section>`;
    }).join('');
  }

  function tabs(page, keys) {
    const cur = state.tab[page] && keys.some(([k]) => k === state.tab[page]) ? state.tab[page] : 'all';
    state.tab[page] = cur;
    return `<div class="tabs" role="group" aria-label="Filtre">${keys.map(([k, l]) => `<button type="button" data-tab="${page}:${esc(k)}" aria-pressed="${cur === k}">${esc(l)}</button>`).join('')}</div>`;
  }
  // Gün sekmeleri (Bugün, Yarın, Cmt 20 …): yaklaşan futbol maçları için; seçim Ana ve Maçlar'da ortaktır
  const dayKey = (m) => trYmd(ts(m));
  function upcomingFoot(d) {
    const now = Date.now();
    return [...d.matches.upcoming, ...(d.matches.later || [])].filter((m) => isFoot(m) && (m.status !== 'pre' || ts(m) > now - 3 * 36e5));
  }
  function dayTabs(list, withAll) {
    const now = Date.now(); const today = trYmd(now); const tom = trYmd(now + 864e5);
    const first = new Map();
    for (const m of [...list].sort((a, b) => ts(a) - ts(b))) if (!first.has(dayKey(m))) first.set(dayKey(m), m);
    const keys = [...first.keys()].sort().map((k) => [k, k === today ? 'Bugün' : k === tom ? 'Yarın' : wdDay(new Date(first.get(k).start))]);
    if (withAll && keys.length > 1) keys.push(['all', 'Tüm günler']);
    if (keys.length && !keys.some(([k]) => k === state.tab.gun)) state.tab.gun = keys[0][0];
    return keys.length > 1 ? tabs('gun', keys) : '';
  }
  const byDay = (m) => !state.tab.gun || state.tab.gun === 'all' || dayKey(m) === state.tab.gun;
  // Futbol sekmeleri: Tümü / ★ Takımlarım / Türkiye / ligler (öncelik sırasıyla)
  function leagueKeys(list) {
    const keys = [['all', 'Tümü']];
    if (list.some((m) => isFav(m) || isFollowed(m))) keys.push(['fav', '★ Takımlarım']);
    if (list.some((m) => m.turkish)) keys.push(['turkey', 'Türkiye']);
    const comps = new Map();
    for (const m of list) comps.set(m.competition, Math.max(comps.get(m.competition) || 0, m.tier || 0));
    [...comps.entries()].sort((a, b) => b[1] - a[1]).forEach(([c]) => keys.push([`c:${c}`, c]));
    return keys;
  }
  function sportKeys(list) {
    const keys = [['all', 'Tümü']];
    if (list.some((m) => isFav(m) || isFollowed(m))) keys.push(['fav', '★ Takımlarım']);
    for (const [s, l] of Object.entries(OTHER)) if (sportOn(s) && list.some((m) => m.sport === s)) keys.push([s, l]);
    return keys;
  }
  const byTab = (t) => (m) => t === 'all' || (t === 'fav' ? isFav(m) || isFollowed(m) : t === 'turkey' ? m.turkish
    : t.startsWith('c:') ? m.competition === t.slice(2) : m.sport === t);
  // Tüm haberler (öne çıkanlar + diğerleri) puana göre
  // Sayfalarda yalnızca Türkçe haberler gösterilir; İngilizce kaynaklar yalnızca gündem sayımında kullanılır.
  const allNews = (d) => [...d.highlights, ...d.moreNews].filter((n) => n.lang === 'tr').sort((a, b) => (b.score || 0) - (a.score || 0));
  const TR_RE = /galatasaray|fenerbah|beşiktaş|trabzonspor|başakşehir|süper lig|milli takım|tff|türk futbol|kocaelispor|göztepe|samsunspor|kasımpaşa|alanyaspor|antalyaspor|konyaspor|kayserispor|rizespor|eyüpspor|gaziantep|gençlerbirliği|karagümrük|kasımpaşa/i;
  const isTrNews = (n) => TR_RE.test(`${n.title} ${n.summary || ''}`);

  function newsList(items) {
    return `<ol class="news">${items.map((n) => `<li>
      <h4>${esc(n.title)}</h4>
      <div class="src">${esc(n.source)} · ${ago(n.published)}</div>
    </li>`).join('')}</ol>`;
  }

  // Bugünün özeti: tamamen veriden üretilen birkaç cümle (yorum veya tahmin içermez).
  function summary(d) {
    const vis = isFoot;
    const today = [...d.matches.live, ...d.matches.upcoming].filter(vis).filter((m) => m.status !== 'postponed' && m.status !== 'canceled');
    const todayOnly = today.filter((m) => dayF.format(new Date(m.start)) === dayF.format(Date.now()));
    const parts = [];
    const liveN = d.matches.live.filter(vis).length;
    if (!todayOnly.length && !liveN) parts.push('Bugün maç yok.');
    const fav = today.filter(isFav).sort((a, b) => ts(a) - ts(b))[0];
    if (fav) parts.push(`Takımın: <b>${esc(fav.home.name)} – ${esc(fav.away.name)}</b>, ${esc(when(fav.start))}.`);
    const big = today.filter((m) => m.kind === 'versus' && m.turkish && !isFav(m)).sort((a, b) => b.priority - a.priority || ts(a) - ts(b))[0];
    if (big) parts.push(`Öne çıkan: <b>${esc(big.home.name)} – ${esc(big.away.name)}</b>, ${esc(when(big.start))}.`);
    const res = d.matches.results.filter(vis).filter((m) => m.kind === 'versus' && m.turkish).sort((a, b) => b.priority - a.priority)[0];
    if (res) parts.push(`Son sonuç: <b>${esc(res.home.name)} ${esc(res.home.score)}–${esc(res.away.score)} ${esc(res.away.name)}</b>.`);
    return parts.join(' ');
  }

  // ================= Sayfalar =================
  function buzzCards(d, filter, n) {
    const byId = new Map(allMatches().map((m) => [m.id, m]));
    const list = (d.buzz || []).map((b) => ({ ...b, m: byId.get(b.id) })).filter((b) => b.m && filter(b.m)).slice(0, n);
    if (!list.length) return '';
    const max = Math.max(1, ...list.map((b) => b.score));
    return `<div class="buzz">${list.map((b) => {
      const m = b.m;
      const st = m.status === 'live' ? `<span class="live">CANLI ${esc(m.statusText || '')}</span>` : m.status === 'post' ? `Bitti · ${esc(when(m.start))}` : esc(when(m.start));
      const sc = m.status !== 'pre' && m.home.score != null ? `<span class="s">${esc(m.home.score)} – ${esc(m.away.score)}</span>` : '';
      return `<article class="bz" data-id="${esc(m.id)}">
        <div class="bz-top"><span>${comp(m)}</span><span>${st}</span></div>
        <div class="bz-teams"><span>${esc(m.home.name)} – ${esc(m.away.name)}</span>${sc}</div>
        <div class="meter" aria-hidden="true"><i data-w="${Math.round((b.score / max) * 100)}"></i></div>
        <div class="bz-cnt">${b.mentions} haber</div>
        ${m.note ? `<div class="bz-note">${noteBody(m, m.note.filter((x) => !/haberde geçti/.test(x)))}</div>` : ''}
      </article>`;
    }).join('')}</div>`;
  }

  // ================= Günün Yorumu (08:00) =================
  // Takım karşılaştırma tablosu (sıra, puan, son 5 maç ya da sezon); daha iyi değer ▲ ile işaretlenir
  const CMP_LINE = /^(Puan durumu|Son 5 maç|Sezon):/;
  const formCell = (f) => `<span class="fm g">${esc(f.W)}G</span><span class="fm b">${esc(f.D)}B</span><span class="fm l">${esc(f.L)}M</span>`;
  function cmpHtml(m) {
    if (!m || !Array.isArray(m.cmp) || !m.cmp.length) return '';
    const cell = (r, s) => `<td${r.best === s ? ' class="up"' : ''}>${r[s] && typeof r[s] === 'object' ? formCell(r[s]) : esc(r[s])}${r.best === s ? '<i aria-label="önde"> ▲</i>' : ''}</td>`;
    const hasForm = m.cmp.some((r) => r.h && typeof r.h === 'object');
    return `<table class="cmp"><thead><tr><th scope="col"></th><th scope="col">${esc(m.home.name)}</th><th scope="col">${esc(m.away.name)}</th></tr></thead>
      <tbody>${m.cmp.map((r) => `<tr><th scope="row">${esc(r.k)}</th>${cell(r, 'h')}${cell(r, 'a')}</tr>`).join('')}</tbody></table>
      <p class="cmp-key">▲ önde olan${hasForm ? ' · G galibiyet, B beraberlik, M mağlubiyet' : ''}</p>`;
  }
  // Not gövdesi: olay satırları, karşılaştırma tablosu, en sonda "Veriye göre" cümlesi
  function noteBody(m, lines) {
    const ls = m && m.cmp ? lines.filter((x) => !CMP_LINE.test(x)) : lines;
    const p = (x) => `<p>${esc(x)}</p>`;
    return `${ls.filter((x) => !x.startsWith('Veriye göre')).map(p).join('')}${cmpHtml(m)}${ls.filter((x) => x.startsWith('Veriye göre')).map(p).join('')}`;
  }
  function dailyCard(it) {
    const m = allMatches().find((x) => x.id === it.id);
    let st = esc(when(it.start));
    if (m && m.status === 'live') st = `<span class="live">CANLI ${esc(m.statusText || '')} · ${esc(m.home.score)}–${esc(m.away.score)}</span>`;
    else if (m && m.status === 'post') st = `Bitti · <b>${esc(m.home.score)}–${esc(m.away.score)}</b>`;
    else if (m && m.status === 'postponed') st = 'Ertelendi';
    const fl = isFollowed(it);
    return `<article class="yc${isFav(it) || fl ? ' fav' : ''}" data-id="${esc(it.id)}">
      <div class="bz-top"><span>${comp(it)}</span><span>${st}</span></div>
      <div class="yc-teams"><span>${esc(it.home.name)} – ${esc(it.away.name)}</span>
        <button class="follow" type="button" data-follow="${esc(it.id)}" aria-pressed="${fl}" aria-label="${fl ? 'Takibi bırak' : 'Maçı takip et'}">${fl ? '★' : '☆'}</button></div>
      ${noteBody(m, it.text)}
    </article>`;
  }
  // Günün Yorumu özeti: tek paragraf, önce Türk takımları (tüm branşlar, futbol önce), sonra öne çıkan diğer futbol maçları.
  // Yalnızca verideki saat, durum, skor ve "Veriye göre" sonucundan kurulur.
  function dailySummary(y) {
    const today = trYmd(Date.now());
    const cur = (it) => allMatches().find((x) => x.id === it.id) || it;
    const st = (m) => {
      const sc = m.home.score != null && m.away.score != null ? `${m.home.score}–${m.away.score}` : '';
      if (m.status === 'live') return sc ? `şu an ${sc}` : 'başladı';
      if (m.status === 'post') return sc ? `bitti, ${sc}` : 'bitti';
      if (m.status === 'postponed') return 'ertelendi';
      return hm.format(new Date(m.start));
    };
    const vd = (m) => { const v = (m.note || []).find((x) => x.startsWith('Veriye göre:')); return m.status === 'pre' && v ? `; veriye göre ${v.slice(13).replace(/\.$/, '')}` : ''; };
    const one = (m) => `${m.home.name} – ${m.away.name} ${st(m)} (${m.competition})${vd(m)}`;
    const tr = allMatches().filter((m) => m.kind === 'versus' && m.turkish && sportOn(m.sport) && trYmd(ts(m)) === today)
      .sort((a, b) => isFoot(b) - isFoot(a) || ts(a) - ts(b)).slice(0, 4);
    const others = y.items.filter((it) => !it.turkish).slice(0, 3).map(cur);
    const parts = [`Bugün ${y.items.length} futbol maçı var.`];
    parts.push(tr.length ? `Türk takımları: ${tr.map(one).join('. ')}.` : 'Bugün Türk takımı maçı yok.');
    if (others.length) parts.push(`Öne çıkan diğer maçlar: ${others.map((m) => `${m.home.name} – ${m.away.name} ${st(m)}`).join(', ')}.`);
    return `<p class="yozet">${esc(parts.join(' '))}</p>`;
  }
  function dailyBlock(d) {
    const y = d.daily; const now = Date.now(); const p = trParts(now);
    const head = (extra) => `<div class="daily"><h2>Günün Yorumu</h2>${extra}`;
    if (!y || y.date !== trYmd(now)) {
      if (Number(p.hour) < 8) {
        const left = Math.max(0, (8 - Number(p.hour)) * 60 - Number(p.minute));
        return head(`<p class="hint">Yorum 08:00'de. <b>${Math.floor(left / 60) ? `${Math.floor(left / 60)} sa ` : ''}${left % 60} dk</b> kaldı.</p></div>`);
      }
      return head('<p class="hint">Yorum birazdan burada.</p></div>');
    }
    if (!y.items.length) return head('<p class="hint">Bugün maç yok.</p></div>');
    const sum = dailySummary(y);
    const favs = y.items.filter((it) => isFav(it) || isFollowed(it)).sort((a, b) => ts(a) - ts(b)).slice(0, 8);
    const rest = y.items.filter((it) => !favs.includes(it)).slice(0, favs.length ? Math.max(2, 6 - favs.length) : 6);
    return head(`${sum}
      ${favs.length ? `<h3>★ Favorilerin</h3><div class="ylist">${favs.map(dailyCard).join('')}</div>` : ''}
      ${rest.length ? `${favs.length ? '<h3>Diğer maçlar</h3>' : ''}<div class="ylist">${rest.map(dailyCard).join('')}</div>` : ''}
    </div>`);
  }

  // Günün özeti kartı (ana sayfa ve widget)
  const CLOCK = '<time class="dclock" title="Türkiye saati"><span class="dc-hm">--<span class="col">:</span>--</span><span class="sec dc-s">:--</span></time>';
  function hero(d, live, mini = false) {
    if (mini) return `<section class="hero"><div class="pitch" aria-hidden="true"></div><h1>Günün Özeti</h1>${ozet(d)}</section>`;
    const todayCount = [...d.matches.live, ...d.matches.upcoming].filter(isFoot).length;
    const stat = (n, l, c = '') => `<div class="stat${c}"><b data-n="${n}">${n}</b><span>${l}</span></div>`;
    return `<section class="hero"><div class="pitch" aria-hidden="true"></div>
        ${WIDGET ? `<div class="w-top"><span class="w-brand">Spor Bülteni</span>${CLOCK}</div>` : ''}
        <h1>Günün Özeti</h1><p class="lead">${summary(d)}</p>
        <div class="stats">${live.length ? stat(live.length, 'Canlı', ' live') : ''}${stat(todayCount, 'Maç')}${stat(d.matches.results.filter(isFoot).length, 'Sonuç')}${stat(allNews(d).filter(isFoot).length, 'Haber')}</div>
      </section>`;
  }

  // Ana sayfa mini özeti: favori bildirimleri, bugünün TR maçları, seçilen maçların sonuçları
  function ozet(d) {
    const now = Date.now(); const today = trYmd(now);
    const sc = (m) => (m.status === 'pre' || (m.home.score == null && m.away.score == null) ? '' : `<b class="oz-s">${esc(m.home.score ?? '')}–${esc(m.away.score ?? '')}</b>`);
    const tag = (m) => (m.status === 'live' ? '<span class="oz-t live">CANLI</span>' : m.status === 'post' ? '<span class="oz-t">Bitti</span>' : `<span class="oz-t">${esc(hm.format(new Date(m.start)))}</span>`);
    const line = (m) => `<li>${tag(m)}<span class="oz-m">${esc(m.home.name)} – ${esc(m.away.name)}</span>${sc(m)}</li>`;
    const all = allMatches().filter((m) => m.kind === 'versus' && sportOn(m.sport));
    const hasMine = prefs.teams.length || prefs.follow.length;
    const log = loadLog().slice(0, 5);
    const tr = all.filter((m) => m.turkish && trYmd(ts(m)) === today).sort((a, b) => isFoot(b) - isFoot(a) || ts(a) - ts(b)).slice(0, 6);
    const res = all.filter((m) => m.status === 'post' && (isFav(m) || isFollowed(m)) && now - ts(m) < 36 * 36e5).sort((a, b) => ts(b) - ts(a)).slice(0, 5);
    const box = (title, body) => `<div class="oz-box"><h3>${title}</h3>${body}</div>`;
    const hint = (t) => `<p class="oz-h">${t}</p>`;
    return `<div class="ozet">
      ${box('🔔 Bildirimlerim', log.length ? `<ul>${log.map((e) => `<li><span class="oz-t">${esc(hm.format(new Date(e.t)))}</span><span class="oz-m">${esc(e.title)} · ${esc(e.body)}</span></li>`).join('')}</ul>`
        : hint(hasMine ? 'Bugün bildirim yok.' : 'Favori yok. ☆ ile ekle.'))}
      ${box('🇹🇷 Bugün TR maçları', tr.length ? `<ul>${tr.map(line).join('')}</ul>` : hint('Bugün Türk takımı maçı yok.'))}
      ${box('✓ Sonuçlarım', res.length ? `<ul>${res.map(line).join('')}</ul>` : hint(hasMine ? 'Biten favori maç yok.' : 'Seçtiğin maçların sonucu burada çıkar.'))}
    </div>`;
  }

  // Widget kodu: ziyaretçinin seçili teması ve isteğe bağlı sıradaki maçlar
  function widgetUrl() {
    const u = new URL('widget.html', SITE || location.href); u.hash = '';
    u.search = new URLSearchParams({ tema: prefs.themeSel || THEMES[0][0], ...(state.wMatches ? { maclar: '1' } : {}) }).toString();
    return u.href;
  }
  const widgetCode = () => `<iframe src="${widgetUrl()}" title="Spor Bülteni" width="100%" height="${state.wMatches ? 430 : 260}" style="border:0;border-radius:18px;max-width:520px" loading="lazy"></iframe>`;

  const PAGE = {
    // Widget görünümü: saat, özet ve (?maclar=1 ile) sıradaki 3 maç, önce favoriler
    widget(d) {
      const live = d.matches.live.filter(isFoot).sort((a, b) => rank(b) - rank(a));
      const pool = [...live, ...d.matches.upcoming.filter((m) => isFoot(m) && m.status === 'pre' && ts(m) > Date.now())];
      const fav = (m) => isFav(m) || isFollowed(m);
      const next = pool.sort((a, b) => fav(b) - fav(a) || (b.status === 'live') - (a.status === 'live') || ts(a) - ts(b)).slice(0, 3);
      return `${hero(d, live)}
        ${QS.get('maclar') === '1' && next.length ? `<div class="w-next">${next.map((m) => row(m, { countdownOn: true })).join('')}</div>` : ''}
        <p class="w-foot"><a href="./" target="_blank" rel="noopener">Siteyi aç ↗</a><span>Güncelleme ${esc(hm.format(new Date(d.generatedAt)))}</span></p>`;
    },
    ana(d) {
      const all = allMatches();
      const live = d.matches.live.filter(isFoot).sort((a, b) => rank(b) - rank(a));
      const mine = all.filter((m) => sportOn(m.sport) && (isFav(m) || isFollowed(m))).sort((a, b) => (a.status === 'post') - (b.status === 'post') || ts(a) - ts(b));
      const soonAll = upcomingFoot(d).filter((m) => m.status === 'pre' && ts(m) > Date.now());
      const nextTabs = dayTabs(soonAll, false);
      const next = soonAll.filter(byDay).sort((a, b) => ts(a) - ts(b)).slice(0, 6);
      const top = allNews(d).filter(isFoot).slice(0, 3);
      const others = [...d.matches.live, ...d.matches.upcoming].filter((m) => !isFoot(m) && sportOn(m.sport));
      const otherLive = others.filter((m) => m.status === 'live').length;

      let h = hero(d, live, true);
      if (LIVE_OK && !WIDGET && !prefs.notify) h += '<div class="notibar"><span>🔔 Gol olunca bildirim al</span><button class="btn" type="button" data-bell>Aç</button></div>';
      h += dailyBlock(d);
      if (live.length) h += `<div><h2><span class="ldot" aria-hidden="true"></span>Canlı <a href="#canli">Tümü</a></h2>${live.slice(0, 8).map((m) => row(m)).join('')}</div>`;
      h += `<div><h2>Favorilerim <a href="#tercihler">Düzenle</a></h2>${mine.length ? mine.slice(0, 8).map((m) => row(m, { detail: true, countdownOn: true })).join('')
        : '<p class="hint">Favori yok. ☆ ile ekle.</p>'}</div>`;
      if (next.length) h += `<div><h2>Sıradaki <a href="#maclar">Tümü</a></h2>${nextTabs}${next.map((m) => row(m, { countdownOn: true })).join('')}</div>`;
      const bz = buzzCards(d, isFoot, 3);
      if (bz || top.length) h += `<div><h2>Gündem <a href="#haberler">Tümü</a></h2>${bz}${top.length ? newsList(top) : ''}</div>`;
      if (others.length) h += `<a class="teaser" href="#diger"><span><b>Diğer Sporlar</b>Bugün ${others.length} karşılaşma${otherLive ? `, ${otherLive} canlı` : ''}</span><i aria-hidden="true">→</i></a>`;
      return h;
    },
    // Canlı: şu an oynanan maçlar (futbol önce, sonra seçili diğer branşlar)
    canli(d) {
      const foot = d.matches.live.filter(isFoot);
      const other = d.matches.live.filter((m) => !isFoot(m) && sportOn(m.sport));
      const t = foot.length > 1 ? tabs('canli', leagueKeys(foot)) : '';
      const items = foot.filter(byTab(foot.length > 1 ? state.tab.canli || 'all' : 'all'));
      const bell = LIVE_OK && !prefs.notify ? '<div class="notibar"><span>🔔 Gol olunca bildirim al</span><button class="btn" type="button" data-bell>Aç</button></div>' : '';
      const soon = d.matches.upcoming.filter((m) => isFoot(m) && m.status === 'pre' && ts(m) > Date.now()).sort((a, b) => ts(a) - ts(b)).slice(0, 5);
      return `<div><h1><span class="ldot" aria-hidden="true"></span>Canlı</h1>${t}</div>${bell}
        <div>${items.length ? grouped(items, 'live', { detail: true }) : `<p class="hint">${foot.length ? 'Bu seçimde canlı maç yok.' : 'Şu an canlı futbol maçı yok.'}</p>`}</div>
        ${other.length ? `<div><h2>Diğer sporlar</h2>${grouped(other, 'o-live', { detail: true })}</div>` : ''}
        ${!foot.length && soon.length ? `<div><h2>Sıradaki</h2>${soon.map((m) => row(m, { countdownOn: true })).join('')}</div>` : ''}`;
    },
    maclar(d) {
      const all = upcomingFoot(d);
      const dt = dayTabs(all, true);
      const list = all.filter(byDay);
      const t = tabs('maclar', leagueKeys(list));
      const items = list.filter(byTab(state.tab.maclar));
      return `<div><h1>Maçlar</h1><p class="pref-lead">Saatler Türkiye saatiyle (TSİ).</p>${dt}${t}</div>
        <div>${items.length ? grouped(items, 'today', {}) : '<p class="hint">Maç yok.</p>'}</div>`;
    },
    sonuclar(d) {
      const list = d.matches.results.filter(isFoot);
      const t = tabs('sonuclar', leagueKeys(list));
      const items = list.filter(byTab(state.tab.sonuclar));
      return `<div><h1>Sonuçlar</h1>${t}</div>
        <div>${items.length ? grouped(items, 'res', { detail: true }) : '<p class="hint">Biten maç yok.</p>'}</div>`;
    },
    haberler(d) {
      const t = tabs('haberler', [['all', 'Tümü'], ['tr', 'Türkiye'], ['en', 'Dünya']]);
      const tb = state.tab.haberler;
      const items = allNews(d).filter(isFoot).filter((n) => tb === 'all' || (tb === 'tr' ? isTrNews(n) : !isTrNews(n)));
      const top = items.slice(0, 8); const more = items.slice(8);
      const bz = tb === 'all' ? buzzCards(d, isFoot, 5) : '';
      return `<div><h1>Gündem</h1>${t}</div>
        ${bz ? `<div><h2>Konuşulan maçlar</h2>${bz}</div>` : ''}
        <div><h2>Haberler</h2>${top.length ? newsList(top) : '<p class="hint">Haber yok.</p>'}</div>
        ${more.length ? `<div><h2>Diğer haberler</h2><ul class="heads">${more.map((n) => `<li>${esc(n.title)}<span>${esc(n.source)} · ${ago(n.published)}</span></li>`).join('')}</ul></div>` : ''}`;
    },
    diger(d) {
      const vis = (m) => !isFoot(m) && sportOn(m.sport);
      const upcoming = [...d.matches.live, ...d.matches.upcoming].filter(vis);
      const results = d.matches.results.filter(vis);
      const t = tabs('diger', sportKeys([...upcoming, ...results]));
      const f = byTab(state.tab.diger);
      const cat = state.tab.diger;
      const news = allNews(d).filter((n) => !isFoot(n) && sportOn(n.category) && (cat === 'all' || cat === 'fav' || n.category === cat)).slice(0, 6);
      const bz = buzzCards(d, (m) => vis(m) && f(m), 3);
      const up = upcoming.filter(f); const rs = results.filter(f);
      const nc = (d.notConnected || []).filter((x) => sportOn(x.sport) && (cat === 'all' || cat === 'fav' || x.sport === cat));
      return `<div><h1>Diğer Sporlar</h1>${t}</div>
        <div><h2>Maçlar</h2>${up.length ? grouped(up, 'o-today', {}) : '<p class="hint">Maç yok.</p>'}</div>
        <div><h2>Sonuçlar</h2>${rs.length ? grouped(rs, 'o-res', { detail: true }) : '<p class="hint">Biten maç yok.</p>'}</div>
        ${bz || news.length ? `<div><h2>Gündem</h2>${bz}${news.length ? newsList(news) : ''}</div>` : ''}
        ${nc.length ? `<p class="hint">Veri yok: ${esc(nc.map((x) => x.name).join(', '))}.</p>` : ''}`;
    },
    tercihler() {
      const sw = (id, label, on, desc = '') => `<label class="sw"><span>${label}${desc ? `<small>${desc}</small>` : ''}</span><input type="checkbox" data-pref="${id}" ${on ? 'checked' : ''}></label>`;
      const card = (icon, title, body, cls = '') => `<section class="pref${cls}"><h2><span class="pi" aria-hidden="true">${icon}</span>${title}</h2>${body}</section>`;
      const nTxt = `${prefs.teams.length} favori takım, ${prefs.follow.length} ☆ maç`;
      return `<div><h1>Tercihlerim</h1><p class="pref-lead">Seçimlerin yalnızca bu tarayıcıda saklanır.</p></div>
        ${card('⭐', 'Favori takımlar', `<p>Favori takımların maçları her yerde önce gelir; bildirim ve özet onlara göre çalışır.</p>
          <input class="search" id="team-q" type="search" placeholder="Takım ara (ör. Galatasaray)" value="${esc(state.teamQuery)}" autocomplete="off">
          <div id="team-chips">${teamChips()}</div>`, ' pref-teams')}
        <div class="pref-grid">
          ${card('🔔', 'Bildirim', `
            ${sw('notify', 'Gol bildirimi', prefs.notify, `Gol, başlama ve bitiş. Site açıkken gelir.${!HAS_N ? ' Bu tarayıcıda yalnızca ekranda çıkar.' : Notification.permission === 'denied' ? ' Tarayıcı izni kapalı; ayarlardan aç.' : ''}`)}
            ${sw('notifyAll', 'Tüm canlı maçlar', prefs.notifyAll, 'Kapalıysa yalnızca favori ve ☆ maçlar.')}`)}
          ${card('🎨', 'Görünüm', `<div class="themes" role="radiogroup" aria-label="Tema">${THEMES.map(([id, name, desc]) => `<button class="th" type="button" role="radio" data-theme-set="${id}" aria-checked="${(THEMES.find((x) => x[0] === prefs.themeSel) || THEMES[0])[0] === id}">
            <span class="pv pv-${id}" aria-hidden="true"><i></i><i></i><i></i></span><b>${name}</b><small>${desc}</small></button>`).join('')}</div>`)}
          ${card('🧭', 'İçerik', `
            ${sw('turkeyFirst', 'Türkiye maçları önde', prefs.turkeyFirst)}
            <h3 class="pref-sub">Diğer sporlar</h3>
            ${Object.entries(OTHER).map(([k, l]) => sw(`sport:${k}`, l, sportOn(k))).join('')}`)}
          ${card('↺', 'Sıfırla', `<p>${nTxt}.</p><div class="pref-btns">
            <button class="btn" type="button" data-reset="follow">☆ maçları temizle</button>
            <button class="btn" type="button" data-reset="all">Hepsini sıfırla</button></div>`)}
        </div>
        <section class="pref" id="widget"><h2><span class="pi" aria-hidden="true">🧩</span>Widget</h2><p>Kodu kendi sitene yapıştır. Tema, Görünüm'deki seçimdir.</p>
          <label class="sw"><span>Sıradaki maçlar</span><input type="checkbox" data-wopt="maclar" ${state.wMatches ? 'checked' : ''}></label>
          ${SITE ? '' : `<div class="w-prev"><iframe src="${esc(widgetUrl())}" title="Widget önizleme" height="${state.wMatches ? 430 : 260}" loading="lazy"></iframe></div>`}
          <textarea class="w-code" id="w-code" readonly rows="3" aria-label="Widget kodu">${esc(widgetCode())}</textarea>
          <div class="pref-btns"><button class="btn" type="button" data-copy="w-code">Kodu kopyala</button>
          <a class="btn" href="${esc(widgetUrl())}" target="_blank" rel="noopener">Ayrı pencerede aç ↗</a></div></section>`;
    },
  };

  // Takım seçimi: seçililer, Türk takımları, diğer ligler kapalı gruplar halinde; aramada düz liste
  const TR_TEAM_RE = /galatasaray|fenerbah|beşiktaş|trabzon|başakşehir|anadolu efes|tofaş|türk telekom|bahçeşehir|karşıyaka|samsunspor|göztepe|kasımpaşa|konyaspor|alanyaspor|antalyaspor|kayserispor|rizespor|eyüpspor|gaziantep|kocaelispor|gençlerbirliği|karagümrük/i;
  function teamChips() {
    const q = state.teamQuery.trim().toLocaleLowerCase('tr');
    const byComp = new Map(); const names = new Map(); const tr = new Map(); const sportOf = new Map();
    for (const m of allMatches()) {
      if (m.kind !== 'versus' || m.sport === 'tennis' || m.sport === 'other') continue;
      if (!byComp.has(m.competition)) byComp.set(m.competition, { sport: m.sport, teams: new Map() });
      for (const s of [m.home, m.away]) {
        byComp.get(m.competition).teams.set(s.fullName, s.name); names.set(s.fullName, s.name); sportOf.set(s.fullName, m.sport);
        if ((/^Türkiye/.test(m.competition) && !/1\. Lig/.test(m.competition)) || TR_TEAM_RE.test(s.fullName)) tr.set(s.fullName, s.name);
      }
    }
    // Aynı adlı futbol ve basketbol takımları (Fenerbahçe, Beşiktaş …) karışmasın diye karışık listelerde branş işareti
    const chip = (full, name, ico = false) => { const on = prefs.teams.includes(full); return `<button class="chip" type="button" data-team="${esc(full)}" aria-pressed="${on}" title="${esc(full)}">${on ? '★ ' : ''}${ico && sportOf.get(full) !== 'football' ? `${ICON[sportOf.get(full)] || ''} ` : ''}${esc(name)}</button>`; };
    const sorted = (mp) => [...mp.entries()].sort((a, b) => a[1].localeCompare(b[1], 'tr'));
    const sel = prefs.teams.length ? `<div class="chips sel">${prefs.teams.map((t) => chip(t, names.get(t) || t, true)).join('')}</div>` : '<p class="hint">Henüz favori yok. Aşağıdan takıma dokun.</p>';
    if (q) {
      const hit = sorted(names).filter(([full, name]) => full.toLocaleLowerCase('tr').includes(q) || name.toLocaleLowerCase('tr').includes(q));
      return `${sel}<h3 class="pref-sub">Arama sonucu</h3>${hit.length ? `<div class="chips">${hit.map(([f, n]) => chip(f, n, true)).join('')}</div>` : '<p class="hint">Takım bulunamadı.</p>'}`;
    }
    const comps = [...byComp.entries()].sort((a, b) => (b[1].sport === 'football') - (a[1].sport === 'football') || a[0].localeCompare(b[0], 'tr'));
    return `${sel}
      ${tr.size ? `<h3 class="pref-sub">🇹🇷 Türk takımları</h3><div class="chips">${sorted(tr).map(([f, n]) => chip(f, n, true)).join('')}</div>` : ''}
      <h3 class="pref-sub">Tüm ligler</h3>
      ${comps.map(([c, g]) => `<details class="acc" data-acc="${esc(c)}"${state.acc.has(c) ? ' open' : ''}><summary><span class="ico" aria-hidden="true">${ICON[g.sport] || '🏅'}</span>${esc(c)}<span class="acc-n">${g.teams.size}</span></summary>
        <div class="chips">${sorted(g.teams).map(([f, n]) => chip(f, n)).join('')}</div></details>`).join('')}`;
  }

  // ================= Çizim ve yönlendirme =================
  function render(focus) {
    const nav = document.querySelectorAll('#nav a');
    nav.forEach((a) => { if (a.dataset.page === state.page) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    moveInd();
    const ln = $('live-n'); if (ln) { const n = state.data ? state.data.matches.live.filter((m) => isFoot(m) || sportOn(m.sport)).length : 0; ln.textContent = n ? String(n) : ''; ln.hidden = !n; }
    const view = $('view');
    document.body.classList.toggle('wmode', WIDGET);
    if (!state.data && state.page !== 'tercihler') { view.innerHTML = '<p class="muted">Yükleniyor…</p>'; return; }
    view.innerHTML = PAGE[state.page](state.data);
    if (focus) {
      view.classList.remove('enter'); void view.offsetWidth; view.classList.add('enter');
      clearTimeout(state.enterT); state.enterT = setTimeout(() => view.classList.remove('enter'), 1400);
      view.querySelectorAll('.row, .bz, .news li').forEach((el, i) => el.style.setProperty('--i', String(Math.min(i, 14))));
      countUp(view);
    }
    view.querySelectorAll('.meter i[data-w]').forEach((el) => el.style.setProperty('--w', `${Math.min(100, Math.max(0, Number(el.dataset.w) || 0))}%`));
    // Skoru değişen maçları kısa süre vurgula
    for (const id of state.changed) view.querySelectorAll(`[data-id="${CSS.escape(id)}"] .s`).forEach((el) => el.classList.add('flash'));
    if (focus) { view.focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    if (state.data) {
      const bad = state.data.sources.filter((s) => !s.ok);
      $('source-status').textContent = bad.length ? ` · Ulaşılamayan: ${bad.map((s) => s.name).join(', ')}` : '';
    }
  }
  // Menüde aktif sayfanın altındaki kayan çizgi
  function moveInd() {
    const ind = $('nav-ind'); const a = document.querySelector('#nav a[aria-current="page"]');
    if (!ind || !a) return;
    ind.style.setProperty('width', `${a.offsetWidth - 16}px`);
    ind.style.setProperty('transform', `translateX(${a.offsetLeft + 8}px)`);
  }
  // Tabela sayaçları: 0'dan hedef sayıya
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  function countUp(root) {
    if (reduce.matches) return;
    root.querySelectorAll('[data-n]').forEach((el) => {
      const n = Number(el.dataset.n) || 0; const t0 = performance.now(); const dur = 900;
      const step = (t) => { const k = Math.min(1, (t - t0) / dur); el.textContent = String(Math.round(n * (1 - (1 - k) ** 3))); if (k < 1) requestAnimationFrame(step); };
      el.textContent = '0'; requestAnimationFrame(step);
    });
  }
  // Üstteki kayan skor şeridi: canlı ve biten futbol maçları
  function ticker(d) {
    const el = $('ticker');
    const pick = [...d.matches.live.filter(isFoot).sort((a, b) => rank(b) - rank(a)),
      ...d.matches.results.filter(isFoot).sort((a, b) => rank(b) - rank(a))]
      .filter((m) => m.kind === 'versus' && m.home.score != null).slice(0, 16);
    if (!pick.length) { el.textContent = ''; return; }
    const item = (m) => `<span>${m.status === 'live' ? `<span class="tl">${esc(m.statusText || 'CANLI')}</span> ` : `<span class="tc">${ICON[m.sport] || ''} ${esc(m.competition)}</span>`}${esc(m.home.name)} <b>${esc(m.home.score)} – ${esc(m.away.score)}</b> ${esc(m.away.name)}</span>`;
    const one = pick.map(item).join('');
    el.innerHTML = `<div class="ticker-track"><span class="ticker-set">${one}</span><span class="ticker-set" aria-hidden="true">${one}</span></div>`;
    el.firstChild.style.setProperty('--dur', `${Math.max(30, pick.length * 6)}s`);
  }
  window.addEventListener('resize', moveInd);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(moveInd);

  function route() {
    const p = location.hash.slice(1);
    state.page = WIDGET ? 'widget' : PAGES.includes(p) ? p : 'ana';
    render(true);
  }

  function alerts(d, err) {
    const out = [];
    if (err) out.push(`Veri alınamadı (${esc(err)}).${state.data ? ' Bilgiler eski olabilir.' : ''}`);
    if (d) {
      const sc = d.sources.filter((s) => s.kind === 'scores');
      if (sc.length && sc.every((s) => !s.ok && !s.stale)) out.push('Skorlar alınamadı; liste eksik olabilir.');
      const stale = d.sources.filter((s) => s.stale);
      if (stale.length) out.push(`Eski veri gösteriliyor: ${stale.map((s) => esc(s.name)).join(', ')}`);
      const age = Date.now() - Date.parse(d.generatedAt);
      if (!SITE && age > 45 * 60e3) out.push(`Maç listesi ${esc(hm.format(new Date(d.generatedAt)))}'de güncellendi. Canlı skorlar anlık.`);
    }
    $('alerts').innerHTML = out.map((t) => `<p class="alert">${t}</p>`).join('');
  }

  async function load() {
    if (state.busy) return;
    state.busy = true; clearTimeout(state.timer);
    const btn = $('refresh'); btn.classList.add('spin'); btn.disabled = true;
    let wait = 300;
    try {
      const res = await fetch(DATA_URL, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = await res.json();
      reapplyLive(d);
      const all = [...d.matches.live, ...d.matches.upcoming, ...d.matches.results];
      state.changed = new Set(state.data ? all.filter((m) => state.prevScores.has(m.id) && state.prevScores.get(m.id) !== scoreKey(m)).map((m) => m.id) : []);
      state.prevScores = new Map(all.map((m) => [m.id, scoreKey(m)]));
      const first = !state.data;
      state.data = d; wait = d.refreshInSec || 300;
      $('updated').textContent = `Güncelleme ${hm.format(new Date(d.generatedAt))}`;
      $('today').textContent = longDate.format(new Date(d.generatedAt));
      render(first); alerts(d, null); ticker(d);
      setTimeout(pollLive, 1500);
    } catch (e) {
      alerts(state.data, e.message);
      if (!state.data) { $('view').innerHTML = '<p class="hint">Veri alınamadı.</p>'; $('updated').textContent = 'Veri alınamadı'; }
    } finally {
      state.busy = false; btn.classList.remove('spin'); btn.disabled = false;
      state.timer = setTimeout(() => { if (!document.hidden) load(); }, wait * 1000);
    }
  }

  // ================= Canlı skor (tarayıcıdan doğrudan ESPN) =================
  // Site yarım saatte bir derlenir; canlı maç varken skorlar 15 sn'de bir doğrudan kaynaktan çekilir.
  // Yalnızca site.api.espn.com'a, yalnızca okuma isteği gider (CSP connect-src ile sınırlı). Gelen her metin kaçışlanır.
  const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/';
  const LIVE_OK = !SITE && typeof fetch === 'function';
  const ST_TR = { FT: 'MS', 'Full Time': 'MS', Final: 'Bitti', HT: 'İY', Halftime: 'Devre arası', AET: 'Uzatmalarda bitti', 'FT-Pens': 'Penaltılarla bitti', 'End of Period': 'Periyot sonu', 'Final/OT': 'Uzatmada bitti', '1st': '1. set', '2nd': '2. set', '3rd': '3. set', '4th': '4. set', '5th': '5. set' };
  const stTr = (s) => ST_TR[s] || s;
  const nyYmd = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t).replace(/-/g, '');
  function espnStatus(st) {
    const t = (st && st.type) || {}; const n = t.name || '';
    if (/POSTPONED/.test(n)) return 'postponed';
    if (/CANCEL|ABANDON|FORFEIT/.test(n)) return 'canceled';
    return t.state === 'in' ? 'live' : t.state === 'post' ? 'post' : 'pre';
  }
  const who = (d) => (d.athletesInvolved && d.athletesInvolved[0] ? d.athletesInvolved[0].shortName || d.athletesInvolved[0].displayName : '?');
  function facts(c) {
    const goals = (c.details || []).filter((d) => d.scoringPlay && !d.shootout).map((d) => `${who(d)} ${d.clock ? d.clock.displayValue : ''}${d.ownGoal ? ' (k.k.)' : d.penaltyKick ? ' (p)' : ''}`.trim());
    const reds = (c.details || []).filter((d) => d.redCard).map((d) => `${who(d)} ${d.clock ? d.clock.displayValue : ''}`.trim());
    return { goals, reds };
  }
  // Maç notundaki skor satırları (lib/notes.js ile aynı ifadeler)
  const SCORE_LINE = /^(Canlı \(|Berabere:|Kazanan:|Bitti:|Goller:|Gol yok\.|Kırmızı kart:)/;
  function scoreLines(m) {
    if (m.status !== 'live' && m.status !== 'post') return [];
    const sc = `${m.home.name} ${m.home.score}–${m.away.score} ${m.away.name}`; const h = Number(m.home.score); const a = Number(m.away.score);
    const out = [m.status === 'live' ? `Canlı (${m.statusText || '-'}): ${sc}.` : h === a ? (m.sport === 'football' ? `Berabere: ${sc}.` : `Bitti: ${sc}.`) : `Kazanan: ${h > a ? m.home.name : m.away.name}.`];
    if (m.facts) {
      if (m.facts.goals.length) out.push(`Goller: ${m.facts.goals.join(', ')}.`);
      else if (m.status === 'post' && h === 0 && a === 0) out.push('Gol yok.');
      if (m.facts.reds.length) out.push(`Kırmızı kart: ${m.facts.reds.join(', ')}.`);
    }
    return out;
  }
  // Sorgulanacak maçlar: canlı olanlar ve başlama saati geçtiği halde listede hâlâ "başlamadı" görünenler.
  // ESPN (futbol, NBA, tenis) lig skor tablosundan; EuroLeague/EuroCup maç başına resmî API'den okunur.
  const ELAPI = 'https://api-live.euroleague.net/v2/competitions/';
  function liveTargets() {
    const out = { leagues: new Set(), el: [] };
    if (!state.data) return out;
    const now = Date.now();
    for (const m of [...state.data.matches.live, ...state.data.matches.upcoming]) {
      if (m.kind !== 'versus') continue;
      if (!(m.status === 'live' || (m.status === 'pre' && ts(m) <= now + 60e3 && ts(m) > now - 4 * 3600e3))) continue;
      if (/^espn-/.test(m.id) && m.league) out.leagues.add(m.league);
      else if (/^el-[A-Z]\d{4}_\d+$/.test(m.id)) out.el.push(m);
    }
    return out;
  }
  const liveCache = new Map(); // id → {at, patch}: yeni data.json eski skor getirirse canlı veri korunur
  function applyPatch(m, p) {
    const before = { status: m.status, score: `${m.home.score}-${m.away.score}` };
    Object.assign(m, { status: p.status, statusText: p.statusText });
    m.home = { ...m.home, score: p.hs, winner: p.hw }; m.away = { ...m.away, score: p.as, winner: p.aw };
    if (p.info !== undefined) m.info = p.info;
    if (p.facts) { m.facts = p.facts; m.info = [p.facts.goals.length ? `⚽ ${p.facts.goals.join(', ')}` : '', p.facts.reds.length ? `🟥 ${p.facts.reds.join(', ')}` : ''].filter(Boolean).join(' · ') || m.info; }
    if (m.note || m.status !== 'pre') m.note = [...scoreLines(m), ...(m.note || []).filter((x) => !SCORE_LINE.test(x))];
    return before;
  }
  // Maçı durumuna göre doğru listeye taşı (yaklaşan → canlı → sonuç)
  function regroup(d) {
    const all = [...d.matches.live, ...d.matches.upcoming, ...d.matches.results];
    d.matches.live = all.filter((m) => m.status === 'live');
    d.matches.results = all.filter((m) => m.status === 'post' || (m.status === 'canceled' && d.matches.results.includes(m)));
    d.matches.upcoming = all.filter((m) => !d.matches.live.includes(m) && !d.matches.results.includes(m));
  }
  function reapplyLive(d) {
    const gen = Date.parse(d.generatedAt);
    let any = false;
    for (const m of [...d.matches.live, ...d.matches.upcoming, ...d.matches.results]) {
      const c = liveCache.get(m.id); if (c && c.at > gen) { applyPatch(m, c.patch); any = true; }
    }
    if (any) regroup(d);
  }
  let polling = false;
  const getJson = (u) => fetch(u, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }).then((r) => (r.ok ? r.json() : null));
  function side2(home, away, pre) { return { hs: pre ? null : String(home.score ?? ''), as: pre ? null : String(away.score ?? ''), hw: !!home.winner, aw: !!away.winner }; }
  // ESPN skor tablosu → {id: yama}
  function espnPatches(data, byId, out) {
    for (const e of data.events || []) {
      // Takım sporları: e.competitions[0]; tenis: e.groupings[].competitions[]
      const comps = e.groupings ? e.groupings.flatMap((g) => g.competitions || []).map((c) => [`espn-${c.id}`, c]) : [[`espn-${e.id}`, e.competitions && e.competitions[0]]];
      for (const [id, c] of comps) {
        const m = byId.get(id); if (!m || !c || !c.competitors) continue;
        const status = espnStatus(c.status || e.status); const st = ((c.status || e.status) || {}).type || {}; const pre = status === 'pre';
        if (m.sport === 'tennis') {
          const [a, b] = c.competitors; const sets = (t) => (t.linescores || []).filter((x) => x.winner).length;
          const line = (a.linescores || []).map((x, k) => `${x.value}-${((b.linescores || [])[k] || {}).value ?? ''}`).join(' ');
          out.set(id, { status, statusText: pre ? null : stTr(st.shortDetail), hs: pre ? null : String(sets(a)), as: pre ? null : String(sets(b)), hw: !!a.winner, aw: !!b.winner, info: pre ? m.info : `Setler: ${line}` });
        } else {
          const home = c.competitors.find((x) => x.homeAway === 'home') || c.competitors[0];
          const away = c.competitors.find((x) => x.homeAway === 'away') || c.competitors[1];
          out.set(id, { status, statusText: pre ? null : stTr(st.shortDetail), ...side2(home, away, pre), facts: m.sport === 'football' ? facts(c) : null });
        }
      }
    }
  }
  // EuroLeague tek maç → yama (bu kaynak canlı skoru gecikmeli verebilir)
  function elPatch(m, g) {
    if (!g || !g.local || !g.road) return null;
    const hs = g.local.score; const as = g.road.score; const started = Date.now() >= ts(m);
    if (g.played) return { status: 'post', statusText: 'Bitti', hs: String(hs), as: String(as), hw: hs > as, aw: as > hs };
    if (!started) return null;
    const has = hs || as;
    return { status: 'live', statusText: has ? 'Canlı' : 'Başladı · skor maç sonunda', hs: has ? String(hs) : null, as: has ? String(as) : null, hw: false, aw: false };
  }
  async function pollLive() {
    if (!LIVE_OK || polling || !state.data || (document.hidden && !(prefs.notify && canNotify()))) return;
    const tg = liveTargets(); if (!tg.leagues.size && !tg.el.length) return;
    polling = true;
    const now = Date.now(); const dates = `${nyYmd(now - 12 * 3600e3)}-${nyYmd(now)}`;
    const byId = new Map(allMatches().map((m) => [m.id, m]));
    const events = [];
    try {
      const patches = new Map(); let ok = 0;
      const jobs = [...tg.leagues].map((l) => getJson(`${ESPN}${l}/scoreboard?dates=${/^tennis\//.test(l) ? nyYmd(now) : dates}`).then((d) => { if (d) { ok++; espnPatches(d, byId, patches); } }));
      for (const m of tg.el) {
        const [, comp, season, code] = /^el-([A-Z])(\d{4})_(\d+)$/.exec(m.id);
        jobs.push(getJson(`${ELAPI}${comp}/seasons/${comp}${season}/games/${code}`).then((g) => { if (g) { ok++; const p = elPatch(m, g); if (p) patches.set(m.id, p); } }));
      }
      await Promise.allSettled(jobs);
      let changed = false;
      for (const [id, patch] of patches) {
        const m = byId.get(id);
        if (patch.status === m.status && patch.hs === m.home.score && patch.as === m.away.score && patch.statusText === m.statusText) continue;
        liveCache.set(m.id, { at: Date.now(), patch });
        const before = applyPatch(m, patch);
        changed = true;
        if (`${m.home.score}-${m.away.score}` !== before.score && patch.status !== 'pre') state.changed.add(m.id);
        events.push({ m, before });
      }
      if (changed) {
        regroup(state.data);
        state.prevScores = new Map(allMatches().map((m) => [m.id, scoreKey(m)]));
        for (const ev of events) announce(ev.m, ev.before);
        render(false); ticker(state.data);
      }
      if (ok) { state.liveAt = Date.now(); $('updated').textContent = `Canlı skor ${hm.format(new Date())}`; }
    } catch { /* ağ hatası: bir sonraki turda yeniden denenir */ } finally { polling = false; }
  }
  if (LIVE_OK) {
    setInterval(pollLive, 15e3);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pollLive(); });
  }

  // ================= Bildirim (gol, başlama, bitiş) =================
  // Sunucu yoktur: bildirim, site (ya da widget) bir sekmede açıkken gelir; sekme arka planda olsa da çalışır.
  // Android Chrome sayfa içinden bildirim açamaz; bu yüzden yalnızca bildirim gösteren, önbellek tutmayan
  // küçük bir hizmet çalışanı (sw.js) kullanılır. Ekranda her zaman kısa bir uyarı da çıkar.
  const HAS_N = typeof Notification === 'function';
  const canNotify = () => HAS_N && Notification.permission === 'granted';
  let swReg = null;
  async function swReady() {
    if (swReg || SITE || WIDGET || !('serviceWorker' in navigator)) return swReg;
    try { swReg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; } catch { swReg = null; }
    return swReg;
  }
  async function notify(title, body, tag) {
    if (!canNotify()) return;
    const opt = { body, tag, renotify: true, lang: 'tr', vibrate: [180, 80, 180] };
    try { const r = await swReady(); if (r) { await r.showNotification(title, opt); return; } } catch { /* aşağıdaki yola düş */ }
    try { const n = new Notification(title, opt); n.onclick = () => { window.focus(); n.close(); }; } catch { /* yalnızca ekran uyarısı */ }
  }
  function toast(text) {
    const box = $('toast'); if (!box) return;
    const el = document.createElement('div'); el.className = 'toast-i'; el.textContent = text;
    box.appendChild(el); setTimeout(() => el.remove(), 7000);
  }
  const mine = (m) => isFav(m) || isFollowed(m);
  const wants = (m) => mine(m) || (prefs.notify && prefs.notifyAll && isFoot(m));
  function announce(m, before) {
    if (!wants(m)) return;
    const sc = `${m.home.name} ${m.home.score ?? ''}–${m.away.score ?? ''} ${m.away.name}`;
    let title = ''; let body = '';
    if (before.status === 'pre' && m.status === 'live') { title = 'Maç başladı'; body = `${m.home.name} – ${m.away.name}`; }
    else if (m.status === 'post' && before.status !== 'post') { title = 'Maç bitti'; body = sc; }
    else if (m.status === 'live' && m.sport === 'football' && `${m.home.score}-${m.away.score}` !== before.score) {
      const [bh, ba] = before.score.split('-').map(Number);
      const team = Number(m.home.score) > bh ? m.home.name : Number(m.away.score) > ba ? m.away.name : '';
      const g = m.facts && m.facts.goals.length ? ` · ${m.facts.goals[m.facts.goals.length - 1]}` : '';
      title = team ? `⚽ GOL · ${team}` : 'Skor değişti';
      body = `${sc}${g}`;
    }
    if (!title) return;
    if (mine(m)) logEvent({ t: Date.now(), id: m.id, title, body });
    toast(`${title}: ${body}`);
    if (prefs.notify) notify(title, `${body}\n${m.competition}`, m.id);
  }
  // Bildirimi aç: tarayıcı izni istenir (yalnızca dokunuşla), izin varsa deneme bildirimi gönderilir
  async function enableNotify() {
    prefs.notify = true; savePrefs();
    if (!HAS_N) { toast('Bu tarayıcı bildirim desteklemiyor; uyarılar ekranda çıkar.'); render(false); return; }
    const p = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    if (p === 'granted') {
      await notify('Bildirim açık', prefs.notifyAll ? 'Canlı maçlarda gol, başlama ve bitiş.' : 'Favori ve ☆ maçlarda gol, başlama ve bitiş.', 'test');
      if (!prefs.notifyAll && !prefs.teams.length && !prefs.follow.length) toast('Bildirim açık. Maçları ☆ ile takip et.');
    } else toast('İzin verilmedi. Tarayıcı ayarlarından açabilirsin.');
    render(false);
  }
  if (prefs.notify && canNotify()) swReady();

  // ================= Maç ayrıntısı (not açılınca) =================
  // Aralarındaki maçlar, son 5 maç skorları ve ilk 11. İstek yalnızca not açılınca yapılır.
  const details = new Map(); // id → {st: 'loading'|'ok'|'err', lines: [[başlık, metin]]}
  const dmy = (iso) => new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso));
  const RES = { W: 'G', D: 'B', L: 'M' };
  const trN = (s) => String(s || '?').replace(/[A-Za-z]+/g, (w) => ((state.data && state.data.trNames) || {})[w] || w);
  function parseSummary(m, s) {
    const lines = [];
    const h2h = (s.seasonseries || []).find((x) => x.type === 'head-to-head') || null;
    const games = h2h && (h2h.events || []).filter((e) => e.status === 'post' || (e.statusType && e.statusType.completed)).sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 5);
    if (games && games.length) {
      lines.push(['Aralarındaki maçlar', games.map((e) => {
        const hc = (e.competitors || []).find((c) => c.homeAway === 'home') || {}; const ac = (e.competitors || []).find((c) => c.homeAway === 'away') || {};
        const nm = (c) => trN(c.team && c.team.displayName);
        return `${dmy(e.date)} ${nm(hc)} ${hc.score ?? '?'}–${ac.score ?? '?'} ${nm(ac)}`;
      }).join(' · ')]);
    }
    for (const t of s.lastFiveGames || []) {
      const ev = (t.events || []).slice(-5).reverse(); // en yeni önce
      if (!ev.length) continue;
      const tid = t.team && String(t.team.id);
      lines.push([`${trN(t.team && t.team.displayName)} · son 5`, ev.map((g) => {
        const home = String(g.homeTeamId) === tid;
        const own = home ? g.homeTeamScore : g.awayTeamScore; const opp = home ? g.awayTeamScore : g.homeTeamScore;
        return `${RES[g.gameResult] || '-'} ${own}-${opp} ${trN(g.opponent && g.opponent.displayName)}${home ? '' : ' (d)'}`;
      }).join(' · ')]);
    }
    for (const r of s.rosters || []) {
      const xi = (r.roster || []).filter((p) => p.starter).map((p) => (p.athlete && (p.athlete.shortName || p.athlete.displayName)) || '?');
      if (xi.length >= 11) lines.push([`${trN(r.team && r.team.displayName)} · ilk 11${r.formation ? ` (${r.formation})` : ''}`, xi.join(', ')]);
    }
    return lines;
  }
  async function loadDetail(m) {
    if (!LIVE_OK || !m.league || !/^soccer\//.test(m.league) || !/^espn-/.test(m.id)) return;
    const cur = details.get(m.id); if (cur && (cur.st === 'loading' || (cur.st === 'ok' && Date.now() - cur.at < 5 * 60e3))) return;
    details.set(m.id, { st: 'loading' }); render(false);
    try {
      const r = await fetch(`${ESPN}${m.league}/summary?event=${encodeURIComponent(m.id.slice(5))}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) throw new Error(String(r.status));
      details.set(m.id, { st: 'ok', at: Date.now(), lines: parseSummary(m, await r.json()) });
    } catch { details.set(m.id, { st: 'err' }); }
    render(false);
  }
  // Ayrıntıda skorlu son 5 maç varsa nottaki kısa "Son 5 maç" satırı tekrar edilmez
  function noteLines(m) {
    const d = details.get(m.id);
    const dup = d && d.st === 'ok' && d.lines.some(([k]) => k.endsWith('son 5'));
    return dup ? m.note.filter((x) => !x.startsWith('Son 5 maç:')) : m.note;
  }
  function detailHtml(m) {
    const d = details.get(m.id); if (!d) return '';
    if (d.st === 'loading') return '<p class="muted">Ayrıntılar yükleniyor…</p>';
    if (d.st === 'err') return '<p class="muted">Ayrıntı alınamadı.</p>';
    return d.lines.map(([k, v]) => `<p><b>${esc(k)}:</b> ${esc(v)}</p>`).join('');
  }

  // ================= Olaylar =================
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { const v = t.dataset.tab; const i = v.indexOf(':'); state.tab[v.slice(0, i)] = v.slice(i + 1); render(false); return; }
    const nt = e.target.closest('[data-note]');
    if (nt) {
      const id = nt.dataset.note; if (state.notes.has(id)) state.notes.delete(id); else state.notes.add(id);
      render(false);
      const m = state.notes.has(id) && allMatches().find((x) => x.id === id); if (m) loadDetail(m);
      return;
    }
    const o = e.target.closest('[data-open]');
    if (o) { state.open.add(o.dataset.open); render(false); return; }
    const fb = e.target.closest('[data-follow]');
    if (fb) {
      const id = fb.dataset.follow; const on = !prefs.follow.includes(id);
      prefs.follow = on ? [...prefs.follow, id] : prefs.follow.filter((x) => x !== id);
      // Eski maçların kimliklerini birikmesin diye yalnızca güncel listedekiler tutulur.
      const ids = new Set(allMatches().map((m) => m.id)); prefs.follow = prefs.follow.filter((x) => ids.has(x));
      savePrefs();
      fb.setAttribute('aria-pressed', on); fb.textContent = on ? '★' : '☆'; fb.title = on ? 'Takibi bırak' : 'Takip et';
      fb.classList.remove('pop'); void fb.offsetWidth; fb.classList.add('pop');
      if (state.page === 'ana') setTimeout(() => render(false), 350);
      return;
    }
    const tm = e.target.closest('[data-team]');
    if (tm) {
      const n = tm.dataset.team;
      prefs.teams = prefs.teams.includes(n) ? prefs.teams.filter((x) => x !== n) : [...prefs.teams, n];
      savePrefs(); $('team-chips').innerHTML = teamChips(); return;
    }
    if (e.target.closest('[data-bell]')) { enableNotify(); return; }
    const cp = e.target.closest('[data-copy]');
    if (cp) {
      const ta = $(cp.dataset.copy); const done = () => { cp.textContent = 'Kopyalandı ✓'; setTimeout(() => { cp.textContent = 'Kodu kopyala'; }, 1800); };
      if (navigator.clipboard) navigator.clipboard.writeText(ta.value).then(done, () => { ta.select(); });
      else { ta.select(); document.execCommand('copy'); done(); }
      return;
    }
    const th = e.target.closest('[data-theme-set]');
    if (th) { prefs.themeSel = th.dataset.themeSet; savePrefs(); applyTheme(); render(false); return; }
    const rs = e.target.closest('[data-reset]');
    if (rs) {
      if (rs.dataset.reset === 'follow') prefs.follow = [];
      else prefs = JSON.parse(JSON.stringify(DEFAULTS));
      savePrefs(); applyTheme(); render(false);
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.dataset && e.target.dataset.wopt) { state.wMatches = e.target.checked; render(false); return; }
    const p = e.target.dataset && e.target.dataset.pref; if (!p) return;
    if (p === 'notify') {
      if (e.target.checked) enableNotify(); else { prefs.notify = false; savePrefs(); render(false); }
      return;
    }
    if (p.startsWith('sport:')) prefs.sports[p.slice(6)] = e.target.checked; else prefs[p] = e.target.checked;
    savePrefs();
  });
  document.addEventListener('toggle', (e) => {
    const k = e.target.dataset && e.target.dataset.acc; if (k == null) return;
    if (e.target.open) state.acc.add(k); else state.acc.delete(k);
  }, true);
  document.addEventListener('input', (e) => {
    if (e.target.id === 'team-q') { state.teamQuery = e.target.value; $('team-chips').innerHTML = teamChips(); }
  });
  $('refresh').addEventListener('click', load);
  window.addEventListener('hashchange', route);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.data && Date.now() - Date.parse(state.data.generatedAt) > (state.data.refreshInSec || 300) * 1000) load();
  });
  // Geri sayımları her 30 sn'de bir güncelle
  setInterval(() => document.querySelectorAll('.cd[data-start]').forEach((el) => { el.textContent = countdown(el.dataset.start); }), 30e3);

  // Üstteki dijital saat (Türkiye saati)
  function tick() {
    const p = trParts(Date.now());
    document.querySelectorAll('.dc-hm').forEach((el) => { el.innerHTML = `${p.hour}<span class="col">:</span>${p.minute}`; });
    document.querySelectorAll('.dc-s').forEach((el) => { el.textContent = `:${p.second}`; });
  }
  tick();
  setInterval(tick, 1000);

  $('today').textContent = longDate.format(new Date());
  route();
  load();
})();
