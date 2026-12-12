'use strict';
(() => {
  const TZ = 'Europe/Istanbul';
  const TABS = [
    ['all', 'Tümü'], ['turkey', 'Türkiye'], ['football', 'Futbol'], ['basketball', 'Basketbol'],
    ['tennis', 'Tenis'], ['motorsport', 'Motor Sporları'], ['other', 'Diğer'],
  ];
  const PER_LEAGUE = 5;
  const $ = (id) => document.getElementById(id);
  const state = { data: null, tab: 'all', open: new Set(), timer: null, busy: false };
  // Statik yayında veri yanındaki data.json dosyasından, sunucuda /api/bulletin ucundan okunur.
  const DATA_URL = document.documentElement.dataset.src || '/api/bulletin';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const url = (u) => (/^https?:\/\//i.test(u || '') ? u : null);
  const f = (o) => new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, ...o });
  const hm = f({ hour: '2-digit', minute: '2-digit' });
  const day = f({ year: 'numeric', month: '2-digit', day: '2-digit' });

  function when(iso) {
    const d = new Date(iso); const now = Date.now();
    const k = day.format(d);
    if (k === day.format(now)) return hm.format(d);
    if (k === day.format(now - 864e5)) return `Dün ${hm.format(d)}`;
    if (k === day.format(now + 864e5)) return `Yarın ${hm.format(d)}`;
    return f({ day: 'numeric', month: 'short' }).format(d);
  }
  function ago(ms) {
    const m = Math.round((Date.now() - ms) / 6e4);
    return m < 60 ? `${Math.max(m, 1)} dk önce` : `${Math.floor(m / 60)} sa önce`;
  }

  const fits = (m) => state.tab === 'all' || (state.tab === 'turkey' ? m.turkish : m.sport === state.tab);
  const newsFits = (n) => state.tab === 'all' || (state.tab === 'turkey' ? n.lang === 'tr' : n.category === state.tab);

  function row(m, showDetail) {
    let t = esc(when(m.start)); let cls = 't';
    if (m.status === 'live') { t = `CANLI${m.statusText && m.statusText !== 'Canlı' ? ` ${esc(m.statusText)}` : ''}`; cls += ' live'; }
    else if (m.status === 'postponed') t = 'Ertelendi';
    else if (m.status === 'canceled') t = 'İptal';
    let teams, score = '';
    if (m.kind === 'event') {
      teams = esc(m.title);
      if (m.podium && m.podium.length) score = '';
    } else {
      const h = m.home, a = m.away;
      const nm = (s) => (m.status === 'post' && s.winner ? `<span class="w">${esc(s.name)}</span>` : esc(s.name));
      teams = `${nm(h)} – ${nm(a)}`;
      if (h.score != null && a.score != null && m.status !== 'pre') score = `${esc(h.score)} – ${esc(a.score)}`;
    }
    const href = url(m.link);
    const body = href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${teams}</a>` : teams;
    let detail = '';
    if (showDetail) {
      if (m.kind === 'event' && m.podium && m.podium.length) detail = m.podium.map((p) => `${p.pos}. ${p.name}`).join(' · ');
      else if (m.info && /^(⚽|En skorer|Kazanan|Setler)/.test(m.info)) detail = m.info;
    }
    return `<div class="row"><span class="${cls}">${t}</span><span class="m">${body}</span><span class="s">${score}</span>${detail ? `<span class="d">${esc(detail)}</span>` : ''}</div>`;
  }

  function matches(list, key, empty, showDetail) {
    const items = list.filter(fits);
    if (!items.length) return `<p class="muted">${empty}</p>`;
    const groups = new Map();
    for (const m of items) {
      if (!groups.has(m.competition)) groups.set(m.competition, { name: m.competition, items: [], p: -1 });
      const g = groups.get(m.competition); g.items.push(m); g.p = Math.max(g.p, m.priority);
    }
    return [...groups.values()].sort((a, b) => b.p - a.p).map((g) => {
      const k = `${key}|${g.name}`;
      // Lig içinde: canlı maçlar önce, sonra saate göre (sonuçlarda en yeni önce).
      g.items.sort((a, b) => (b.status === 'live') - (a.status === 'live') || (key === 'res' ? Date.parse(b.start) - Date.parse(a.start) : Date.parse(a.start) - Date.parse(b.start)));
      const shown = state.open.has(k) ? g.items : g.items.slice(0, PER_LEAGUE);
      const rest = g.items.length - shown.length;
      return `<h3>${esc(g.name)}</h3>${shown.map((m) => row(m, showDetail)).join('')}${rest > 0 ? `<button class="more" type="button" data-open="${esc(k)}">+ ${rest} maç daha</button>` : ''}`;
    }).join('');
  }

  function news(d) {
    const items = d.highlights.filter(newsFits);
    if (!items.length) return '<p class="muted">Son 24 saatte bu kategoride öne çıkan haber yok.</p>';
    return `<ol class="news">${items.map((n) => {
      const href = url(n.link);
      const title = href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(n.title)}</a>` : esc(n.title);
      return `<li><h4>${title}</h4>${n.summary ? `<p>${esc(n.summary)}</p>` : ''}<div class="src">${href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(n.source)}</a>` : esc(n.source)} · ${ago(n.published)}${n.lang !== 'tr' ? ' · İngilizce' : ''}</div></li>`;
    }).join('')}</ol>`;
  }

  function render() {
    const d = state.data; if (!d) return;
    const all = [...d.matches.live, ...d.matches.upcoming, ...d.matches.results];
    const has = (k) => k === 'all' || (k === 'turkey' ? all.some((m) => m.turkish) : all.some((m) => m.sport === k) || d.highlights.some((n) => n.category === k));
    const tabs = TABS.filter(([k]) => has(k)); // boş kategoriler gösterilmez
    if (!tabs.some(([k]) => k === state.tab)) state.tab = 'all';
    $('tabs').innerHTML = tabs.map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${state.tab === k}">${l}</button>`).join('');
    $('today-body').innerHTML = matches([...d.matches.live, ...d.matches.upcoming], 'today', 'Bugün bu kategoride canlı veya yaklaşan maç yok.', false);
    $('high-body').innerHTML = news(d);
    $('results-body').innerHTML = matches(d.matches.results, 'res', 'Dün öğleden bu yana bu kategoride biten maç yok.', true);
    const bad = d.sources.filter((s) => !s.ok);
    $('source-status').textContent = bad.length ? `Ulaşılamayan kaynaklar: ${bad.map((s) => s.name).join(', ')}.` : `${d.sources.length} veri kaynağının tamamından veri alındı.`;
  }

  function alerts(d, err) {
    const out = [];
    if (err) out.push(`Veri alınamadı: ${esc(err)}${state.data ? ' Ekrandaki bilgiler güncel olmayabilir.' : ''}`);
    if (d) {
      const scores = d.sources.filter((s) => s.kind === 'scores');
      if (scores.length && scores.every((s) => !s.ok && !s.stale)) out.push('Skor kaynaklarına ulaşılamadı; maç listeleri eksik olabilir.');
      const stale = d.sources.filter((s) => s.stale);
      if (stale.length) out.push(`Bazı kaynaklar için son başarılı veri gösteriliyor: ${stale.map((s) => esc(s.name)).join(', ')}.`);
    }
    $('alerts').innerHTML = out.map((t) => `<p class="alert">${t}</p>`).join('');
  }

  async function load() {
    if (state.busy) return;
    state.busy = true; clearTimeout(state.timer);
    const btn = $('refresh'); btn.disabled = true; btn.textContent = 'Yükleniyor…';
    let wait = 300;
    try {
      const res = await fetch(DATA_URL, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = await res.json();
      state.data = d; wait = d.refreshInSec || 300;
      $('updated').textContent = `Son güncelleme: ${hm.format(new Date(d.generatedAt))}`;
      $('today').textContent = f({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d.generatedAt));
      render(); alerts(d, null);
    } catch (e) {
      alerts(state.data, e.message);
      if (!state.data) { for (const id of ['today-body', 'high-body', 'results-body']) $(id).innerHTML = '<p class="muted">Veri alınamadı. “Yenile” ile tekrar deneyin.</p>'; $('updated').textContent = 'Veri alınamadı'; }
    } finally {
      state.busy = false; btn.disabled = false; btn.textContent = 'Yenile';
      state.timer = setTimeout(() => { if (!document.hidden) load(); }, wait * 1000);
    }
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]'); if (t) { state.tab = t.dataset.tab; render(); return; }
    const o = e.target.closest('[data-open]'); if (o) { state.open.add(o.dataset.open); render(); }
  });
  $('refresh').addEventListener('click', load);
  $('today').textContent = f({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  load();
})();
