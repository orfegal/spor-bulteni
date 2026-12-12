'use strict';
(() => {
  // ================= Ayarlar ve yardımcılar =================
  const TZ = 'Europe/Istanbul';
  const SPORTS = { football: 'Futbol', basketball: 'Basketbol', tennis: 'Tenis', motorsport: 'Motor Sporları', other: 'Diğer' };
  const PAGES = ['ana', 'maclar', 'sonuclar', 'haberler', 'tercihler'];
  const PER_LEAGUE = 5;
  const DATA_URL = document.documentElement.dataset.src || '/api/bulletin';
  const KEY = 'spor-bulteni-tercihler-v1';
  const $ = (id) => document.getElementById(id);

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const url = (u) => (/^https?:\/\//i.test(u || '') ? u : null);
  const ext = (href, text) => (url(href) ? `<a href="${esc(href)}" target="_blank" rel="noopener">${text}</a>` : text);
  const f = (o) => new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, ...o });
  const hm = f({ hour: '2-digit', minute: '2-digit' });
  const dayF = f({ year: 'numeric', month: '2-digit', day: '2-digit' });
  const longDate = f({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const ts = (m) => Date.parse(m.start);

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
  const DEFAULTS = { sports: { football: true, basketball: true, tennis: true, motorsport: true, other: true }, teams: [], follow: [], turkeyFirst: true, anim: true };
  function loadPrefs() {
    try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); if (p) return { ...DEFAULTS, ...p, sports: { ...DEFAULTS.sports, ...p.sports } }; } catch { /* depolama kapalı olabilir */ }
    return JSON.parse(JSON.stringify(DEFAULTS));
  }
  let prefs = loadPrefs();
  function savePrefs() { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* yoksay */ } applyAnim(); }
  const applyAnim = () => document.body.classList.toggle('anim', !!prefs.anim);

  const state = { data: null, page: 'ana', tab: {}, open: new Set(), timer: null, busy: false, prevScores: new Map(), changed: new Set(), teamQuery: '' };

  // ================= Veri yardımcıları =================
  const allMatches = () => (state.data ? [...state.data.matches.live, ...state.data.matches.upcoming, ...state.data.matches.results] : []);
  const sportOn = (s) => prefs.sports[s] !== false;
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
    return `<div class="row${isFav(m) ? ' fav' : ''}" data-id="${esc(m.id)}">
      <span class="${cls}">${t}</span>
      <span class="m">${ext(m.link, teams)}${cd}</span>
      <span class="s">${score}</span>
      <button class="follow" type="button" data-follow="${esc(m.id)}" aria-pressed="${fl}" aria-label="${fl ? 'Takibi bırak' : 'Maçı takip et'}" title="${fl ? 'Takibi bırak' : 'Takip et'}">${fl ? '★' : '☆'}</button>
      ${d ? `<span class="d">${esc(d)}</span>` : ''}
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
      return `<section><h3>${esc(g.name)}</h3>${shown.map((m) => row(m, opts)).join('')}${rest > 0 ? `<button class="more" type="button" data-open="${esc(k)}">+ ${rest} maç daha</button>` : ''}</section>`;
    }).join('');
  }

  function tabs(page, keys) {
    const cur = state.tab[page] && keys.some(([k]) => k === state.tab[page]) ? state.tab[page] : 'all';
    state.tab[page] = cur;
    return `<div class="tabs" role="group" aria-label="Filtre">${keys.map(([k, l]) => `<button type="button" data-tab="${page}:${k}" aria-pressed="${cur === k}">${l}</button>`).join('')}</div>`;
  }
  function sportKeys(list, extra = true) {
    const keys = [['all', 'Tümü']];
    if (extra && list.some((m) => isFav(m) || isFollowed(m))) keys.push(['fav', '★ Takımlarım']);
    if (extra && list.some((m) => m.turkish)) keys.push(['turkey', 'Türkiye']);
    for (const [s, l] of Object.entries(SPORTS)) if (sportOn(s) && list.some((m) => m.sport === s)) keys.push([s, l]);
    return keys;
  }
  const byTab = (t) => (m) => t === 'all' || (t === 'fav' ? isFav(m) || isFollowed(m) : t === 'turkey' ? m.turkish : m.sport === t);

  function newsList(items) {
    return `<ol class="news">${items.map((n) => `<li>
      <h4>${ext(n.link, esc(n.title))}</h4>
      ${n.summary ? `<p>${esc(n.summary)}</p>` : ''}
      <div class="src">${ext(n.link, esc(n.source))} · ${ago(n.published)}${n.lang !== 'tr' ? ' · İngilizce' : ''}</div>
    </li>`).join('')}</ol>`;
  }

  // Bugünün özeti: tamamen veriden üretilen birkaç cümle (yorum veya tahmin içermez).
  function summary(d) {
    const vis = (m) => sportOn(m.sport);
    const today = [...d.matches.live, ...d.matches.upcoming].filter(vis).filter((m) => m.status !== 'postponed' && m.status !== 'canceled');
    const todayOnly = today.filter((m) => dayF.format(new Date(m.start)) === dayF.format(Date.now()));
    const parts = [];
    const leagues = new Set(todayOnly.map((m) => m.competition));
    if (todayOnly.length) parts.push(`Bugün <b>${leagues.size}</b> lig ve turnuvada <b>${todayOnly.length}</b> karşılaşma var${d.matches.live.length ? `, şu an <b>${d.matches.live.filter(vis).length}</b> maç canlı` : ''}.`);
    else parts.push('Bugün için listelenen karşılaşma bulunmuyor.');
    const fav = today.filter(isFav).sort((a, b) => ts(a) - ts(b))[0];
    if (fav) parts.push(`Takımın: <b>${esc(fav.home.name)} – ${esc(fav.away.name)}</b>, ${esc(when(fav.start))} (${esc(fav.competition)}).`);
    const big = today.filter((m) => m.kind === 'versus' && m.turkish && !isFav(m)).sort((a, b) => b.priority - a.priority || ts(a) - ts(b))[0];
    if (big) parts.push(`Türkiye'de öne çıkan: <b>${esc(big.home.name)} – ${esc(big.away.name)}</b>, ${esc(when(big.start))}.`);
    const res = d.matches.results.filter(vis).filter((m) => m.kind === 'versus' && m.turkish).sort((a, b) => b.priority - a.priority)[0];
    if (res) parts.push(`Son sonuç: ${esc(res.competition)}'de <b>${esc(res.home.name)} ${esc(res.home.score)}–${esc(res.away.score)} ${esc(res.away.name)}</b>.`);
    return parts.join(' ');
  }

  // ================= Sayfalar =================
  const PAGE = {
    ana(d) {
      const vis = (m) => sportOn(m.sport);
      const all = allMatches();
      const live = d.matches.live.filter(vis).sort((a, b) => rank(b) - rank(a));
      const mine = all.filter((m) => vis(m) && (isFav(m) || isFollowed(m))).sort((a, b) => (a.status === 'post') - (b.status === 'post') || ts(a) - ts(b));
      const byId = new Map(all.map((m) => [m.id, m]));
      const buzz = (d.buzz || []).map((b) => ({ ...b, m: byId.get(b.id) })).filter((b) => b.m && vis(b.m)).slice(0, 5);
      const max = Math.max(1, ...buzz.map((b) => b.score));
      const next = d.matches.upcoming.filter((m) => vis(m) && m.status === 'pre' && ts(m) > Date.now()).sort((a, b) => ts(a) - ts(b)).slice(0, 5);
      const top = d.highlights.filter((n) => n.category === 'other' || sportOn(n.category)).slice(0, 3);

      let h = `<div><h1>Bugün sporda neler var?</h1><p class="lead">${summary(d)}</p></div>`;
      if (live.length) h += `<div><h2>Şu an canlı</h2>${live.slice(0, 8).map((m) => row(m)).join('')}</div>`;
      h += `<div><h2>Takip ettiklerin <a href="#tercihler">Düzenle</a></h2>${mine.length ? mine.slice(0, 8).map((m) => row(m, { detail: true, countdownOn: true })).join('')
        : '<p class="hint">Henüz favori takım veya takip ettiğin maç yok. <a href="#tercihler">Tercihlerim</a> sayfasından takımlarını seç ya da maç listesinde ☆ işaretine dokun.</p>'}</div>`;
      if (buzz.length) {
        h += `<div><h2>Gündemdeki Maçlar</h2><p class="muted" style="margin:-4px 0 10px;font-size:14px">Son 24 saatte haberlerde en çok anılan karşılaşmalar.</p><div class="buzz">${buzz.map((b) => {
          const m = b.m;
          const st = m.status === 'live' ? `<span class="live">CANLI ${esc(m.statusText || '')}</span>` : m.status === 'post' ? `Bitti · ${esc(when(m.start))}` : esc(when(m.start));
          const sc = m.status !== 'pre' && m.home.score != null ? `<span class="s">${esc(m.home.score)} – ${esc(m.away.score)}</span>` : '';
          return `<article class="bz">
            <div class="bz-top"><span>${esc(m.competition)}</span><span>${st}</span></div>
            <div class="bz-teams"><span>${esc(m.home.name)} – ${esc(m.away.name)}</span>${sc}</div>
            <div class="meter" aria-hidden="true"><i style="--w:${Math.round((b.score / max) * 100)}%"></i></div>
            <div class="bz-cnt">${b.mentions} haberde geçiyor${b.both ? ` · ${b.both} haber doğrudan bu maçla ilgili` : ''}</div>
            <ul class="bz-refs">${b.refs.map((r) => `<li>${ext(r.link, esc(r.title))} <span>${esc(r.source)} · ${ago(r.published)}</span></li>`).join('')}</ul>
          </article>`;
        }).join('')}</div></div>`;
      }
      if (next.length) h += `<div><h2>Sıradaki maçlar <a href="#maclar">Tümü</a></h2>${next.map((m) => row(m, { countdownOn: true })).join('')}</div>`;
      if (top.length) h += `<div><h2>Öne çıkanlar <a href="#haberler">Tümü</a></h2>${newsList(top)}</div>`;
      return h;
    },
    maclar(d) {
      const list = [...d.matches.live, ...d.matches.upcoming].filter((m) => sportOn(m.sport));
      const t = tabs('maclar', sportKeys(list));
      const items = list.filter(byTab(state.tab.maclar));
      return `<div><h1>Bugünün Maçları</h1><p class="muted" style="margin:0">Canlı ve yaklaşan karşılaşmalar. ☆ ile maçı takip et.</p>${t}</div>
        <div>${items.length ? grouped(items, 'today', { countdownOn: false }) : '<p class="hint">Bu seçimde canlı veya yaklaşan maç yok.</p>'}</div>`;
    },
    sonuclar(d) {
      const list = d.matches.results.filter((m) => sportOn(m.sport));
      const t = tabs('sonuclar', sportKeys(list));
      const items = list.filter(byTab(state.tab.sonuclar));
      return `<div><h1>Sonuçlar</h1><p class="muted" style="margin:0">Dün öğleden bu yana tamamlanan karşılaşmalar.</p>${t}</div>
        <div>${items.length ? grouped(items, 'res', { detail: true }) : '<p class="hint">Bu seçimde tamamlanan maç yok.</p>'}</div>`;
    },
    haberler(d) {
      const cats = [['all', 'Tümü'], ['turkey', 'Türkiye'], ...Object.entries(SPORTS).filter(([s]) => sportOn(s) && [...d.highlights, ...d.moreNews].some((n) => n.category === s))];
      const t = tabs('haberler', cats);
      const ok = (n) => (n.category === 'other' || sportOn(n.category)) && (state.tab.haberler === 'all' || (state.tab.haberler === 'turkey' ? n.lang === 'tr' : n.category === state.tab.haberler));
      const top = d.highlights.filter(ok); const more = d.moreNews.filter(ok);
      return `<div><h1>Haberler</h1><p class="muted" style="margin:0">Son 24 saatin en önemli gelişmeleri, kaynak bağlantılarıyla.</p>${t}</div>
        <div><h2>Günün öne çıkanları</h2>${top.length ? newsList(top) : '<p class="hint">Bu kategoride öne çıkan haber yok.</p>'}</div>
        ${more.length ? `<div><h2>Diğer başlıklar</h2><ul class="heads">${more.map((n) => `<li>${ext(n.link, esc(n.title))}<span>${esc(n.source)} · ${ago(n.published)}</span></li>`).join('')}</ul></div>` : ''}`;
    },
    tercihler() {
      const sw = (id, label, on, desc = '') => `<label class="sw"><span>${label}${desc ? `<br><small class="muted">${desc}</small>` : ''}</span><input type="checkbox" data-pref="${id}" ${on ? 'checked' : ''}></label>`;
      return `<div><h1>Tercihlerim</h1><p class="muted" style="margin:0">Seçimlerin yalnızca bu tarayıcıda saklanır.</p></div>
        <div class="pref"><h2>Branşlar</h2><p>Görmek istediğin sporları seç.</p>
          ${Object.entries(SPORTS).map(([s, l]) => sw(`sport:${s}`, l, sportOn(s))).join('')}</div>
        <div class="pref"><h2>Favori takımlar</h2><p>Seçtiğin takımların maçları ★ ile işaretlenir, listelerde öne çıkar ve ana sayfada gösterilir.</p>
          <input class="search" id="team-q" type="search" placeholder="Takım ara…" value="${esc(state.teamQuery)}" autocomplete="off">
          <div class="chips" id="team-chips">${teamChips()}</div></div>
        <div class="pref"><h2>Görünüm</h2>
          ${sw('turkeyFirst', 'Türkiye maçlarını öne çıkar', prefs.turkeyFirst, 'Süper Lig ve Türk takımlarının maçları listelerin başında yer alır.')}
          ${sw('anim', 'Animasyonlar', prefs.anim, 'Geçiş, canlı nabız ve skor değişimi efektleri.')}</div>
        <div class="pref"><h2>Sıfırla</h2><p>${prefs.follow.length} takip edilen maç, ${prefs.teams.length} favori takım.</p>
          <button class="btn" type="button" data-reset="follow">Takip edilen maçları temizle</button>
          <button class="btn" type="button" data-reset="all">Tüm tercihleri sıfırla</button></div>`;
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
    const view = $('view');
    if (!state.data && state.page !== 'tercihler') { view.innerHTML = '<p class="muted">Yükleniyor…</p>'; return; }
    view.innerHTML = PAGE[state.page](state.data);
    // Skoru değişen maçları kısa süre vurgula
    for (const id of state.changed) view.querySelectorAll(`[data-id="${CSS.escape(id)}"] .s`).forEach((el) => el.classList.add('flash'));
    if (focus) { view.focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: prefs.anim ? 'smooth' : 'auto' }); }
    if (state.data) {
      const bad = state.data.sources.filter((s) => !s.ok);
      $('source-status').textContent = bad.length ? `Ulaşılamayan kaynaklar: ${bad.map((s) => s.name).join(', ')}.` : `${state.data.sources.length} veri kaynağının tamamından veri alındı.`;
    }
  }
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
      state.data = d; wait = d.refreshInSec || 300;
      $('updated').textContent = `Güncellendi ${hm.format(new Date(d.generatedAt))}`;
      $('today').textContent = longDate.format(new Date(d.generatedAt));
      render(false); alerts(d, null);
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
    const rs = e.target.closest('[data-reset]');
    if (rs) {
      if (rs.dataset.reset === 'follow') prefs.follow = [];
      else prefs = JSON.parse(JSON.stringify(DEFAULTS));
      savePrefs(); render(false);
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

  applyAnim();
  $('today').textContent = longDate.format(new Date());
  route();
  load();
})();
