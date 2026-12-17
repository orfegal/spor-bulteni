'use strict';
(() => {
  // ================= Ayarlar ve yardımcılar =================
  const TZ = 'Europe/Istanbul';
  // Uygulama futbol odaklıdır; diğer branşlar ayrı "Diğer Sporlar" sayfasında yer alır.
  const OTHER = { basketball: 'Basketbol', tennis: 'Tenis', motorsport: 'Motor Sporları', other: 'Diğer' };
  const PAGES = ['ana', 'maclar', 'sonuclar', 'haberler', 'diger', 'tercihler'];
  const isFoot = (x) => (x.sport || x.category) === 'football';
  const PER_LEAGUE = 5;
  const DATA_URL = document.documentElement.dataset.src || '/api/bulletin';
  const KEY = 'spor-bulteni-tercihler-v1';
  const $ = (id) => document.getElementById(id);

  // Tıklama tuzağına (clickjacking) karşı: yayınlanan site başka bir sayfanın içine gömülürse içerik gösterilmez.
  if (document.documentElement.dataset.src && window.top !== window.self) {
    document.body.textContent = 'Bu sayfa yalnızca kendi adresinde açılabilir.';
    return;
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Ziyaretçi başka siteye yönlendirilmez: kaynaklar sayfanın altındaki Kaynakça'da düz metin olarak listelenir.
  const ICON = { football: '⚽', basketball: '🏀', tennis: '🎾', motorsport: '🏎️', other: '🥊' };
  const comp = (m) => `<span class="ico" aria-hidden="true">${ICON[m.sport] || '🏅'}</span>${esc(m.competition)}`;
  const cite = (n) => { if (state.cites && !state.cites.some((c) => c.title === n.title)) state.cites.push(n); };
  const f = (o) => new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, ...o });
  const hm = f({ hour: '2-digit', minute: '2-digit' });
  const dayF = f({ year: 'numeric', month: '2-digit', day: '2-digit' });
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
    return f({ day: 'numeric', month: 'short' }).format(d);
  }
  function ago(ms) { const m = Math.round((Date.now() - ms) / 6e4); return m < 60 ? `${Math.max(m, 1)} dk önce` : `${Math.floor(m / 60)} sa önce`; }
  function countdown(iso) {
    const m = Math.round((Date.parse(iso) - Date.now()) / 6e4);
    if (m <= 0) return 'başlamak üzere';
    if (m < 60) return `${m} dk sonra`;
    return `${Math.floor(m / 60)} sa ${m % 60} dk sonra`;
  }

  // ================= Tercihler (yalnızca bu tarayıcıda saklanır) =================
  const DEFAULTS = { sports: { basketball: true, tennis: true, motorsport: true, other: true }, teams: [], follow: [], turkeyFirst: true };
  function loadPrefs() {
    try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); if (p) return { ...DEFAULTS, ...p, sports: { ...DEFAULTS.sports, ...p.sports } }; } catch { /* depolama kapalı olabilir */ }
    return JSON.parse(JSON.stringify(DEFAULTS));
  }
  let prefs = loadPrefs();
  function savePrefs() { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* yoksay */ } }

  // ================= Temalar =================
  // [kimlik, ad, açıklama, tarayıcı çubuğu rengi]
  const THEMES = [
    ['altin', 'Altın Gece', 'Antrasit zemin, altın gradyan ve parıltı (varsayılan)', '#141519'],
    ['gece', 'Gece Maçı', 'Koyu çim yeşili, sarı ve kırmızı vurgu', '#07120d'],
    ['lacivert', 'Lacivert Arena', 'Gece mavisi, altın sarısı vurgu', '#070b18'],
    ['derbi', 'Kırmızı Derbi', 'Koyu bordo, kırmızı ve kehribar', '#0d0809'],
    ['gunduz', 'Gündüz', 'Açık renk, gün ışığında okunaklı', '#f3f5f2'],
  ];
  function applyTheme() {
    const t = THEMES.find((x) => x[0] === prefs.themeSel) || THEMES[0]; // seçim yoksa varsayılan: Altın Gece
    document.documentElement.setAttribute('data-theme', t[0]);
    const mc = document.querySelector('meta[name="theme-color"]'); if (mc) mc.setAttribute('content', t[3]);
  }
  applyTheme();

  const state = { data: null, page: 'ana', tab: {}, open: new Set(), timer: null, busy: false, prevScores: new Map(), changed: new Set(), teamQuery: '', notes: new Set(), cites: [] };

  // ================= Veri yardımcıları =================
  const allMatches = () => (state.data ? [...state.data.matches.live, ...state.data.matches.upcoming, ...state.data.matches.results] : []);
  const sportOn = (s) => s === 'football' || prefs.sports[s] !== false;
  const isFav = (m) => m.kind === 'versus' && (prefs.teams.includes(m.home.fullName) || prefs.teams.includes(m.away.fullName));
  const isFollowed = (m) => prefs.follow.includes(m.id);
  const rank = (m) => (isFav(m) || isFollowed(m) ? 1000 : 0) + (prefs.turkeyFirst ? m.priority : m.tier || m.priority);
  const scoreKey = (m) => (m.kind === 'versus' ? `${m.home.score}-${m.away.score}-${m.status}` : m.status);

  // ================= Parçalar =================
  function row(m, { detail = false, countdownOn = false } = {}) {
    let t = esc(when(m.start)); let cls = 't';
    if (m.status === 'live') { t = `CANLI${m.statusText && m.statusText !== 'Canlı' ? ` ${esc(m.statusText)}` : ''}`; cls += ' live'; }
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
    const cd = countdownOn && m.status === 'pre' ? ` <span class="cd" data-start="${esc(m.start)}">${countdown(m.start)}</span>` : '';
    const fl = isFollowed(m);
    return `<div class="row${isFav(m) ? ' fav' : ''}${m.status === 'live' ? ' is-live' : ''}" data-id="${esc(m.id)}">
      <span class="${cls}">${t}</span>
      <span class="m">${m.note ? `<button class="mt" type="button" data-note="${esc(m.id)}" aria-expanded="${state.notes.has(m.id)}">${teams}</button>` : teams}${cd}</span>
      <span class="s">${score}</span>
      <button class="follow" type="button" data-follow="${esc(m.id)}" aria-pressed="${fl}" aria-label="${fl ? 'Takibi bırak' : 'Maçı takip et'}" title="${fl ? 'Takibi bırak' : 'Takip et'}">${fl ? '★' : '☆'}</button>
      ${d ? `<span class="d">${esc(d)}</span>` : ''}
      ${m.note && state.notes.has(m.id) ? `<div class="mnote">${m.note.map((x) => `<p>${esc(x)}</p>`).join('')}</div>` : ''}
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
    return `<div class="tabs" role="group" aria-label="Filtre">${keys.map(([k, l]) => `<button type="button" data-tab="${page}:${k}" aria-pressed="${cur === k}">${l}</button>`).join('')}</div>`;
  }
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
  // Sayfalarda yalnızca Türkçe haberler gösterilir; İngilizce kaynaklar gündem sayımında kullanılır ve Kaynakça'da anılır.
  const allNews = (d) => [...d.highlights, ...d.moreNews].filter((n) => n.lang === 'tr').sort((a, b) => (b.score || 0) - (a.score || 0));
  const TR_RE = /galatasaray|fenerbah|beşiktaş|trabzonspor|başakşehir|süper lig|milli takım|tff|türk futbol|kocaelispor|göztepe|samsunspor|kasımpaşa|alanyaspor|antalyaspor|konyaspor|kayserispor|rizespor|eyüpspor|gaziantep|gençlerbirliği|karagümrük|kasımpaşa/i;
  const isTrNews = (n) => TR_RE.test(`${n.title} ${n.summary || ''}`);

  function newsList(items) {
    items.forEach(cite);
    return `<ol class="news">${items.map((n) => `<li>
      <h4>${esc(n.title)}</h4>
      ${n.summary ? `<p>${esc(n.summary)}</p>` : ''}
      <div class="src">${esc(n.source)} · ${ago(n.published)}</div>
    </li>`).join('')}</ol>`;
  }

  // Bugünün özeti: tamamen veriden üretilen birkaç cümle (yorum veya tahmin içermez).
  function summary(d) {
    const vis = isFoot;
    const today = [...d.matches.live, ...d.matches.upcoming].filter(vis).filter((m) => m.status !== 'postponed' && m.status !== 'canceled');
    const todayOnly = today.filter((m) => dayF.format(new Date(m.start)) === dayF.format(Date.now()));
    const parts = [];
    const leagues = new Set(todayOnly.map((m) => m.competition));
    const liveN = d.matches.live.filter(vis).length;
    if (todayOnly.length) parts.push(`Bugün futbolda <b>${leagues.size}</b> lig ve turnuvada <b>${todayOnly.length}</b> maç var${liveN ? `, şu an <b>${liveN}</b> maç canlı` : ''}.`);
    else parts.push('Bugün için listelenen futbol maçı bulunmuyor.');
    const fav = today.filter(isFav).sort((a, b) => ts(a) - ts(b))[0];
    if (fav) parts.push(`Takımın: <b>${esc(fav.home.name)} – ${esc(fav.away.name)}</b>, ${esc(when(fav.start))} (${esc(fav.competition)}).`);
    const big = today.filter((m) => m.kind === 'versus' && m.turkish && !isFav(m)).sort((a, b) => b.priority - a.priority || ts(a) - ts(b))[0];
    if (big) parts.push(`Türkiye'de öne çıkan: <b>${esc(big.home.name)} – ${esc(big.away.name)}</b>, ${esc(when(big.start))}.`);
    const res = d.matches.results.filter(vis).filter((m) => m.kind === 'versus' && m.turkish).sort((a, b) => b.priority - a.priority)[0];
    if (res) parts.push(`Son sonuç (${esc(res.competition)}): <b>${esc(res.home.name)} ${esc(res.home.score)}–${esc(res.away.score)} ${esc(res.away.name)}</b>.`);
    return parts.join(' ');
  }

  // ================= Sayfalar =================
  function buzzCards(d, filter, n) {
    const byId = new Map(allMatches().map((m) => [m.id, m]));
    const list = (d.buzz || []).map((b) => ({ ...b, m: byId.get(b.id) })).filter((b) => b.m && filter(b.m)).slice(0, n);
    if (!list.length) return '';
    const max = Math.max(1, ...list.map((b) => b.score));
    list.forEach((b) => b.refs.forEach(cite));
    return `<div class="buzz">${list.map((b) => {
      const m = b.m;
      const st = m.status === 'live' ? `<span class="live">CANLI ${esc(m.statusText || '')}</span>` : m.status === 'post' ? `Bitti · ${esc(when(m.start))}` : esc(when(m.start));
      const sc = m.status !== 'pre' && m.home.score != null ? `<span class="s">${esc(m.home.score)} – ${esc(m.away.score)}</span>` : '';
      return `<article class="bz" data-id="${esc(m.id)}">
        <div class="bz-top"><span>${comp(m)}</span><span>${st}</span></div>
        <div class="bz-teams"><span>${esc(m.home.name)} – ${esc(m.away.name)}</span>${sc}</div>
        <div class="meter" aria-hidden="true"><i data-w="${Math.round((b.score / max) * 100)}"></i></div>
        <div class="bz-cnt">${b.mentions} haberde geçiyor${b.both ? ` · ${b.both} haber doğrudan bu maçla ilgili` : ''}</div>
        ${m.note ? `<div class="bz-note"><b>Maç notu</b>${m.note.filter((x) => !/haberde anıldı/.test(x)).map((x) => `<p>${esc(x)}</p>`).join('')}</div>` : ''}
      </article>`;
    }).join('')}</div>`;
  }
  const sub = (t) => `<p class="muted sub">${t}</p>`;

  // ================= Günün Yorumu (08:00) =================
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
      ${it.text.map((x) => `<p>${esc(x)}</p>`).join('')}
    </article>`;
  }
  function dailyBlock(d) {
    const y = d.daily; const now = Date.now(); const p = trParts(now);
    const head = (extra) => `<div class="daily"><h2>Günün Yorumu <span class="badge">08:00</span></h2>${extra}`;
    if (!y || y.date !== trYmd(now)) {
      if (Number(p.hour) < 8) {
        const left = Math.max(0, (8 - Number(p.hour)) * 60 - Number(p.minute));
        return head(`<p class="hint">Günün yorumu her sabah 08:00'de (TSİ) hazırlanır. Bugünkü yoruma <b>${Math.floor(left / 60) ? `${Math.floor(left / 60)} sa ` : ''}${left % 60} dk</b> kaldı.</p></div>`);
      }
      return head('<p class="hint">Bugünün yorumu hazırlanıyor; birkaç dakika içinde burada olacak.</p></div>');
    }
    if (!y.items.length) return head('<p class="hint">Bugün yorumlanacak futbol maçı yok.</p></div>');
    const favs = y.items.filter((it) => isFav(it) || isFollowed(it)).sort((a, b) => ts(a) - ts(b)).slice(0, 8);
    const rest = y.items.filter((it) => !favs.includes(it)).slice(0, favs.length ? Math.max(2, 6 - favs.length) : 6);
    const madeAt = hm.format(new Date(y.generatedAt));
    return head(`${sub(`Bugün ${madeAt} (TSİ) itibarıyla hazırlandı; gün boyu sabit kalır, skorlar canlı güncellenir.`)}
      ${favs.length ? `<h3>★ Favorilerin</h3><div class="ylist">${favs.map(dailyCard).join('')}</div>` : '<p class="hint">Favori takım seçersen ya da maçları ☆ ile takip edersen yorum önce senin maçlarınla başlar. <a href="#tercihler">Takım seç</a></p>'}
      ${rest.length ? `<h3>Türkiye'de günün en çok ilgi gören maçları</h3><div class="ylist">${rest.map(dailyCard).join('')}</div>` : ''}
    </div>`);
  }

  const PAGE = {
    ana(d) {
      const all = allMatches();
      const live = d.matches.live.filter(isFoot).sort((a, b) => rank(b) - rank(a));
      const mine = all.filter((m) => sportOn(m.sport) && (isFav(m) || isFollowed(m))).sort((a, b) => (a.status === 'post') - (b.status === 'post') || ts(a) - ts(b));
      const next = d.matches.upcoming.filter((m) => isFoot(m) && m.status === 'pre' && ts(m) > Date.now()).sort((a, b) => ts(a) - ts(b)).slice(0, 6);
      const top = allNews(d).filter(isFoot).slice(0, 3);
      const others = [...d.matches.live, ...d.matches.upcoming].filter((m) => !isFoot(m) && sportOn(m.sport));
      const otherLive = others.filter((m) => m.status === 'live').length;

      const todayCount = [...d.matches.live, ...d.matches.upcoming].filter(isFoot).length;
      const stat = (n, l, c = '') => `<div class="stat${c}"><b data-n="${n}">${n}</b><span>${l}</span></div>`;
      let h = `<section class="hero"><div class="pitch" aria-hidden="true"></div>
        <div class="clock" id="clock" role="timer" aria-label="Türkiye saati"><i class="hh"></i><i class="mh"></i><i class="sh"></i><b class="dig" id="clock-d">--:--</b><small>TSİ</small></div>
        <p class="kicker">${esc(longDate.format(new Date(d.generatedAt)))}</p>
        <h1>Bugün futbolda neler var?</h1><p class="lead">${summary(d)}</p>
        <div class="stats">${live.length ? stat(live.length, 'Canlı', ' live') : ''}${stat(todayCount, 'Bugünkü maç')}${stat(d.matches.results.filter(isFoot).length, 'Sonuç')}${stat(allNews(d).filter(isFoot).length, 'Haber')}</div>
      </section>`;
      h += dailyBlock(d);
      if (live.length) h += `<div><h2>Şu an canlı</h2>${live.slice(0, 8).map((m) => row(m)).join('')}</div>`;
      h += `<div><h2>Takip ettiklerin <a href="#tercihler">Düzenle</a></h2>${mine.length ? mine.slice(0, 8).map((m) => row(m, { detail: true, countdownOn: true })).join('')
        : '<p class="hint">Henüz favori takım veya takip ettiğin maç yok. <a href="#tercihler">Tercihlerim</a> sayfasından takımlarını seç ya da maç listesinde ☆ işaretine dokun.</p>'}</div>`;
      const bz = buzzCards(d, isFoot, 5);
      if (bz) h += `<div><h2>Gündemdeki Maçlar</h2>${sub('Son 24 saatte haberlerde en çok anılan futbol maçları; her biri için verilere dayalı Türkçe maç notu.')}${bz}</div>`;
      if (next.length) h += `<div><h2>Sıradaki maçlar <a href="#maclar">Tümü</a></h2>${next.map((m) => row(m, { countdownOn: true })).join('')}</div>`;
      if (top.length) h += `<div><h2>Öne çıkanlar <a href="#haberler">Tümü</a></h2>${newsList(top)}</div>`;
      if (others.length) h += `<a class="teaser" href="#diger"><span><b>Diğer Sporlar</b>Basketbol, tenis ve diğer branşlarda bugün ${others.length} karşılaşma${otherLive ? `, ${otherLive} canlı` : ''}</span><i aria-hidden="true">→</i></a>`;
      return h;
    },
    maclar(d) {
      const list = [...d.matches.live, ...d.matches.upcoming].filter(isFoot);
      const t = tabs('maclar', leagueKeys(list));
      const items = list.filter(byTab(state.tab.maclar));
      return `<div><h1>Bugünün Maçları</h1><p class="muted intro">Canlı ve yaklaşan futbol maçları. Maça dokun, Türkçe maç notu açılsın; ☆ ile takip et.</p>${t}</div>
        <div>${items.length ? grouped(items, 'today', {}) : '<p class="hint">Bu seçimde canlı veya yaklaşan maç yok.</p>'}</div>`;
    },
    sonuclar(d) {
      const list = d.matches.results.filter(isFoot);
      const t = tabs('sonuclar', leagueKeys(list));
      const items = list.filter(byTab(state.tab.sonuclar));
      return `<div><h1>Sonuçlar</h1><p class="muted intro">Dün öğleden bu yana tamamlanan futbol maçları ve golcüler. Maça dokun, maç notu açılsın.</p>${t}</div>
        <div>${items.length ? grouped(items, 'res', { detail: true }) : '<p class="hint">Bu seçimde tamamlanan maç yok.</p>'}</div>`;
    },
    haberler(d) {
      const t = tabs('haberler', [['all', 'Tümü'], ['tr', 'Türkiye'], ['en', 'Dünya']]);
      const tb = state.tab.haberler;
      const items = allNews(d).filter(isFoot).filter((n) => tb === 'all' || (tb === 'tr' ? isTrNews(n) : !isTrNews(n)));
      const top = items.slice(0, 8); const more = items.slice(8);
      return `<div><h1>Futbol Haberleri</h1><p class="muted intro">Son 24 saatin doğrulanmış gelişmeleri; dedikodu ve söylenti içerikleri alınmaz.</p>${t}</div>
        <div><h2>Öne çıkanlar</h2>${top.length ? newsList(top) : '<p class="hint">Bu seçimde haber yok.</p>'}</div>
        ${more.length ? `<div><h2>Diğer başlıklar</h2><ul class="heads">${more.map((n) => { cite(n); return `<li>${esc(n.title)}<span>${esc(n.source)} · ${ago(n.published)}</span></li>`; }).join('')}</ul></div>` : ''}`;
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
      return `<div><h1>Diğer Sporlar</h1><p class="muted intro">Basketbol, tenis, motor sporları ve diğer branşlar. Göstermek istediklerini <a class="lnk" href="#tercihler">Tercihlerim</a>'den seç.</p>${t}</div>
        <div><h2>Canlı ve yaklaşan</h2>${up.length ? grouped(up, 'o-today', {}) : '<p class="hint">Bu seçimde canlı veya yaklaşan karşılaşma yok.</p>'}</div>
        <div><h2>Sonuçlar</h2>${rs.length ? grouped(rs, 'o-res', { detail: true }) : '<p class="hint">Bu seçimde tamamlanan karşılaşma yok.</p>'}</div>
        ${bz ? `<div><h2>Gündemde</h2>${sub('Son 24 saatte haberlerde en çok anılanlar.')}${bz}</div>` : ''}
        ${news.length ? `<div><h2>Haberler</h2>${newsList(news)}</div>` : ''}`;
    },
    tercihler() {
      const sw = (id, label, on, desc = '') => `<label class="sw"><span>${label}${desc ? `<br><small class="muted">${desc}</small>` : ''}</span><input type="checkbox" data-pref="${id}" ${on ? 'checked' : ''}></label>`;
      return `<div><h1>Tercihlerim</h1><p class="muted intro">Seçimlerin yalnızca bu tarayıcıda saklanır.</p></div>
        <div class="pref"><h2>Favori takımlar</h2><p>Seçtiğin takımların maçları ★ ile işaretlenir, listelerde öne çıkar ve ana sayfada gösterilir.</p>
          <input class="search" id="team-q" type="search" placeholder="Takım ara…" value="${esc(state.teamQuery)}" autocomplete="off">
          <div class="chips" id="team-chips">${teamChips()}</div></div>
        <div class="pref"><h2>Diğer Sporlar sayfası</h2><p>Futbol her zaman gösterilir. Diğer Sporlar sayfasında görmek istediğin branşları seç.</p>
          ${Object.entries(OTHER).map(([k, l]) => sw(`sport:${k}`, l, sportOn(k))).join('')}</div>
        <div class="pref"><h2>Sıralama</h2>
          ${sw('turkeyFirst', 'Türkiye maçlarını öne çıkar', prefs.turkeyFirst, 'Süper Lig ve Türk takımlarının maçları listelerin başında yer alır.')}</div>
        <div class="pref"><h2>Sıfırla</h2><p>${prefs.follow.length} takip edilen maç, ${prefs.teams.length} favori takım.</p>
          <button class="btn" type="button" data-reset="follow">Takip edilen maçları temizle</button>
          <button class="btn" type="button" data-reset="all">Tüm tercihleri sıfırla</button></div>
        <div class="pref"><h2>Tema</h2><p>Sitenin renklerini seç. Seçimin bu tarayıcıda saklanır.</p>
          <div class="themes" role="radiogroup" aria-label="Tema">${THEMES.map(([id, name, desc]) => `<button class="th" type="button" role="radio" data-theme-set="${id}" aria-checked="${(THEMES.find((x) => x[0] === prefs.themeSel) || THEMES[0])[0] === id}">
            <span class="pv pv-${id}" aria-hidden="true"><i></i><i></i><i></i></span><b>${name}</b><small>${desc}</small></button>`).join('')}</div></div>`;
    },
  };

  function teamChips() {
    const q = state.teamQuery.trim().toLocaleLowerCase('tr');
    const byComp = new Map();
    for (const m of allMatches()) {
      if (m.kind !== 'versus' || m.sport === 'tennis' || (m.sport === 'other')) continue;
      for (const s of [m.home, m.away]) {
        if (q && !s.fullName.toLocaleLowerCase('tr').includes(q) && !s.name.toLocaleLowerCase('tr').includes(q)) continue;
        if (!byComp.has(m.competition)) byComp.set(m.competition, new Map());
        byComp.get(m.competition).set(s.fullName, s.name);
      }
    }
    const favs = prefs.teams.length ? `<h3>Seçili</h3>${prefs.teams.map((t) => `<button class="chip" type="button" data-team="${esc(t)}" aria-pressed="true">★ ${esc(t)}</button>`).join('')}` : '';
    const rest = [...byComp.entries()].map(([c, teams]) => {
      const chips = [...teams.entries()].filter(([full]) => !prefs.teams.includes(full)).sort((a, b) => a[1].localeCompare(b[1], 'tr'))
        .map(([full, name]) => `<button class="chip" type="button" data-team="${esc(full)}" aria-pressed="false">${esc(name)}</button>`).join('');
      return chips ? `<h3>${esc(c)}</h3>${chips}` : '';
    }).join('');
    return favs + (rest || (q ? '<p class="muted">Bugünün listesinde bu adla takım yok.</p>' : ''));
  }

  // ================= Çizim ve yönlendirme =================
  function render(focus) {
    const nav = document.querySelectorAll('#nav a');
    nav.forEach((a) => { if (a.dataset.page === state.page) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    moveInd();
    setTimeout(tick, 0);
    const view = $('view');
    if (!state.data && state.page !== 'tercihler') { view.innerHTML = '<p class="muted">Yükleniyor…</p>'; return; }
    state.cites = [];
    view.innerHTML = PAGE[state.page](state.data) + (state.data ? kaynakca(state.data) : '');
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
      $('source-status').textContent = bad.length ? `Ulaşılamayan kaynaklar: ${bad.map((s) => s.name).join(', ')}.` : `${state.data.sources.length} veri kaynağının tamamından veri alındı.`;
    }
  }
  // Sayfanın en altındaki kaynakça: veri sağlayıcılar ve bu sayfada dayanılan haber başlıkları (bağlantısız)
  // Yalnızca Kaynakça'daki kaynak adları, kaynağın kendi spor sayfasına yeni sekmede bağlanır (sabit adresler).
  const src = (name, href) => `<a class="src-l" href="${href}" target="_blank" rel="noopener noreferrer">${name}<span class="sr"> (yeni sekmede açılır)</span></a>`;
  function kaynakca(d) {
    const okN = d.sources.filter((x) => x.ok).length;
    const list = (state.cites || []).slice(0, 30);
    return `<section class="kaynakca" aria-labelledby="kk-h"><h2 id="kk-h">Kaynakça</h2>
      <p>Skor, fikstür, gol, puan durumu ve form: ${src('ESPN', 'https://www.espn.com/soccer/')}. EuroLeague ve EuroCup: ${src('EuroLeague resmî sitesi', 'https://www.euroleaguebasketball.net/')}. Haberler: ${src('Anadolu Ajansı', 'https://www.aa.com.tr/tr/spor')}, ${src('TRT Haber', 'https://www.trthaber.com/spor/')}; dünya gündemi sayımı: ${src('BBC Sport', 'https://www.bbc.com/sport')} (İngilizce).
      ${okN}/${d.sources.length} veri kaynağından veri alındı · ${esc(hm.format(new Date(d.generatedAt)))} (TSİ).</p>
      <p>Maç notları bu verilerden otomatik derlenir. "Veriye göre" cümleleri yalnızca puan ortalaması ve son 5 maç sonuçlarının karşılaştırmasıdır; kesin sonuç ya da tavsiye değildir.
      "Türkiye'de günün en çok ilgi gören maçları" sıralaması; Türk takımı ve Süper Lig önceliği, ligin önemi ve son 24 saatte Türkçe haberlerde anılma sayısıyla yapılır, bahis oynanma verisi değildir.</p>
      ${list.length ? `<h3>Bu sayfada dayanılan haberler</h3><ol class="cites">${list.map((n) => `<li>${esc(n.source)}${(n.lang ? n.lang !== 'tr' : /BBC/i.test(n.source)) ? ' (İngilizce)' : ''}, “${esc(n.title)}”, ${ago(n.published)}.</li>`).join('')}</ol>` : ''}
    </section>`;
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
    state.page = PAGES.includes(p) ? p : 'ana';
    render(true);
  }

  function alerts(d, err) {
    const out = [];
    if (err) out.push(`Veri alınamadı: ${esc(err)}${state.data ? ' Ekrandaki bilgiler güncel olmayabilir.' : ''}`);
    if (d) {
      const sc = d.sources.filter((s) => s.kind === 'scores');
      if (sc.length && sc.every((s) => !s.ok && !s.stale)) out.push('Skor kaynaklarına ulaşılamadı; maç listeleri eksik olabilir.');
      const stale = d.sources.filter((s) => s.stale);
      if (stale.length) out.push(`Bazı kaynaklar için son başarılı veri gösteriliyor: ${stale.map((s) => esc(s.name)).join(', ')}.`);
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
      const all = [...d.matches.live, ...d.matches.upcoming, ...d.matches.results];
      state.changed = new Set(state.data ? all.filter((m) => state.prevScores.has(m.id) && state.prevScores.get(m.id) !== scoreKey(m)).map((m) => m.id) : []);
      state.prevScores = new Map(all.map((m) => [m.id, scoreKey(m)]));
      const first = !state.data;
      state.data = d; wait = d.refreshInSec || 300;
      $('updated').textContent = `Güncellendi ${hm.format(new Date(d.generatedAt))}`;
      $('today').textContent = longDate.format(new Date(d.generatedAt));
      render(first); alerts(d, null); ticker(d);
    } catch (e) {
      alerts(state.data, e.message);
      if (!state.data) { $('view').innerHTML = '<p class="hint">Veri alınamadı. Yenile düğmesiyle tekrar dene.</p>'; $('updated').textContent = 'Veri alınamadı'; }
    } finally {
      state.busy = false; btn.classList.remove('spin'); btn.disabled = false;
      state.timer = setTimeout(() => { if (!document.hidden) load(); }, wait * 1000);
    }
  }

  // ================= Olaylar =================
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { const [p, k] = t.dataset.tab.split(':'); state.tab[p] = k; render(false); return; }
    const nt = e.target.closest('[data-note]');
    if (nt) { const id = nt.dataset.note; if (state.notes.has(id)) state.notes.delete(id); else state.notes.add(id); render(false); return; }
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
    const p = e.target.dataset && e.target.dataset.pref; if (!p) return;
    if (p.startsWith('sport:')) prefs.sports[p.slice(6)] = e.target.checked; else prefs[p] = e.target.checked;
    savePrefs();
  });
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

  // Saat: akrep, yelkovan, saniye (Türkiye saati)
  let secTotal = null;
  function tick() {
    const c = $('clock'); if (!c) return;
    const p = trParts(Date.now()); const H = Number(p.hour), M = Number(p.minute), S = Number(p.second);
    const tot = H * 3600 + M * 60 + S;
    if (secTotal === null || tot < secTotal) c.classList.add('jump'); else c.classList.remove('jump');
    secTotal = tot;
    c.style.setProperty('--h', `${(tot / 120) % 360}deg`);
    c.style.setProperty('--m', `${tot / 10}deg`);
    c.style.setProperty('--s', `${tot * 6}deg`);
    $('clock-d').textContent = `${p.hour}:${p.minute}`;
  }
  setInterval(tick, 1000);

  $('today').textContent = longDate.format(new Date());
  route();
  load();
})();
