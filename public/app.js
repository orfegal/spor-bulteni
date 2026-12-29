'use strict';
(() => {
  // ================= Ayarlar ve yardımcılar =================
  const TZ = 'Europe/Istanbul';
  // Uygulama futbol odaklıdır; diğer branşlar Maçlar menüsünün "Diğer Sporlar" alt sekmesinde yer alır.
  const OTHER = { basketball: 'Basketbol', volleyball: 'Voleybol', tennis: 'Tenis', motorsport: 'Motor Sporları', handball: 'Hentbol', baseball: 'Beyzbol', other: 'Diğer' };
  const PAGES = ['ana', 'canli', 'maclar', 'sonuclar', 'haberler', 'diger', 'casino', 'tercihler', ...(window.OzelArac ? ['ozel'] : [])]; // 'ozel' yalnızca claude.ai sayfasında
  const isFoot = (x) => (x.sport || x.category) === 'football';
  const PER_LEAGUE = 5;
  const DATA_URL = document.documentElement.dataset.src || '/api/bulletin';
  const KEY = 'spor-bulteni-tercihler-v1';
  const $ = (id) => document.getElementById(id);

  // Tek dosyalık anlık görüntüde (data-site) canlı skor, bildirim ve maç ayrıntısı kapalıdır
  const SITE = document.documentElement.dataset.site || '';
  // Tıklama tuzağına (clickjacking) karşı: ana site başka bir sayfanın içine gömülürse içerik gösterilmez.
  if (document.documentElement.dataset.src && window.top !== window.self) {
    document.body.textContent = 'Bu sayfa yalnızca kendi adresinde açılabilir.';
    return;
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Ziyaretçi başka siteye yönlendirilmez: sitede dış bağlantı yoktur.
  const ICON = { football: '⚽', basketball: '🏀', volleyball: '🏐', handball: '🤾', baseball: '⚾', tennis: '🎾', motorsport: '🏎️', other: '🥊' };
  const comp = (m) => `<span class="ico" aria-hidden="true">${ICON[m.sport] || '🏅'}</span>${esc(m.competition)}`;
  const f = (o) => new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, ...o });
  const hm = f({ hour: '2-digit', minute: '2-digit' });
  const dayF = f({ year: 'numeric', month: '2-digit', day: '2-digit' });
  const wdF = f({ weekday: 'short' });
  const dmF = f({ day: 'numeric', month: 'short' });
  const dmLong = f({ day: 'numeric', month: 'long' });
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
    // 7 günden ileri maçlarda saat de yazılır (ör. 19 Oca 20:45)
    return d.getTime() > now ? `${dmF.format(d)} ${hm.format(d)}` : dmF.format(d);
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
  const DEFAULTS = { sports: { basketball: true, volleyball: true, tennis: true, motorsport: true, handball: false, baseball: false, other: true }, teams: [], follow: [], games: [], providers: [], turkeyFirst: true, notify: false, notifyAll: false };
  function loadPrefs() {
    try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); if (p) return { ...DEFAULTS, ...p, sports: { ...DEFAULTS.sports, ...p.sports } }; } catch { /* depolama kapalı olabilir */ }
    return JSON.parse(JSON.stringify(DEFAULTS));
  }
  let prefs = loadPrefs();
  function saveLocal() { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* yoksay */ } }
  // Her kayıt: bu tarayıcıya yazılır; üye girişi varsa kısa bir beklemeden sonra hesaba da gönderilir
  function savePrefs() {
    saveLocal();
    if (sync.code && SYNC_URL) { sync.dirty = true; saveSync(); clearTimeout(pushT); pushT = setTimeout(syncPush, 1200); }
  }

  // ================= Üye senkronu (Cloudflare Worker + D1) =================
  // Sitede üye kodu girilmişse tercihler (favoriler, ☆ maçlar, sporlar, tema) cihazlar arasında eşitlenir.
  // Bildirim izni cihaza özgüdür, eşitlenmez. Çakışmada son yazan kazanır. Kod yalnızca bu tarayıcıda durur.
  const SYNC_URL = (() => { const m = document.querySelector('meta[name="sync-url"]'); const u = (m && m.content) || ''; return !SITE && /^https:\/\/[a-z0-9.-]+$/i.test(u) ? u : ''; })();
  const SYNC_KEY = `${KEY}-uye`;
  const sync = (() => { try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; } catch { return {}; } })();
  function saveSync() { try { localStorage.setItem(SYNC_KEY, JSON.stringify(sync)); } catch { /* yoksay */ } }
  const SYNCED = ['teams', 'follow', 'games', 'providers', 'sports', 'turkeyFirst', 'notifyAll', 'themeSel'];
  const pickSynced = (p) => Object.fromEntries(SYNCED.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));
  const fmtCode = (c) => String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/(.{5})(?=.)/g, '$1-');
  let pushT = null;
  async function syncApi(method, path, body) {
    const r = await fetch(`${SYNC_URL}${path}`, {
      method, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
      headers: { Authorization: `Bearer ${sync.code}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || `HTTP ${r.status}`); e.status = r.status; throw e; }
    return j;
  }
  if (window.OzelArac) window.OzelArac.uyeKodu = () => sync.code || '';
  function syncFail(e) {
    if (e.status === 401 && GATE) sync.err = 'Eşitleme sunucusu bu kodu tanımıyor; seçimlerin bu cihazda kalıyor.';
    else if (e.status === 401) { delete sync.code; delete sync.label; sync.err = 'Kod geçersiz. Yöneticiden kodunu kontrol et.'; }
    else sync.err = 'Sunucuya ulaşılamadı; değişikliklerin bu cihazda duruyor, sonra yeniden gönderilecek.';
    saveSync(); if (state.page === 'tercihler') render(false);
  }
  async function syncPush() {
    if (!SYNC_URL || !sync.code) return;
    try { const r = await syncApi('PUT', '/api/prefs', { prefs: pickSynced(prefs) }); sync.at = r.updatedAt; sync.dirty = false; sync.err = ''; sync.last = Date.now(); saveSync(); if (state.page === 'tercihler') render(false); } catch (e) { syncFail(e); }
  }
  // merge: ilk girişte bu cihazdaki favoriler hesaptakilerle birleştirilir
  async function syncPull(merge = false) {
    if (!SYNC_URL || !sync.code) return;
    try {
      const r = await syncApi('GET', '/api/me');
      sync.label = r.label; sync.err = '';
      if (!merge && sync.dirty) { saveSync(); await syncPush(); return; }
      if (!r.prefs) { saveSync(); await syncPush(); return; }
      if (merge || r.updatedAt > (sync.at || 0)) {
        const sp = r.prefs;
        const next = { ...prefs, ...sp, sports: { ...DEFAULTS.sports, ...(sp.sports || {}) } };
        if (merge) { next.teams = [...new Set([...(sp.teams || []), ...prefs.teams])]; next.follow = [...new Set([...(sp.follow || []), ...prefs.follow])]; next.games = [...new Set([...(sp.games || []), ...prefs.games])]; next.providers = [...new Set([...(sp.providers || []), ...prefs.providers])]; }
        prefs = next; saveLocal(); sync.at = r.updatedAt; applyTheme();
        if (merge) { saveSync(); await syncPush(); render(false); return; }
      }
      sync.last = Date.now(); saveSync(); render(false);
    } catch (e) { syncFail(e); }
  }
  async function syncLogin(code) {
    if (!SYNC_URL) { sync.err = 'Giriş yalnızca sitede çalışır: orfegal.github.io/spor-bulteni'; if (state.page === 'tercihler') render(false); return; }
    const c = fmtCode(code);
    if (c.replace(/-/g, '').length < 16) { sync.err = 'Kod eksik görünüyor.'; render(false); return; }
    Object.assign(sync, { code: c, at: 0, dirty: false, err: '', label: '' }); saveSync();
    await syncPull(true);
    if (sync.code) toast(`✓ ${sync.label || 'Üye'} olarak giriş yapıldı. Tercihlerin bütün cihazlarında aynı olacak.`, 4000, true);
  }
  function syncLogout() { for (const k of Object.keys(sync)) delete sync[k]; saveSync(); render(false); toast('Çıkış yapıldı. Tercihlerin bu cihazda kaldı.', 3500, true); }

  // ================= Üye kapısı (şifreli veri) =================
  // Site yalnızca üyelere açıktır: data.bin ve arsiv/*.bin AES-GCM ile şifrelidir (biçim: lib/kilit.js).
  // Kod girilince uyeler.json'daki kendi kaydı açılır; çıkan veri anahtarı ve kod yalnızca bu tarayıcıda saklanır.
  const GATE = !SITE && document.documentElement.dataset.gate === '1';
  const CAN_GATE = !!(window.crypto && crypto.subtle && typeof DecompressionStream === 'function' && typeof TextDecoder === 'function');
  const DKEY = `${KEY}-anahtar`;
  const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const b64e = (u) => btoa(String.fromCharCode(...u));
  const sha256 = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  let dataKey = (() => { try { const v = localStorage.getItem(DKEY); return v ? b64d(v) : null; } catch { return null; } })();
  const locked = () => GATE && !dataKey;
  function setDataKey(k) { dataKey = k; try { if (k) localStorage.setItem(DKEY, b64e(k)); else localStorage.removeItem(DKEY); } catch { /* depolama kapalı */ } }
  async function gcmOpen(raw, u8) {
    const k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.subarray(0, 12) }, k, u8.subarray(12)));
  }
  // Kodun kaydını açar: {key, label}; kod listede yoksa null
  async function unwrap(code) {
    const n = String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
    const r = await fetch('uyeler.json', { cache: 'no-store', credentials: 'omit' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const id = [...await sha256(`sb-id:${n}`)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
    const w = j && j.k && j.k[id]; if (typeof w !== 'string') return null;
    const p = JSON.parse(new TextDecoder().decode(await gcmOpen(await sha256(`sb-kek:${n}`), b64d(w))));
    return { key: b64d(p.k), label: String(p.l || 'Üye') };
  }
  async function openSealed(u8) {
    const plain = await gcmOpen(dataKey, u8);
    return JSON.parse(await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
  }
  // Şifreli dosyayı indirip çözer. Açılmazsa anahtar yenilenmiştir: koddan yenisi alınır;
  // kod artık listede yoksa site kilitlenir.
  async function getSealed(url) {
    const r = await fetch(url, { cache: 'no-store', credentials: 'omit' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const u8 = new Uint8Array(await r.arrayBuffer());
    try { return await openSealed(u8); } catch { /* anahtar değişmiş olabilir */ }
    const w = sync.code ? await unwrap(sync.code) : null;
    if (!w) { lockOut('Kodun artık geçerli değil. Yöneticinden yeni kod iste.'); throw new Error('kilitli'); }
    setDataKey(w.key); if (w.label) { sync.label = w.label; saveSync(); }
    try { return await openSealed(u8); } catch { throw new Error('veri çözülemedi; yayın yenileniyor olabilir, birkaç dakika sonra dene'); }
  }
  const gate = { msg: '', busy: false };
  async function gateLogin(code, page) {
    const c = fmtCode(code);
    const v = $('gate-code'); if (v) v.value = c;
    if (c.replace(/-/g, '').length < 16) { gate.msg = 'Kod eksik görünüyor.'; render(false); return; }
    gate.busy = true; gate.msg = 'Kontrol ediliyor…'; render(false);
    let w = null;
    try { w = await unwrap(c); } catch { w = undefined; }
    gate.busy = false;
    if (w === undefined) { gate.msg = 'Bağlantı kurulamadı; internetini kontrol edip yeniden dene.'; render(false); return; }
    if (!w) { gate.msg = 'Kod geçersiz. Yöneticinden kodunu kontrol et.'; render(false); return; }
    setDataKey(w.key); gate.msg = '';
    Object.assign(sync, { code: c, label: w.label, at: 0, dirty: false, err: '' }); saveSync();
    document.body.classList.remove('locked');
    if (page) history.replaceState(null, '', `${location.pathname}${location.search}#${page}`);
    route(); load();
    toast(`✓ ${w.label} olarak giriş yapıldı.`, 3500, true);
    if (SYNC_URL) syncPull(true);
  }
  function lockOut(msg = '') {
    setDataKey(null); for (const k of Object.keys(sync)) delete sync[k]; saveSync();
    state.data = null; gate.msg = msg; clearTimeout(state.timer);
    $('ticker').textContent = ''; $('alerts').innerHTML = ''; $('source-status').textContent = '';
    render(true);
  }
  function gateHtml() {
    const v = ($('gate-code') || {}).value || '';
    const warn = gate.msg && !gate.busy;
    return `<section class="gate">
      <span class="gate-ic" aria-hidden="true">🔒</span>
      <h1>Üyelere özel</h1>
      <p>Bu bülten yalnızca üyeler içindir. Yöneticinin verdiği üye kodunu gir; her cihazda bir kez girmen yeterli.</p>
      ${CAN_GATE ? `<div class="acct-in"><input class="search" id="gate-code" type="text" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="Üye kodun" aria-label="Üye kodu" value="${esc(v)}"><button class="btn" type="button" data-sync="gate"${gate.busy ? ' disabled' : ''}>Giriş</button></div>
      ${gate.msg ? `<p class="pref-note${warn ? ' warn' : ''}" role="status">${warn ? '⚠ ' : ''}${esc(gate.msg)}</p>` : ''}`
        : '<p class="pref-note warn">⚠ Bu tarayıcı şifreli bülteni açamıyor. Tarayıcını ya da telefonunun yazılımını güncelle.</p>'}
      <p class="pref-note">Kodun yoksa yöneticinden iste. Ad, e-posta ya da telefon istenmez.</p>
    </section>`;
  }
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
    // Ziyaretçinin seçimi, yoksa Altın Gece
    const want = prefs.themeSel;
    const t = THEMES.find((x) => x[0] === want) || THEMES[0];
    document.documentElement.setAttribute('data-theme', t[0]);
    const mc = document.querySelector('meta[name="theme-color"]'); if (mc) mc.setAttribute('content', t[3]);
  }
  applyTheme();

  const state = { data: null, page: 'ana', tab: {}, open: new Set(), timer: null, busy: false, prevScores: new Map(), changed: new Set(), teamQuery: '', notes: new Set(), acc: new Set() };

  // ================= Veri yardımcıları =================
  const allMatches = () => (state.data ? [...state.data.matches.live, ...state.data.matches.upcoming, ...state.data.matches.results, ...(state.data.matches.later || []), ...(state.data.matches.earlier || []), ...(state.data.matches.uefaNext || [])] : []);
  const sportOn = (s) => s === 'football' || prefs.sports[s] !== false;
  const isFav = (m) => m.kind === 'versus' && (prefs.teams.includes(m.home.fullName) || prefs.teams.includes(m.away.fullName));
  const isFollowed = (m) => prefs.follow.includes(m.id);
  const rank = (m) => (isFav(m) || isFollowed(m) ? 1000 : 0) + (prefs.turkeyFirst ? m.priority : m.tier || m.priority);
  const scoreKey = (m) => (m.kind === 'versus' ? `${m.home.score}-${m.away.score}-${m.status}` : m.status);

  // ================= Parçalar =================
  // Maç dakikası (38', 45'+2') gösterilmez; yalnızca "CANLI" ve dakika dışı durumlar (İY, set, uzun not) yazılır
  const MIN_RE = /^\d+'?(\s*\+\s*\d+'?)?$/;
  const liveSt = (m) => (m.statusText && m.statusText !== 'Canlı' && !MIN_RE.test(m.statusText.trim()) ? m.statusText : '');
  function row(m, { detail = false, countdownOn = false, timeOnly = false } = {}) {
    // timeOnly: gün başlığının altındaki satırlarda yalnızca başlama saati
    let t = esc(timeOnly && m.status === 'pre' ? hm.format(new Date(m.start)) : when(m.start)); let cls = 't'; let longSt = '';
    if (m.status === 'live') {
      // Sol sütun dar: yalnızca kısa durum (67', İY, 1. set) orada; uzun durum takımların altına yazılır
      const stx = liveSt(m);
      if (stx.length > 8) longSt = stx;
      t = `CANLI${stx && !longSt ? ` ${esc(stx)}` : ''}`; cls += ' live';
    }
    else if (m.status === 'postponed') { t = '<span class="pp">ERTELENDİ</span>'; longSt = 'Maç ertelendi; yeni tarih açıklanınca burada görünür.'; }
    else if (m.status === 'canceled') { t = '<span class="pp">İPTAL</span>'; longSt = 'Maç iptal edildi.'; }
    let teams; let score = '';
    if (m.kind === 'event') teams = esc(m.title);
    else {
      // Kırmızı kart görenler takım adının yanında 🟥 (sayıyla) gösterilir
      const reds = (side) => (m.events || []).filter((e) => e.side === side && (e.t === 'kirmizi' || e.t === 'sk')).length;
      const rc = (side) => { const n = reds(side); return n ? ` <span class="rc" title="${n} kırmızı kart">🟥${n > 1 ? n : ''}</span>` : ''; };
      const nm = (s, side) => `${m.status === 'post' && s.winner ? `<span class="w">${esc(s.name)}</span>` : esc(s.name)}${rc(side)}`;
      teams = `${nm(m.home, 'h')} – ${nm(m.away, 'a')}`;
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
    // Canlı ve biten futbol maçlarında ayrıntı her zaman açılabilir (sitede ESPN'den yüklenir)
    const canOpen = m.note || m.venue || m.stats || m.events || (LIVE_OK && isFoot(m) && (m.status === 'live' || m.status === 'post') && /^espn-/.test(m.id));
    return `<div class="row${isFav(m) ? ' fav' : ''}${m.status === 'live' ? ' is-live' : ''}${m.status === 'postponed' || m.status === 'canceled' ? ' is-pp' : ''}" data-id="${esc(m.id)}">
      <span class="${cls}">${t}</span>
      <span class="m">${canOpen ? `<button class="mt" type="button" data-note="${esc(m.id)}" aria-expanded="${state.notes.has(m.id)}">${teams}</button>` : teams}${cd}${oddsHtml(m)}</span>
      <span class="s">${score}</span>
      <button class="follow" type="button" data-follow="${esc(m.id)}" aria-pressed="${fl}" aria-label="${fl ? 'Takibi ve bildirimi kapat' : 'Maçı takip et, bildirim kur'}" title="${fl ? 'Takibi ve bildirimi kapat' : 'Takip et · bildirim kur'}">${fl ? '★' : '☆'}</button>
      ${d ? `<span class="d">${esc(d)}</span>` : ''}
      ${canOpen && state.notes.has(m.id) ? `<div class="mnote">${goalsHtml(m)}${venueHtml(m)}${noteBody(m, noteLines(m))}${statsHtml(m)}${detailHtml(m)}</div>` : ''}
    </div>`;
  }
  // Maç öncesi oranlar: yalnızca maç başlamadıysa ve veri 2 saatten eskiyse değil. Saat her zaman yazılır.
  function oddsHtml(m) {
    const o = m && m.odds; const at = state.data && state.data.oddsAt;
    if (!o || !at || m.status !== 'pre' || ts(m) <= Date.now() || Date.now() - Date.parse(at) > 2 * 3600e3) return '';
    const b = (l, v) => `<span><i>${l}</i><b>${Number(v).toFixed(2)}</b></span>`;
    return `<span class="odds" title="${esc(`${state.data.oddsSource || 'Oran'} · ${hm.format(new Date(at))} itibarıyla; güncel oran farklı olabilir`)}">${o.p1 ? b('1', o.p1) + b('X', o.x) + b('2', o.p2) : ''}${o.over ? b('2,5 Üst', o.over) + b('Alt', o.under) : ''}<em>${esc(hm.format(new Date(at)))}</em></span>`;
  }
  // Goller: kim, kaçıncı dakikada (ESPN maç akışı; yoksa skor tablosundaki gol listesi)
  function goalsHtml(m) {
    if (!m || m.kind !== 'versus' || m.status === 'pre' || !isFoot(m)) return '';
    const ev = (m.events || []).filter((e) => e.t === 'gol' || e.t === 'pen' || e.t === 'kk');
    let items = ev.map((e) => `<li><span class="gl-m">${esc(e.min)}</span><span>⚽ ${e.p ? esc(e.p) : 'Gol'}${e.t === 'pen' ? ' (penaltı)' : e.t === 'kk' ? ' (kendi kalesine)' : ''} <small>${esc(e.side === 'h' ? m.home.name : m.away.name)}</small></span></li>`);
    if (!items.length && m.facts && m.facts.goals.length) items = m.facts.goals.map((g) => `<li><span>⚽ ${esc(g)}</span></li>`);
    const total = Number(m.home.score) + Number(m.away.score);
    if (!items.length) return m.status === 'post' && total === 0 ? '<div class="gl"><div class="evs-h">Goller</div><p>Gol yok.</p></div>' : '';
    return `<div class="gl"><div class="evs-h">Goller</div><ul>${items.join('')}</ul></div>`;
  }
  // Stadyum (ESPN verisindeki ad, olduğu gibi)
  const venueHtml = (m) => (m && m.venue ? `<p class="vn">📍 <b>Stadyum:</b> ${esc(m.venue)}</p>` : '');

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
      const shown = state.open.has(k) || opts.full || g.items.slice(PER_LEAGUE).some((x) => x.id === state.focusId) ? g.items : g.items.slice(0, PER_LEAGUE);
      const rest = g.items.length - shown.length;
      // Lig başlığına tıklanınca o ligin tüm maçları açılır (opts.page verilen sayfalarda)
      const h = opts.page ? `<button type="button" class="h3-link" data-tab="${opts.page}:${esc(`c:${g.name}`)}" title="Bu ligin tüm maçları">${comp(g.items[0])}<span class="h3-go" aria-hidden="true">›</span></button>` : comp(g.items[0]);
      return `<section><h3>${h}</h3>${shown.map((m) => row(m, opts)).join('')}${rest > 0 ? `<button class="more" type="button" data-open="${esc(k)}">+ ${rest} maç daha</button>` : ''}</section>`;
    }).join('');
  }

  // keys: [anahtar, etiket, ek bilgi?]; ek bilgi (tarih, maç sayısı) düğmede küçük yazılır
  function tabs(page, keys, cls = '') {
    const cur = state.tab[page] && keys.some(([k]) => k === state.tab[page]) ? state.tab[page] : 'all';
    state.tab[page] = cur;
    return `<div class="tabs${cls ? ` ${cls}` : ''}" role="group" aria-label="Filtre">${keys.map(([k, l, sub, attr = '']) => `<button type="button" data-tab="${page}:${esc(k)}" aria-pressed="${cur === k}"${attr}${sub != null ? ` title="${esc(`${l} · ${sub}`)}"` : ''}>${esc(l)}${sub != null && sub !== '' ? `<small>${esc(sub)}</small>` : ''}</button>`).join('')}</div>`;
  }
  // Maçlar sayfası filtre çubuğu: başlıklı, tek satırda kayan sıralar
  // Maçlar menüsünün alt sekmeleri: Futbol (#maclar) ve Diğer Sporlar (#diger)
  const subnav = (cur) => `<div class="subnav" role="group" aria-label="Maçlar alt sekmesi">${[['maclar', '⚽ Futbol'], ['diger', '🏅 Diğer Sporlar']].map(([k, l]) => `<a href="#${k}"${k === cur ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</div>`;
  const fbar = (rows) => { const r = rows.filter(([, h]) => h); return r.length ? `<div class="fbar">${r.map(([l, h]) => `<div class="fl"><span class="fl-l">${l}</span>${h}</div>`).join('')}</div>` : ''; };
  // Sekmede ülke adı yalnızca karışma olmayan liglerde atılır (ör. "Pro Lig" hem Belçika hem Suudi Arabistan olabilir)
  const SHORT_OK = new Set(['Türkiye Süper Lig', 'Türkiye 1. Lig', 'İngiltere Premier Lig', 'İspanya La Liga', 'Almanya Bundesliga', 'İtalya Serie A', 'Fransa Ligue 1', 'Hollanda Eredivisie', 'İngiltere Championship', 'Almanya 2. Bundesliga', 'İtalya Serie B', 'İspanya LaLiga 2', 'İskoçya Premiership']);
  const shortComp = (c) => (SHORT_OK.has(c) ? c.replace(/^\S+\s+/, '') : c);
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
    const keys = [...first.keys()].sort().map((k) => { const dt = new Date(first.get(k).start); return [k, k === today ? 'Bugün' : k === tom ? 'Yarın' : wdF.format(dt), dmF.format(dt)]; });
    if (withAll && keys.length > 1) keys.push(['all', 'Tümü', '7 gün']);
    if (keys.length && !keys.some(([k]) => k === state.tab.gun)) state.tab.gun = keys[0][0];
    return keys.length > 1 ? tabs('gun', keys, 'days') : '';
  }
  const byDay = (m) => !state.tab.gun || state.tab.gun === 'all' || dayKey(m) === state.tab.gun;
  // Futbol sekmeleri: Tümü / ★ Takımlarım / Türkiye / ligler (öncelik sırasıyla)
  function leagueKeys(list, uefaTab = false, allLeagues = null) {
    const keys = [['all', 'Tümü']];
    if (list.some((m) => isFav(m) || isFollowed(m))) keys.push(['fav', '★ Takımlarım']);
    if (list.some((m) => m.turkish)) keys.push(['turkey', 'Türkiye']);
    if (uefaTab) keys.push(['uefa', '🇪🇺 UEFA']);
    const comps = new Map();
    for (const m of list) { if (m.minor) continue; const c = comps.get(m.competition) || { t: 0, n: 0 }; c.t = Math.max(c.t, m.tier || 0); c.n++; comps.set(m.competition, c); }
    [...comps.entries()].sort((a, b) => b[1].t - a[1].t).forEach(([c, v]) => keys.push([`c:${c}`, shortComp(c), String(v.n)]));
    // Küçük ligler tek sekmede toplanır; "Tümü" görünümünü doldurmaz
    const minor = list.filter((m) => m.minor).length;
    if (minor) keys.push(['minor', 'Diğer ligler', String(minor)]);
    // Bu hafta maçı olmayan ligler de sekme olarak durur; tıklanınca sıradaki maç tarihi kısa uyarı olarak çıkar
    if (allLeagues) for (const l of [...allLeagues].sort((a, b) => b.tier - a.tier)) {
      if (comps.has(l.name)) continue;
      keys.push([`c:${l.name}`, shortComp(l.name), null, ` class="t-empty" data-next="${esc(l.next || '')}" data-lname="${esc(l.name)}"`]);
    }
    return keys;
  }
  function sportKeys(list, extra = new Set()) {
    const keys = [['all', 'Tümü']];
    if (list.some((m) => isFav(m) || isFollowed(m))) keys.push(['fav', '★ Takımlarım']);
    for (const [s, l] of Object.entries(OTHER)) if (sportOn(s) && (extra.has(s) || list.some((m) => m.sport === s))) keys.push([s, `${ICON[s] || ''} ${l}`.trim()]);
    return keys;
  }
  const byTab = (t) => (m) => (t === 'all' ? !m.minor || isFav(m) || isFollowed(m) : t === 'minor' ? !!m.minor : t === 'fav' ? isFav(m) || isFollowed(m) : t === 'turkey' ? m.turkish : t === 'uefa' ? !!m.uefa
    : t.startsWith('c:') ? m.competition === t.slice(2) : m.sport === t);
  // Tüm haberler (öne çıkanlar + diğerleri) puana göre
  // Sayfalarda yalnızca Türkçe haberler gösterilir; İngilizce kaynaklar yalnızca gündem sayımında kullanılır.
  const allNews = (d) => [...d.highlights, ...d.moreNews].filter((n) => n.lang === 'tr').sort((a, b) => (b.score || 0) - (a.score || 0));
  const TR_RE = /milli|türkiye|türk |anadolu efes|filenin|alperen|sultanlar|efeler|galatasaray|fenerbah|beşiktaş|trabzonspor|başakşehir|süper lig|milli takım|tff|türk futbol|kocaelispor|göztepe|samsunspor|kasımpaşa|alanyaspor|antalyaspor|konyaspor|kayserispor|rizespor|eyüpspor|gaziantep|gençlerbirliği|karagümrük|kasımpaşa/i;
  const isTrNews = (n) => TR_RE.test(`${n.title} ${n.summary || ''}`);

  // Başlık, haberin kaynağındaki asıl sayfaya gider (yalnızca https bağlantılar; yeni sekmede)
  const newsHref = (n) => (/^https:\/\//.test(n.link || '') ? n.link : '');
  const newsTitle = (n) => (newsHref(n) ? `<a href="${esc(newsHref(n))}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : esc(n.title));
  const newsSrc = (n) => `${esc(n.source)}${(n.alsoIn || []).length ? ` (+${n.alsoIn.length} kaynak)` : ''} · ${ago(n.published)}`;
  function newsList(items) {
    return `<ol class="news">${items.map((n) => `<li>
      <h4>${newsTitle(n)}</h4>
      ${n.summary ? `<p>${esc(n.summary)}</p>` : ''}
      <div class="src">${newsSrc(n)}</div>
    </li>`).join('')}</ol>`;
  }

  // ================= Sayfalar =================
  function buzzCards(d, filter, n) {
    const byId = new Map(allMatches().map((m) => [m.id, m]));
    const list = (d.buzz || []).map((b) => ({ ...b, m: byId.get(b.id) })).filter((b) => b.m && filter(b.m)).slice(0, n);
    if (!list.length) return '';
    const max = Math.max(1, ...list.map((b) => b.score));
    return `<div class="buzz">${list.map((b) => {
      const m = b.m;
      const st = m.status === 'live' ? `<span class="live">CANLI${liveSt(m) ? ` ${esc(liveSt(m))}` : ''}</span>` : m.status === 'post' ? `Bitti · ${esc(when(m.start))}` : esc(when(m.start));
      const sc = m.status !== 'pre' && m.home.score != null ? `<span class="s">${esc(m.home.score)} – ${esc(m.away.score)}</span>` : '';
      // Yalnız Türkçe başlık gösterilir; İngilizce kaynaklar sayıma girer ama listelenmez
      const trRefs = (b.refs || []).filter((r) => r.lang === 'tr');
      return `<article class="bz" data-id="${esc(m.id)}">
        <div class="bz-top"><span>${comp(m)}</span><span>${st}</span></div>
        <div class="bz-teams"><span>${esc(m.home.name)} – ${esc(m.away.name)}</span>${sc}</div>
        <div class="meter" aria-hidden="true"><i data-w="${Math.round((b.score / max) * 100)}"></i></div>
        <div class="bz-cnt">${b.mentions} haberde geçti${trRefs.length ? ' · neden konuşuluyor:' : b.refs && b.refs.length ? ' (yabancı basında)' : ''}</div>
        ${trRefs.length ? `<ul class="bz-why">${trRefs.slice(0, 2).map((r) => `<li>${/^https:\/\//.test(r.link || '') ? `<a href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a>` : esc(r.title)} <small>${esc(r.source)} · ${ago(r.published)}</small></li>`).join('')}</ul>` : ''}
        ${m.note ? `<div class="bz-note">${noteBody(m, m.note.filter((x) => !/haberde geçti/.test(x)))}</div>` : ''}
      </article>`;
    }).join('')}</div>`;
  }

  // ================= Günün Yorumu (08:00) =================
  // Takım karşılaştırma tablosu (sıra, puan, son 5 maç ya da sezon); daha iyi değer ▲ ile işaretlenir
  const CMP_LINE = /^(Puan durumu|Son 5 maç|Sezon):/;
  const formCell = (f) => `<span class="fm g" title="${esc(f.W)} galibiyet">${esc(f.W)}G</span><span class="fm b" title="${esc(f.D)} beraberlik">${esc(f.D)}B</span><span class="fm l" title="${esc(f.L)} mağlubiyet">${esc(f.L)}M</span>`;
  function cmpHtml(m) {
    if (!m || !Array.isArray(m.cmp) || !m.cmp.length) return '';
    const cell = (r, s) => `<td${r.best === s ? ' class="up"' : ''}>${r[s] && typeof r[s] === 'object' ? formCell(r[s]) : esc(r[s])}${r.best === s ? '<i aria-label="önde"> ▲</i>' : ''}</td>`;
    return `<table class="cmp"><thead><tr><th scope="col"></th><th scope="col">${esc(m.home.name)}</th><th scope="col">${esc(m.away.name)}</th></tr></thead>
      <tbody>${m.cmp.map((r) => `<tr><th scope="row">${esc(r.k)}</th>${cell(r, 'h')}${cell(r, 'a')}</tr>`).join('')}</tbody></table>`;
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
    if (m && m.status === 'live') st = `<span class="live">CANLI${liveSt(m) ? ` ${esc(liveSt(m))}` : ''} · ${esc(m.home.score)}–${esc(m.away.score)}</span>`;
    else if (m && m.status === 'post') st = `Bitti · <b>${esc(m.home.score)}–${esc(m.away.score)}</b>`;
    else if (m && m.status === 'postponed') st = 'Ertelendi';
    const fl = isFollowed(it);
    const op = state.notes.has(it.id); const mm = m || it;
    const more = op ? `<div class="mnote yc-more">${goalsHtml(mm)}${venueHtml(mm)}${statsHtml(mm)}${detailHtml(mm)}${venueHtml(mm) || statsHtml(mm) || detailHtml(mm) ? '' : '<p class="muted">Bu maç için ek ayrıntı yok.</p>'}</div>` : '';
    return `<article class="yc${isFav(it) || fl ? ' fav' : ''}" data-id="${esc(it.id)}">
      <div class="bz-top"><span>${comp(it)}</span><span>${st}</span></div>
      <div class="yc-teams"><button class="mt" type="button" data-note="${esc(it.id)}" aria-expanded="${op}" title="Ayrıntılar">${esc(it.home.name)} – ${esc(it.away.name)} <i class="yc-ar" aria-hidden="true">${op ? '▴' : '▾'}</i></button>
        <button class="follow" type="button" data-follow="${esc(it.id)}" aria-pressed="${fl}" aria-label="${fl ? 'Takibi ve bildirimi kapat' : 'Maçı takip et, bildirim kur'}">${fl ? '★' : '☆'}</button></div>
      ${noteBody(m, it.text)}${more}
    </article>`;
  }
  // Günün Yorumu özeti: tek paragraf, önce Türk takımları (tüm branşlar, futbol önce), sonra öne çıkan diğer futbol maçları.
  // Yalnızca verideki saat, durum, skor ve "Veriye göre" sonucundan kurulur.
  // "Veriye göre: …" notunu sade cümleye çevirir
  function plainVerdict(m) {
    const v = (m.note || []).find((x) => x.startsWith('Veriye göre:')); if (!v) return '';
    const x = v.slice(13).replace(/\.$/, '').trim();
    if (x === 'denk maç') return 'Güçler denk görünüyor.';
    let r = x.match(/^puanda (.+), formda (.+) önde$/); if (r) return `${r[1]} puan durumunda, ${r[2]} son maçlarda daha iyi.`;
    r = x.match(/^(.+) önde \((puan ve form|puan|form)\)$/);
    if (r) return r[2] === 'puan ve form' ? `${r[1]} hem puan durumunda hem son maçlarda önde.` : r[2] === 'puan' ? `${r[1]} puan durumunda önde.` : `${r[1]} son maçlarda daha iyi.`;
    return `${x.charAt(0).toLocaleUpperCase('tr')}${x.slice(1)}.`;
  }
  // Günün Yorumu özeti: kısa giriş + iki küçük liste (Türk takımları, öne çıkanlar); her maç tek satır + sade yorum
  function dailySummary(y) {
    const today = trYmd(Date.now());
    const cur = (it) => allMatches().find((x) => x.id === it.id) || it;
    const sc = (m) => (m.home.score != null && m.away.score != null ? `${m.home.score}–${m.away.score}` : '');
    const when2 = (m) => (m.status === 'live' ? 'Canlı' : m.status === 'post' ? 'Bitti' : m.status === 'postponed' ? 'Ertelendi' : hm.format(new Date(m.start)));
    const say = (m) => (m.status === 'live' ? (sc(m) ? `Şu an ${sc(m)}.` : 'Maç başladı.') : m.status === 'post' ? (sc(m) ? `Sonuç ${sc(m)}.` : 'Maç bitti.') : plainVerdict(m));
    const item = (m) => ({ time: when2(m), teams: `${isFoot(m) ? '' : `${ICON[m.sport] || ''} `}${m.home.name} – ${m.away.name}`, comp: m.competition, say: say(m) });
    const tr = allMatches().filter((m) => m.kind === 'versus' && m.turkish && sportOn(m.sport) && trYmd(ts(m)) === today)
      .sort((a, b) => isFoot(b) - isFoot(a) || ts(a) - ts(b)).slice(0, 4);
    const trIds = new Set(tr.map((m) => m.id));
    const others = y.items.filter((it) => !it.turkish && !trIds.has(it.id)).slice(0, 3).map(cur).sort((a, b) => ts(a) - ts(b));
    const n = y.items.length;
    const lead = `Bugün ${n} futbol maçı var. ${tr.length ? `Türk takımlarının ${tr.length} maçı var.` : 'Türk takımı maçı yok.'}`;
    const groups = [];
    if (tr.length) groups.push({ title: '🇹🇷 Türk takımları', items: tr.map(item) });
    if (others.length) groups.push({ title: 'Öne çıkanlar', items: others.map(item) });
    return { lead, groups };
  }
  function dailySummaryHtml(y) {
    const s = dailySummary(y);
    return `<div class="yozet"><p>${esc(s.lead)}</p>${s.groups.map((g) => `<div class="yz-g"><div class="yz-h">${esc(g.title)}</div>${g.items.map((it) => `<div class="yz-i"><span class="yz-t">${esc(it.time)}</span><span class="yz-m"><b>${esc(it.teams)}</b> <small>${esc(it.comp)}</small>${it.say ? `<span class="yz-s">${esc(it.say)}</span>` : ''}</span></div>`).join('')}</div>`).join('')}</div>`;
  }
  function dailySummaryText(y) {
    const s = dailySummary(y);
    return [s.lead, ...s.groups.flatMap((g) => ['', g.title, ...g.items.map((it) => `• ${it.time} ${it.teams} (${it.comp})${it.say ? ` — ${it.say}` : ''}`)])].join('\n');
  }
  function dailyBlock(d) {
    const y = d.daily; const now = Date.now(); const p = trParts(now);
    const head = (extra, copy = false) => `<div class="daily"><h2>Günün Yorumu${copy ? ' <button type="button" class="copy" data-copy="yorum" title="WhatsApp / Telegram için düz metin">📋 Kopyala</button>' : ''}</h2>${extra}`;
    if (!y || y.date !== trYmd(now)) {
      if (Number(p.hour) < 8) {
        const left = Math.max(0, (8 - Number(p.hour)) * 60 - Number(p.minute));
        return head(`<p class="hint">Yorum 08:00'de. <b>${Math.floor(left / 60) ? `${Math.floor(left / 60)} sa ` : ''}${left % 60} dk</b> kaldı.</p></div>`);
      }
      return head('<p class="hint">Yorum birazdan burada.</p></div>');
    }
    if (!y.items.length) return head('<p class="hint">Bugün maç yok.</p></div>');
    const sum = dailySummaryHtml(y);
    const favs = y.items.filter((it) => isFav(it) || isFollowed(it)).sort((a, b) => ts(a) - ts(b)).slice(0, 8);
    const rest = y.items.filter((it) => !favs.includes(it)).slice(0, favs.length ? Math.max(2, 6 - favs.length) : 6);
    state.copyItems = [...favs, ...rest];
    return head(`${sum}
      ${favs.length ? `<h3>★ Favorilerin</h3><div class="ylist">${favs.map(dailyCard).join('')}</div>` : ''}
      ${rest.length ? `${favs.length ? '<h3>Diğer maçlar</h3>' : ''}<div class="ylist">${rest.map(dailyCard).join('')}</div>` : ''}
    </div>`, true);
  }

  // Sonuç arşivi: anlık görüntüde gömülü, sitede şifreli arsiv/YYYY-MM-DD.bin dosyasından okunur
  const arcCache = new Map();
  function archiveGet(day) {
    const emb = state.data && state.data.archive && state.data.archive[day]; if (emb) return emb;
    if (arcCache.has(day)) return arcCache.get(day);
    arcCache.set(day, undefined);
    (GATE ? getSealed(`arsiv/${encodeURIComponent(day)}.bin`) : fetch(`arsiv/${encodeURIComponent(day)}.json`, { credentials: 'omit' }).then((r) => (r.ok ? r.json() : null))).catch(() => null)
      .then((j) => { arcCache.set(day, Array.isArray(j) ? j : null); if (state.page === 'sonuclar') render(false); });
    return undefined;
  }
  // Paylaşım metni: gruba yapıştırmaya hazır düz metin (özet + gösterilen maçlar + uyarı)
  const SITE_URL = 'https://orfegal.github.io/spor-bulteni/';
  function dailyText(d) {
    const y = d.daily; const out = [`⚽ Günün Yorumu · ${new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())}`, '', dailySummaryText(y)];
    for (const it of state.copyItems || []) {
      const m = allMatches().find((x) => x.id === it.id) || it;
      const sc = m.status !== 'pre' && m.home.score != null ? ` ${m.home.score}–${m.away.score}` : '';
      const st = m.status === 'live' ? ' (canlı)' : m.status === 'post' ? ' (bitti)' : '';
      out.push('', `▪️ ${hm.format(new Date(m.start))} ${m.home.name}${sc ? `${sc} ` : ' – '}${m.away.name}${st} · ${m.competition}`);
      for (const x of it.text || []) if (!/^(Canlı|Berabere:|Kazanan:|Bitti:)/.test(x)) out.push(`   ${x}`);
    }
    out.push('', 'Veriler: Norabahis, ESPN, EuroLeague, AA, TRT. Tahmin değildir · 18+', SITE_URL);
    return out.join('\n');
  }

  // Günün özeti kartı (ana sayfa)
  function hero(d) {
    return `<section class="hero"><div class="pitch" aria-hidden="true"></div><h1>Günün Özeti</h1>${ozet(d)}${liveLink(d)}</section>`;
  }

  // Canlı maç varsa özetin altında yalnızca canlı işareti: tıklayınca Canlı sayfasına gider
  function liveLink(d) {
    const on = d.matches.live.some((m) => m.status === 'live' && sportOn(m.sport));
    return on ? '<a class="oz-live" href="#canli" aria-label="Canlı maçlara git"><span class="ldot" aria-hidden="true"></span>CANLI<i aria-hidden="true">→</i></a>' : '';
  }

  // Bir maçın gösterildiği sayfa: futbolda başlamamış maç Maçlar'da, canlı/biten maç Sonuçlar'da; diğer branşlar Diğer Sporlar'da
  const goPage = (m) => (!isFoot(m) ? 'diger' : m.status === 'pre' || m.status === 'postponed' ? 'maclar' : 'sonuclar');
  function goTo(m) {
    const p = goPage(m);
    if (p === 'maclar') { state.tab.maclar = 'all'; state.tab.gun = dayKey(m); }
    else if (p === 'sonuclar') { state.tab.sonuclar = 'all'; state.tab.sgun = dayKey(m); }
    else state.tab.diger = 'all';
    state.notes.add(m.id); state.focusId = m.id;
    loadDetail(m);
  }
  // Ana sayfa mini özeti: favori bildirimleri, bugünün TR maçları, seçilen maçların sonuçları
  function ozet(d) {
    const now = Date.now(); const today = trYmd(now);
    const sc = (m) => (m.status === 'pre' || (m.home.score == null && m.away.score == null) ? '' : `<b class="oz-s">${esc(m.home.score ?? '')}–${esc(m.away.score ?? '')}</b>`);
    const tag = (m) => (m.status === 'live' ? '<span class="oz-t live">CANLI</span>' : m.status === 'post' ? '<span class="oz-t">Bitti</span>' : `<span class="oz-t">${esc(hm.format(new Date(m.start)))}</span>`);
    // Satıra tıklanınca maçın sayfası açılır ve ayrıntısı orada açık gelir (bkz. data-goto)
    const line = (m) => `<li><a class="oz-a" href="#${goPage(m)}" data-goto="${esc(m.id)}" title="Ayrıntılar">${tag(m)}<span class="oz-m">${isFoot(m) ? '' : `${ICON[m.sport] || ''} `}${esc(m.home.name)} – ${esc(m.away.name)}</span>${sc(m)}<i class="oz-ar" aria-hidden="true">›</i></a></li>`;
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

  // UEFA sekmesi: önümüzdeki 7 günün UEFA maçları, ardından her turnuvanın sıradaki maç günü (ESPN fikstürü)
  function uefaView(week, next) {
    const today = trYmd(Date.now()); const tom = trYmd(Date.now() + 864e5);
    const dl = (m) => { const k = dayKey(m); const dt = new Date(m.start); return k === today ? 'Bugün' : k === tom ? 'Yarın' : `${wdF.format(dt)} ${dmLong.format(dt)}`; };
    const byDays = (items) => {
      const days = new Map();
      for (const m of [...items].sort((a, b) => ts(a) - ts(b))) { const k = dayKey(m); if (!days.has(k)) days.set(k, []); days.get(k).push(m); }
      return [...days.values()].map((ms) => `<section><h3>${esc(dl(ms[0]))}</h3>${ms.map((m) => row(m, { timeOnly: true })).join('')}</section>`).join('');
    };
    const comps = new Map();
    for (const m of next) { if (!comps.has(m.competition)) comps.set(m.competition, []); comps.get(m.competition).push(m); }
    const order = [...comps.entries()].sort((a, b) => (b[1].some((m) => m.turkish) - a[1].some((m) => m.turkish)) || (b[1][0].tier || 0) - (a[1][0].tier || 0));
    const trN = next.filter((m) => m.turkish).length;
    let h = `<div><h2>UEFA · bu hafta <small class="h2-sub">${week.length} maç · <button type="button" class="lnk" data-tab="maclar:all">Tüm ligler</button></small></h2>${week.length ? byDays(week) : '<p class="hint">Önümüzdeki 7 günde UEFA maçı yok.</p>'}</div>`;
    if (order.length) {
      h += `<div><h2>Sıradaki UEFA maçları${trN ? ` <small class="h2-sub">🇹🇷 ${trN} Türk takımı maçı</small>` : ''}</h2>`;
      h += order.map(([c, ms]) => `<section class="uefa-c"><h3 class="uefa-h">${comp(ms[0])}</h3>${byDays(ms)}</section>`).join('');
      h += '</div>';
    }
    // Sıradaki maçı ESPN fikstüründe henüz olmayan turnuvalar: tek maçlık kupada son maç, diğerlerinde son maç günü
    const info = (state.data && state.data.uefaInfo) || [];
    if (info.length) {
      const dY = f({ day: 'numeric', month: 'long', year: 'numeric' });
      h += `<div><h2>Fikstürü henüz açıklanmayanlar</h2><ul class="uinfo">${info.map((u) => {
        const l = u.last;
        const last = !l ? '' : u.single
          ? `Son maç ${esc(dY.format(new Date(l.start)))}: <b>${esc(l.home)} ${esc(l.hs)}–${esc(l.as)} ${esc(l.away)}</b>${l.venue ? ` · 📍 ${esc(l.venue)}` : ''}.`
          : `Son maç günü ${esc(dY.format(new Date(l.start)))}.`;
        return `<li><span class="uefa-h"><span class="ico" aria-hidden="true">⚽</span>${esc(u.name)}</span><span>${last} Sıradaki maç ESPN fikstüründe henüz yok.</span></li>`;
      }).join('')}</ul></div>`;
    }
    return h;
  }

  // ================= Casino: oyunların yayınlanan RTP değerleri =================
  // Liste büyük olduğu için sayfa ilk açıldığında ayrı dosyadan indirilir (anlık görüntüde veriye gömülüdür).
  const cas = { data: null, busy: false, error: '', tab: 'slot', q: '', provider: '', sort: 'high', shown: 50, pq: '' };
  const FAV_PROV = '★'; // sağlayıcı süzgecinde "favori sağlayıcılarımın hepsi"
  // Kaynağın tür numarası: 1 = canlı oyun, 6 = slot; kalanı (masa, crash, loto …) "Diğer"
  const CAS_TABS = [['slot', 'Slot'], ['live', 'Canlı Casino'], ['other', 'Diğer'], ['fav', '★ Favorilerim']];
  const casKind = (g) => (g[3] === 6 ? 'slot' : g[3] === 1 ? 'live' : 'other');
  const inTab = (g, tab) => (tab === 'fav' ? prefs.games.includes(g[4]) : casKind(g) === tab);
  const casKey = (c) => `${c.at}|${prefs.games.length}|${prefs.providers.join(',')}`;
  const isFavProv = (name) => prefs.providers.includes(name);
  const fold = (s) => String(s).replace(/İ/g, 'i').toLowerCase();
  function casinoData(d) {
    if (d.casino) return d.casino;
    const stale = cas.data && d.casinoAt && cas.data.at !== d.casinoAt;
    if (GATE && d.casinoAt && !cas.busy && !cas.error && (!cas.data || stale)) {
      cas.busy = true;
      getSealed('casino.bin').then((j) => { cas.data = j; }).catch((e) => { cas.error = e.message; })
        .finally(() => { cas.busy = false; if (state.page === 'casino') render(false); });
    }
    return cas.data;
  }
  const pct = (v) => `%${v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  function casinoList(c) {
    const q = fold(cas.q.trim()); const p = cas.provider;
    const list = c.games.filter((g) => inTab(g, cas.tab) && (!p || (p === FAV_PROV ? isFavProv(c.providers[g[1]]) : c.providers[g[1]] === p)) && (!q || fold(g[0]).includes(q)));
    const byName = (a, b) => a[0].localeCompare(b[0], 'tr');
    // RTP'si olmayanlar (0) her iki sıralamada da sona gider
    list.sort(cas.sort === 'name' ? byName : (a, b) => (!a[2] - !b[2]) || (cas.sort === 'low' ? a[2] - b[2] : b[2] - a[2]) || byName(a, b));
    if (!list.length) return `<p class="hint">${cas.tab === 'fav' && !q && !p ? 'Favori oyun yok. Listedeki ☆ ile ekle.' : 'Eşleşen oyun yok.'}</p>`;
    const row = (g) => {
      const on = prefs.games.includes(g[4]); const label = on ? 'Favorilerden çıkar' : 'Favorilere ekle';
      return `<li><span><b>${esc(g[0])}</b><small>${esc(c.providers[g[1]])}</small></span>${g[2] ? `<em>${pct(g[2])}</em>` : '<em class="none">RTP yok</em>'}<button class="follow" type="button" data-game="${esc(g[4])}" aria-pressed="${on}" aria-label="${label}" title="${label}">${on ? '★' : '☆'}</button></li>`;
    };
    return `<p class="ph-n">${list.length.toLocaleString('tr-TR')} oyun</p>
      <ul class="rtp">${list.slice(0, cas.shown).map(row).join('')}</ul>
      ${list.length > cas.shown ? '<button class="btn" type="button" data-cas-more="1">Daha fazla göster</button>' : ''}`;
  }
  const casinoRefresh = () => { const el = $('cas-list'); const c = casinoData(state.data); if (el && c) el.innerHTML = casinoList(c); };
  const casTabs = (c) => CAS_TABS.map(([k, label]) => `<button type="button" data-cas-tab="${k}" aria-pressed="${cas.tab === k}">${label} <small>${c.games.filter((g) => inTab(g, k)).length.toLocaleString('tr-TR')}</small></button>`).join('');
  const casOpt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  // Sağlayıcı listesi açık sekmedeki oyunlara göre daralır; favoriler en üstte
  const byTr = (a, b) => a.localeCompare(b, 'tr');
  const favFirst = (a, b) => (isFavProv(b) - isFavProv(a)) || byTr(a, b);
  function provCounts(c, tab) {
    const n = new Map();
    for (const g of c.games) if (!tab || inTab(g, tab)) n.set(c.providers[g[1]], (n.get(c.providers[g[1]]) || 0) + 1);
    return n;
  }
  function casProviders(c) {
    const names = [...provCounts(c, cas.tab).keys()].sort(favFirst);
    const favs = names.some(isFavProv);
    if (cas.provider && !(cas.provider === FAV_PROV ? favs : names.includes(cas.provider))) cas.provider = '';
    return casOpt('', 'Tüm sağlayıcılar', cas.provider) + (favs ? casOpt(FAV_PROV, '★ Favori sağlayıcılarım', cas.provider) : '')
      + names.map((x) => casOpt(x, isFavProv(x) ? `★ ${x}` : x, cas.provider)).join('');
  }
  // Favori sağlayıcılar için tek dokunuşluk süzgeç düğmeleri (açık sekmede oyunu olanlar)
  function casQuick(c) {
    const n = provCounts(c, cas.tab);
    const names = prefs.providers.filter((x) => n.has(x)).sort(byTr);
    const chip = (v, label) => `<button class="chip" type="button" data-prov-pick="${esc(v)}" aria-pressed="${cas.provider === v}">${label}</button>`;
    return (names.length > 1 ? chip(FAV_PROV, '★ Hepsi') : '') + names.map((x) => chip(x, `${esc(x)} <small>${n.get(x).toLocaleString('tr-TR')}</small>`)).join('');
  }
  // Favori ekleme bölümü: bütün sağlayıcılar, adıyla aranabilir
  function casPickList(c) {
    const n = provCounts(c); const q = fold(cas.pq.trim());
    const names = [...n.keys()].filter((x) => !q || fold(x).includes(q)).sort(favFirst);
    if (!names.length) return '<p class="hint">Eşleşen sağlayıcı yok.</p>';
    return names.map((x) => `<button class="chip" type="button" data-prov-fav="${esc(x)}" aria-pressed="${isFavProv(x)}"><span aria-hidden="true">${isFavProv(x) ? '★' : '☆'}</span> ${esc(x)} <small>${n.get(x).toLocaleString('tr-TR')}</small></button>`).join('');
  }
  function casinoHtml(d) {
    const c = casinoData(d);
    const head = '<div class="ph"><h1>Casino</h1><span class="ph-n">Oyunların RTP oranları</span></div>';
    if (!c) return `${head}<p class="hint">${cas.error ? `Liste alınamadı (${esc(cas.error)}).` : GATE && d.casinoAt ? 'Liste yükleniyor…' : 'Casino listesi şu anda yok.'}</p>`;
    const providers = casProviders(c);
    return `${head}
      <p class="note">RTP, oyun için yayınlanan <b>uzun vadeli teorik</b> geri ödeme oranıdır; tek bir oturumun sonucunu göstermez. %96 RTP, çok uzun vadede yatırılan her 100 birimin ortalama 4'ünün kaybedildiği anlamına gelir. Liste: ${esc(longDate.format(new Date(c.at)))} ${esc(hm.format(new Date(c.at)))}.</p>
      <div class="tabs" id="cas-tabs">${casTabs(c)}</div>
      <div class="cas-f" data-cas="${esc(casKey(c))}">
        <input id="cas-q" type="search" placeholder="Oyun ara" aria-label="Oyun ara" autocomplete="off" value="${esc(cas.q)}">
        <select id="cas-prov" data-cas-sel="provider" aria-label="Sağlayıcı">${providers}</select>
        <select data-cas-sel="sort" aria-label="Sıralama">${casOpt('high', 'RTP: yüksekten düşüğe', cas.sort)}${casOpt('low', 'RTP: düşükten yükseğe', cas.sort)}${casOpt('name', 'Ada göre', cas.sort)}</select>
      </div>
      <div class="chips" id="cas-quick">${casQuick(c)}</div>
      <details class="acc cas-pv" data-acc="casprov"${state.acc.has('casprov') ? ' open' : ''}><summary>☆ Favori sağlayıcı ekle<span class="acc-n" id="cas-pn">${prefs.providers.length}</span></summary>
        <div class="cas-pb"><input class="search" id="cas-pq" type="search" placeholder="Sağlayıcı ara" aria-label="Sağlayıcı ara" autocomplete="off" value="${esc(cas.pq)}"><div class="chips" id="cas-pchips">${casPickList(c)}</div></div>
      </details>
      <div id="cas-list">${casinoList(c)}</div>`;
  }
  // Sekme ve ☆ tıklamaları: sayfanın tamamı yeniden çizilmez
  function casinoClick(e) {
    const t = e.target.closest ? e.target.closest('[data-cas-tab], [data-game], [data-cas-more], [data-prov-fav], [data-prov-pick]') : null;
    if (!t) return;
    const c = casinoData(state.data); if (!c) return;
    if (t.dataset.casMore) { cas.shown += 100; casinoRefresh(); return; }
    if (t.dataset.provPick) {
      cas.provider = cas.provider === t.dataset.provPick ? '' : t.dataset.provPick; cas.shown = 50;
      $('cas-prov').innerHTML = casProviders(c); $('cas-quick').innerHTML = casQuick(c); casinoRefresh(); return;
    }
    if (t.dataset.provFav) {
      // Listedeki düğme yerinde kalır; favoriler bir sonraki açılışta başa geçer
      const name = t.dataset.provFav; const on = !isFavProv(name);
      prefs.providers = on ? [...prefs.providers, name] : prefs.providers.filter((x) => x !== name);
      savePrefs();
      t.setAttribute('aria-pressed', on); t.firstElementChild.textContent = on ? '★' : '☆';
      $('view').querySelector('[data-cas]').dataset.cas = casKey(c);
      $('cas-pn').textContent = prefs.providers.length;
      const before = cas.provider;
      $('cas-prov').innerHTML = casProviders(c); $('cas-quick').innerHTML = casQuick(c);
      if (before === FAV_PROV) casinoRefresh();
      return;
    }
    if (t.dataset.casTab) { cas.tab = t.dataset.casTab; cas.shown = 50; $('cas-prov').innerHTML = casProviders(c); $('cas-quick').innerHTML = casQuick(c); }
    else {
      const id = t.dataset.game; const on = !prefs.games.includes(id);
      prefs.games = on ? [...prefs.games, id] : prefs.games.filter((x) => x !== id);
      savePrefs();
      $('view').querySelector('[data-cas]').dataset.cas = casKey(c);
      if (cas.tab !== 'fav') {
        const label = on ? 'Favorilerden çıkar' : 'Favorilere ekle';
        t.setAttribute('aria-pressed', on); t.textContent = on ? '★' : '☆'; t.title = label; t.setAttribute('aria-label', label);
        $('cas-tabs').innerHTML = casTabs(c); return;
      }
    }
    $('cas-tabs').innerHTML = casTabs(c); casinoRefresh();
  }

  const PAGE = {
    casino: casinoHtml,
    ana(d) {
      const all = allMatches();
      const live = d.matches.live.filter(isFoot).sort((a, b) => rank(b) - rank(a));
      const mine = all.filter((m) => sportOn(m.sport) && (isFav(m) || isFollowed(m))).sort((a, b) => (a.status === 'post') - (b.status === 'post') || ts(a) - ts(b));
      const soonAll = upcomingFoot(d).filter((m) => !m.minor && m.status === 'pre' && ts(m) > Date.now());
      const others = [...d.matches.live, ...d.matches.upcoming].filter((m) => !m.minor && !isFoot(m) && sportOn(m.sport));
      const otherLive = others.filter((m) => m.status === 'live').length;

      let h = hero(d);
      if (LIVE_OK && !prefs.notify) h += '<div class="notibar"><span>🔔 Gol olunca bildirim al</span><button class="btn" type="button" data-bell>Aç</button></div>';
      h += dailyBlock(d);
      if (live.length) h += `<div><h2><span class="ldot" aria-hidden="true"></span>Canlı <a href="#canli">Tümü</a></h2>${live.slice(0, 8).map((m) => row(m)).join('')}</div>`;
      h += `<div><h2>Favorilerim <a href="#tercihler">Düzenle</a></h2>${mine.length ? mine.slice(0, 8).map((m) => row(m, { detail: true, countdownOn: true })).join('')
        : '<p class="hint">Favori yok. ☆ ile ekle.</p>'}</div>`;
      // Sıradaki maçlar burada yalnızca başlık: tıklayınca Maçlar sayfasına gider
      h += `<a class="teaser" href="#maclar"><span><b>Sıradaki Maçlar</b>${soonAll.length ? `${soonAll.length} futbol maçı · 7 gün` : 'Fikstür ve saatler'}</span><i aria-hidden="true">→</i></a>`;
      // UEFA kartı: sıradaki UEFA maçı (önce Türk takımı); tıklayınca Maçlar'da UEFA sekmesi açılır
      const uAll = [...soonAll.filter((m) => m.uefa), ...(d.matches.uefaNext || []).filter((m) => m.status === 'pre')].sort((a, b) => ts(a) - ts(b));
      const uPick = uAll.find((m) => m.turkish) || uAll[0];
      if (uPick) h += `<a class="teaser" href="#maclar" data-tab="maclar:uefa"><span><b>🇪🇺 UEFA</b>Sıradaki: ${esc(dmLong.format(new Date(uPick.start)))} · ${esc(uPick.home.name)} – ${esc(uPick.away.name)} <small>(${esc(uPick.competition)})</small></span><i aria-hidden="true">→</i></a>`;
      // Gündem burada yalnızca başlık: tıklayınca Gündem sayfasına gider
      const nN = allNews(d).length;
      h += `<a class="teaser" href="#haberler"><span><b>Gündem</b>${nN ? `${nN} güncel haber · tüm sporlar` : 'Haberler ve öne çıkan maçlar'}</span><i aria-hidden="true">→</i></a>`;
      if (others.length) h += `<a class="teaser" href="#diger"><span><b>Diğer Sporlar</b>Bugün ${others.length} karşılaşma${otherLive ? `, ${otherLive} canlı` : ''}</span><i aria-hidden="true">→</i></a>`;
      return h;
    },
    // Canlı: şu an oynanan maçlar (futbol önce, sonra seçili diğer branşlar)
    canli(d) {
      const foot = d.matches.live.filter(isFoot);
      const other = d.matches.live.filter((m) => !isFoot(m) && sportOn(m.sport));
      const t = foot.length > 1 ? tabs('canli', leagueKeys(foot)) : '';
      const pick = foot.length > 1 ? state.tab.canli || 'all' : 'all';
      const items = pick === 'all' ? [...foot] : foot.filter(byTab(pick));
      const bell = LIVE_OK && !prefs.notify ? '<div class="notibar"><span>🔔 Gol olunca bildirim al</span><button class="btn" type="button" data-bell>Aç</button></div>' : '';
      const soon = d.matches.upcoming.filter((m) => isFoot(m) && !m.minor && m.status === 'pre' && ts(m) > Date.now()).sort((a, b) => ts(a) - ts(b)).slice(0, 5);
      return `<div><h1><span class="ldot" aria-hidden="true"></span>Canlı</h1>${t}</div>${bell}
        <div>${items.length ? grouped(items, 'live', { detail: true }) : `<p class="hint">${foot.length ? 'Bu seçimde canlı maç yok.' : 'Şu an canlı futbol maçı yok.'}</p>`}</div>
        ${other.length ? `<div><h2>Diğer sporlar</h2>${grouped(other, 'o-live', { detail: true })}</div>` : ''}
        ${!foot.length && soon.length ? `<div><h2>Sıradaki</h2>${soon.map((m) => row(m, { countdownOn: true })).join('')}</div>` : ''}`;
    },
    maclar(d) {
      const all = upcomingFoot(d);
      const uNext = (d.matches.uefaNext || []).filter((m) => m.status === 'pre');
      // Lig sekmeleri önümüzdeki 7 günün tüm liglerini içerir; UEFA sekmesi maç olmasa da sıradaki maç günü için durur
      const t = tabs('maclar', leagueKeys(all, all.some((m) => m.uefa) || uNext.length > 0, d.leagueInfo || []), 'scroll');
      const tb = state.tab.maclar;
      const head = (dt) => `<div class="ph"><h1>Maçlar</h1><span class="ph-n">${all.length} maç · 7 gün · saatler TSİ</span></div>${subnav('maclar')}${fbar([['Gün', dt], ['Lig', t]])}`;
      if (tb === 'uefa') return `<div>${head('')}</div>${uefaView(all.filter((m) => m.uefa), uNext)}`;
      if (tb.startsWith('c:')) {
        // Bir lig seçilince o ligin bütün maçları gün gün gösterilir (gün seçiminden bağımsız)
        const items = all.filter(byTab(tb)).sort((a, b) => ts(a) - ts(b));
        const days = new Map();
        for (const m of items) { if (!days.has(dayKey(m))) days.set(dayKey(m), []); days.get(dayKey(m)).push(m); }
        const today = trYmd(Date.now()); const tom = trYmd(Date.now() + 864e5);
        const dl = (k, m) => (k === today ? 'Bugün' : k === tom ? 'Yarın' : wdDay(new Date(m.start)));
        return `<div>${head('')}</div>
          <div><h2>${esc(tb.slice(2))} <small class="h2-sub">${items.length} maç · 7 gün · <button type="button" class="lnk" data-tab="maclar:all">Tüm ligler</button></small></h2>${items.length ? [...days.entries()].map(([k, ms]) => `<section><h3>${esc(dl(k, ms[0]))}</h3>${ms.map((m) => row(m, {})).join('')}</section>`).join('') : '<p class="hint">Maç yok.</p>'}</div>`;
      }
      const dt = dayTabs(all, true);
      const items = all.filter(byDay).filter(byTab(tb));
      return `<div>${head(dt)}</div>
        <div>${items.length ? grouped(items, 'today', { page: 'maclar' }) : '<p class="hint">Bu gün için seçili sekmede maç yok; başka bir gün seçin.</p>'}</div>`;
    },
    sonuclar(d) {
      // Gün çubuğu: 1 hafta öncesi … Bugün … 1 hafta sonrası. Geçmiş günlerde sonuçlar, ileri günlerde fikstür.
      const m = d.matches;
      const all = [...(m.earlier || []), ...m.results, ...m.live, ...m.upcoming, ...(m.later || [])].filter(isFoot)
        .filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i);
      const today = trYmd(Date.now());
      const lo = trYmd(Date.now() - 7 * 864e5); const hi = trYmd(Date.now() + 7 * 864e5);
      const inRange = all.filter((x) => dayKey(x) >= lo && dayKey(x) <= hi);
      // Maç olmasa da her gün ayrı sekme: 7 gün önce … Bugün … 7 gün sonra (15 gün)
      const keys = [];
      for (let i = -7; i <= 7; i++) {
        const dt = new Date(Date.now() + i * 864e5); const k = trYmd(dt.getTime());
        keys.push([k, i === 0 ? 'Bugün' : i === -1 ? 'Dün' : i === 1 ? 'Yarın' : wdF.format(dt), dmF.format(dt)]);
      }
      // Varsayılan gün: bugün biten maç varsa bugün, yoksa en yakın geçmiş gün
      if (!state.tab.sgun || !keys.some(([k]) => k === state.tab.sgun)) {
        const done = (k) => inRange.some((x) => dayKey(x) === k && x.status === 'post');
        state.tab.sgun = done(today) ? today : ([...keys].reverse().find(([k]) => k < today && done(k)) || [today])[0];
      }
      const dk = tabs('sgun', keys, 'days scroll');
      const sel = state.tab.sgun;
      const list = inRange.filter((x) => dayKey(x) === sel);
      const t = tabs('sonuclar', leagueKeys(list), 'scroll');
      const items = list.filter(byTab(state.tab.sonuclar));
      const kind = sel > today ? 'Fikstür' : sel === today ? 'Bugün' : 'Sonuçlar';
      return `<div><div class="ph"><h1>Sonuçlar</h1><span class="ph-n">1 hafta önce ve sonrası · saatler TSİ</span></div>${fbar([['Gün', dk], ['Lig', t]])}</div>
        <div>${items.length ? grouped(items, `s-${sel}`, { detail: true, page: 'sonuclar', full: state.tab.sonuclar.startsWith('c:') }) : `<p class="hint">${kind === 'Fikstür' ? 'Bu gün için maç yok.' : 'Bu gün için biten maç yok.'}</p>`}</div>`;
    },


    haberler(d) {
      // Tüm branşların haberleri burada; sekmeler: Tümü, Türkiye, ardından haberi olan her açık spor
      const all = allNews(d).filter((n) => sportOn(n.category));
      const keys = [['all', 'Tümü']];
      if (all.some((n) => isTrNews(n))) keys.push(['tr', '🇹🇷 Türkiye']);
      for (const [s, l] of [['football', 'Futbol'], ...Object.entries(OTHER)]) if (all.some((n) => n.category === s)) keys.push([s, `${ICON[s] || ''} ${l}`.trim()]);
      const t = tabs('haberler', keys);
      const tb = state.tab.haberler;
      const items = all.filter((n) => tb === 'all' || (tb === 'tr' ? isTrNews(n) : n.category === tb));
      const top = items.slice(0, 10); const more = items.slice(10);
      const bzf = (m) => sportOn(m.sport) && (tb === 'all' || tb === 'tr' ? true : m.sport === tb) && (tb !== 'tr' || m.turkish);
      const bz = buzzCards(d, bzf, 5);
      return `<div><h1>Gündem</h1>${t}</div>
        ${bz ? `<div><h2>Konuşulan maçlar</h2>${bz}</div>` : ''}
        <div><h2>Haberler</h2>${top.length ? newsList(top) : '<p class="hint">Haber yok.</p>'}</div>
        ${more.length ? `<div><h2>Diğer haberler</h2><ul class="heads">${more.map((n) => `<li>${newsTitle(n)}<span>${esc(n.source)} · ${ago(n.published)}</span></li>`).join('')}</ul></div>` : ''}`;
    },
    diger(d) {
      const vis = (m) => !isFoot(m) && sportOn(m.sport);
      const upcoming = [...d.matches.live, ...d.matches.upcoming].filter(vis);
      const results = d.matches.results.filter(vis);
      // Haberi ya da "veri yok" notu olan branşın da sekmesi olur (ör. maç verisi sınırlı voleybol)
      const extra = new Set(allNews(d).map((n) => n.category));
      const t = tabs('diger', sportKeys([...upcoming, ...results], extra));
      const f = byTab(state.tab.diger);
      const cat = state.tab.diger;
      const news = allNews(d).filter((n) => !isFoot(n) && sportOn(n.category) && (cat === 'all' || cat === 'fav' || n.category === cat)).slice(0, 6);
      const bz = buzzCards(d, (m) => vis(m) && f(m), 3);
      const up = upcoming.filter(f); const rs = results.filter(f);
      return `<div><div class="ph"><h1>Maçlar</h1><span class="ph-n">Diğer sporlar · saatler TSİ</span></div>${subnav('diger')}${t}</div>
        <div><h2>Maçlar</h2>${up.length ? grouped(up, 'o-today', {}) : '<p class="hint">Maç yok.</p>'}</div>
        <div><h2>Sonuçlar</h2>${rs.length ? grouped(rs, 'o-res', { detail: true }) : '<p class="hint">Biten maç yok.</p>'}</div>
        ${bz || news.length ? `<div><h2>Gündem</h2>${bz}${news.length ? newsList(news) : ''}</div>` : ''}`;
    },
    tercihler() {
      const sw = (id, label, on, desc = '') => `<label class="sw"><span>${label}${desc ? `<small>${desc}</small>` : ''}</span><input type="checkbox" data-pref="${id}" ${on ? 'checked' : ''}></label>`;
      const card = (icon, title, body, cls = '') => `<section class="pref${cls}"><h2><span class="pi" aria-hidden="true">${icon}</span>${title}</h2>${body}</section>`;
      const nTxt = `${prefs.teams.length} favori takım, ${prefs.follow.length} ☆ maç`;
      const syncNote = `<p class="pref-note${sync.err ? ' warn' : ''}">${sync.err ? `⚠ ${esc(sync.err)}` : sync.dirty ? 'Gönderiliyor…' : sync.last ? `Son eşitleme ${esc(hm.format(new Date(sync.last)))}` : 'Eşitleniyor…'}</p>`;
      const acct = GATE
        ? `<p class="acct-ok">✓ <b>${esc(sync.label || 'Üye')}</b> olarak giriş yaptın.${SYNC_URL ? ' Favorilerin, ☆ maçların, sporların ve temaların bütün cihazlarında aynı.' : ''}</p>
          ${SYNC_URL ? syncNote : '<p class="pref-note">Cihazlar arası eşitleme henüz kurulmadı; seçimlerin şimdilik bu cihazda saklanıyor.</p>'}
          <div class="acct-btns">${SYNC_URL ? '<button class="btn" type="button" data-sync="now">Şimdi eşitle</button>' : ''}<button class="btn" type="button" data-sync="out">Çıkış</button></div>`
        : !SYNC_URL
        ? `<p class="pref-note">${SITE ? 'Hesap ve cihazlar arası eşitleme yalnızca sitede çalışır: orfegal.github.io/spor-bulteni' : 'Cihazlar arası eşitleme henüz kurulmadı.'}</p>`
        : sync.code
          ? `<p class="acct-ok">✓ <b>${esc(sync.label || 'Üye')}</b> olarak bağlısın. Favorilerin, ☆ maçların, sporların ve temaların bütün cihazlarında aynı.</p>
            ${syncNote}
            <div class="acct-btns"><button class="btn" type="button" data-sync="now">Şimdi eşitle</button><button class="btn" type="button" data-sync="out">Çıkış</button></div>`
          : `<p>Üye kodunu bir kez gir; favorilerin, ☆ maçların, sporların ve temaların bütün cihazlarında aynı olsun.</p>
            <div class="acct-in"><input class="search" id="acct-code" type="text" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="Üye kodu (ör. ABCDE-FGHJK-…)" aria-label="Üye kodu"><button class="btn" type="button" data-sync="in">Giriş</button></div>
            ${sync.err ? `<p class="pref-note warn">⚠ ${esc(sync.err)}</p>` : ''}<p class="pref-note">Kodunu yöneticiden al. Ad, e-posta ya da telefon istenmez.</p>`;
      return `<div><h1>Tercihlerim</h1><p class="pref-lead">${sync.code && SYNC_URL ? 'Seçimlerin hesabına kaydedilir.' : 'Seçimlerin yalnızca bu tarayıcıda saklanır.'}</p></div>
        ${card('👤', 'Hesabım', acct, ' pref-acct')}
        ${card('⭐', 'Favori takımlar', `<p>Favori takımların maçları her yerde önce gelir; bildirim ve özet onlara göre çalışır.</p>
          <input class="search" id="team-q" type="search" placeholder="Takım ara (ör. Galatasaray)" value="${esc(state.teamQuery)}" autocomplete="off">
          <div id="team-chips">${teamChips()}</div>`, ' pref-teams')}
        <div class="pref-grid"><div class="pref-col">
          ${card('🔔', 'Bildirim', `
            ${sw('notify', 'Maç bildirimi', prefs.notify, `15 dk kala hatırlatma, başlama, gol ve bitiş. Site açıkken gelir.${!HAS_N ? ' Bu tarayıcıda yalnızca ekranda çıkar.' : Notification.permission === 'denied' ? ' Tarayıcı izni kapalı; ayarlardan aç.' : ''}`)}
            ${sw('notifyAll', 'Tüm canlı maçlar', prefs.notifyAll, 'Kapalıysa yalnızca favori ve ☆ maçlar.')}`)}
          ${card('🧭', 'İçerik', `
            <p>Yalnızca açık olan sporların maçları, haberleri ve bildirimleri gösterilir. Futbol her zaman açıktır.</p>
            ${sw('turkeyFirst', 'Türkiye maçları önde', prefs.turkeyFirst)}
            <h3 class="pref-sub">Gösterilen sporlar</h3>
            ${Object.entries(OTHER).map(([k, l]) => sw(`sport:${k}`, `${ICON[k] || ''} ${l}`, sportOn(k), k === 'handball' || k === 'baseball' ? 'Varsayılan olarak kapalı.' : '')).join('')}`)}
          </div><div class="pref-col">
          ${card('🎨', 'Görünüm', `<div class="themes" role="radiogroup" aria-label="Tema">${THEMES.map(([id, name, desc]) => `<button class="th" type="button" role="radio" data-theme-set="${id}" aria-checked="${(THEMES.find((x) => x[0] === prefs.themeSel) || THEMES[0])[0] === id}">
            <span class="pv pv-${id}" aria-hidden="true"><i></i><i></i><i></i></span><b>${name}</b><small>${desc}</small></button>`).join('')}</div>`)}
          ${card('↺', 'Sıfırla', `<p>${nTxt}.</p><div class="pref-btns">
            <button class="btn" type="button" data-reset="follow">☆ maçları temizle</button>
            <button class="btn" type="button" data-reset="all">Hepsini sıfırla</button></div>`)}
        </div></div>`;
    },
  };

  // Takım seçimi: seçililer, Türk takımları, diğer ligler kapalı gruplar halinde; aramada düz liste
  const TR_TEAM_RE = /galatasaray|fenerbah|beşiktaş|trabzon|başakşehir|anadolu efes|tofaş|türk telekom|bahçeşehir|karşıyaka|samsunspor|göztepe|kasımpaşa|konyaspor|alanyaspor|antalyaspor|kayserispor|rizespor|eyüpspor|gaziantep|kocaelispor|gençlerbirliği|karagümrük/i;
  function teamChips() {
    const q = state.teamQuery.trim().toLocaleLowerCase('tr');
    const byComp = new Map(); const names = new Map(); const tr = new Map(); const sportOf = new Map();
    for (const m of allMatches()) {
      if (m.kind !== 'versus' || m.sport === 'tennis' || m.sport === 'other' || !sportOn(m.sport)) continue;
      if (!m.minor && !byComp.has(m.competition)) byComp.set(m.competition, { sport: m.sport, teams: new Map() });
      for (const s of [m.home, m.away]) {
        names.set(s.fullName, s.name); if (!sportOf.has(s.fullName)) sportOf.set(s.fullName, m.sport);
        if (m.minor) continue;
        byComp.get(m.competition).teams.set(s.fullName, s.name);
        if ((m.competition === 'Türkiye Süper Lig' || TR_TEAM_RE.test(s.fullName)) && !/\((Kadınlar|Genç|Yedek)\)|U\d\d\b/.test(s.name)) tr.set(s.fullName, s.name);
      }
    }
    // Puan durumundan gelen tam takım listeleri: maçı olmayan yabancı takımlar da seçilebilir
    for (const g of (state.data && state.data.teams) || []) {
      if (!sportOn(g.sport)) continue;
      if (!byComp.has(g.c)) byComp.set(g.c, { sport: g.sport, teams: new Map() });
      for (const full of g.t) {
        if (!names.has(full)) names.set(full, full);
        byComp.get(g.c).teams.set(full, names.get(full)); if (!sportOf.has(full)) sportOf.set(full, g.sport);
        if (/^Türkiye/.test(g.c) && !/1\. Lig/.test(g.c)) tr.set(full, names.get(full));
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
    const comps = [...byComp.entries()].sort((a, b) => (b[1].sport === 'football') - (a[1].sport === 'football') || /^Türkiye/.test(b[0]) - /^Türkiye/.test(a[0]) || a[0].localeCompare(b[0], 'tr'));
    return `${sel}
      ${tr.size ? `<h3 class="pref-sub">🇹🇷 Türk takımları</h3><div class="chips">${sorted(tr).map(([f, n]) => chip(f, n, true)).join('')}</div>` : ''}
      <h3 class="pref-sub">Tüm ligler</h3>
      ${comps.map(([c, g]) => `<details class="acc" data-acc="${esc(c)}"${state.acc.has(c) ? ' open' : ''}><summary><span class="ico" aria-hidden="true">${ICON[g.sport] || '🏅'}</span>${esc(c)}<span class="acc-n">${g.teams.size}</span></summary>
        <div class="chips">${sorted(g.teams).map(([f, n]) => chip(f, n)).join('')}</div></details>`).join('')}`;
  }

  // ================= Çizim ve yönlendirme =================
  function render(focus) {
    if (locked()) {
      document.body.classList.add('locked');
      $('view').innerHTML = gateHtml(); $('updated').textContent = 'Üyelere özel';
      if (focus) { const i = $('gate-code'); if (i && !i.value) i.focus({ preventScroll: true }); }
      return;
    }
    document.body.classList.remove('locked');
    const nav = document.querySelectorAll('#nav a');
    const navPage = state.page === 'diger' ? 'maclar' : state.page; // Diğer Sporlar, Maçlar'ın alt sekmesidir
    nav.forEach((a) => { if (a.dataset.page === navPage) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    moveInd();
    const ln = $('live-n'); if (ln) { const n = state.data ? state.data.matches.live.filter((m) => isFoot(m) || sportOn(m.sport)).length : 0; ln.textContent = n ? String(n) : ''; ln.hidden = !n; }
    const view = $('view');
    // Özelleştir aracı kendi durumunu tutar: yeniden çizilmez, hazır düğüm yerine konur
    if (state.page === 'ozel') {
      if (view.firstElementChild !== window.OzelArac.el) view.replaceChildren(window.OzelArac.el);
      if (focus) window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!state.data && state.page !== 'tercihler') { view.innerHTML = '<p class="muted">Yükleniyor…</p>'; return; }
    // Casino sayfasında arama kutusu yazılırken (canlı skor yenilemesiyle) yeniden çizilmez
    if (!focus && state.page === 'casino') { const c = casinoData(state.data); const el = view.querySelector('[data-cas]'); if (c && el && el.dataset.cas === casKey(c)) return; }
    view.innerHTML = PAGE[state.page](state.data);
    // Başka sayfadan açılan maç: satırına kaydırılır ve kısa süre vurgulanır
    if (state.focusId) {
      const el = view.querySelector(`.row[data-id="${CSS.escape(state.focusId)}"]`);
      if (el) { setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60); el.classList.add('flash'); state.focusId = null; }
    }
    // Kayan gün/lig çubuklarında seçili düğme görünür alana getirilir
    view.querySelectorAll('.fl .tabs [aria-pressed="true"]').forEach((el) => { const bar = el.parentElement; bar.scrollLeft = el.offsetLeft - bar.clientWidth / 2 + el.offsetWidth / 2; });
    if (focus) {
      view.classList.remove('enter'); void view.offsetWidth; view.classList.add('enter');
      clearTimeout(state.enterT); state.enterT = setTimeout(() => view.classList.remove('enter'), 1400);
      view.querySelectorAll('.row, .bz, .news li').forEach((el, i) => el.style.setProperty('--i', String(Math.min(i, 14))));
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
  // Üstteki kayan skor şeridi: canlı ve biten futbol maçları
  function ticker(d) {
    const el = $('ticker');
    const pick = [...d.matches.live.filter((m) => isFoot(m) && !m.minor).sort((a, b) => rank(b) - rank(a)),
      ...d.matches.results.filter((m) => isFoot(m) && !m.minor).sort((a, b) => rank(b) - rank(a))]
      .filter((m) => m.kind === 'versus' && m.home.score != null).slice(0, 16);
    if (!pick.length) { el.textContent = ''; return; }
    const item = (m) => `<span>${m.status === 'live' ? '<span class="tl">CANLI</span> ' : `<span class="tc">${ICON[m.sport] || ''} ${esc(m.competition)}</span>`}${esc(m.home.name)} <b>${esc(m.home.score)} – ${esc(m.away.score)}</b> ${esc(m.away.name)}</span>`;
    const one = pick.map(item).join('');
    el.innerHTML = `<div class="ticker-track"><span class="ticker-set">${one}</span><span class="ticker-set" aria-hidden="true">${one}</span></div>`;
    el.firstChild.style.setProperty('--dur', `${Math.max(30, pick.length * 6)}s`);
  }
  window.addEventListener('resize', moveInd);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(moveInd);

  function route() {
    const p = location.hash.slice(1);
    state.page = PAGES.includes(p) ? p : 'ana';
    render(true); state.focusId = null;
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
      if (!SITE && age > 45 * 60e3) out.push(`Maç listesi güncellendi: ${esc(hm.format(new Date(d.generatedAt)))}. Canlı skorlar anlık.`);
    }
    $('alerts').innerHTML = out.map((t) => `<p class="alert">${t}</p>`).join('');
  }

  // Üstteki yenile düğmesi: yayındaki en son veriyi (skor, fikstür, haber, oran) önbelleksiz indirir.
  // Tek dosyalık anlık görüntü ağa çıkamaz; orada yalnızca verinin saati ve sitenin yolu söylenir.
  function refreshNow() {
    if (!SITE) { load(true); return; }
    const at = state.data ? `${hm.format(new Date(state.data.generatedAt))} verisi gösteriliyor. ` : '';
    toast(`${at}Bu kopya sorgu yapamaz; güncel veri için üstteki site bağlantısını aç.`, 5000, true);
  }
  // Yeni sürüm yayınlandıysa açık kalan sayfa kendini bir kez yeniler (yalnız veri yenilenseydi eski kod çalışmaya devam ederdi).
  // Bir alana yazılırken yenilenmez; aynı sürüm için ikinci kez denenmez.
  function newVersion(ver) {
    const mine = document.documentElement.dataset.ver;
    if (!ver || !mine || ver === mine || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName)) return false;
    try { if (sessionStorage.getItem('sb-ver') === ver) return false; sessionStorage.setItem('sb-ver', ver); } catch { return false; }
    location.reload();
    return true;
  }
  async function load(manual = false) {
    if (state.busy || locked()) return;
    state.busy = true; clearTimeout(state.timer);
    const btn = $('refresh'); btn.classList.add('spin'); btn.disabled = true;
    let wait = 300;
    try {
      let d;
      const url = manual ? `${DATA_URL}?t=${Date.now()}` : DATA_URL; // elle yenilemede ara önbellek de atlanır
      if (GATE) d = await getSealed(url);
      else {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        d = await res.json();
      }
      if (newVersion(d.appVer)) return;
      reapplyLive(d);
      const all = [...d.matches.live, ...d.matches.upcoming, ...d.matches.results];
      state.changed = new Set(state.data ? all.filter((m) => state.prevScores.has(m.id) && state.prevScores.get(m.id) !== scoreKey(m)).map((m) => m.id) : []);
      state.prevScores = new Map(all.map((m) => [m.id, scoreKey(m)]));
      const first = !state.data;
      state.data = d; wait = d.refreshInSec || 300;
      $('updated').textContent = `Güncelleme ${hm.format(new Date(d.generatedAt))}`;
      $('today').textContent = longDate.format(new Date(d.generatedAt));
      render(first); alerts(d, null); ticker(d);
      setTimeout(pollLive, manual ? 0 : 1500);
      if (manual) toast(`Veri ${hm.format(new Date(d.generatedAt))}${d.oddsAt ? ` · oranlar ${hm.format(new Date(d.oddsAt))}` : ''}`, 3500, true);
    } catch (e) {
      if (locked()) return;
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
  const who = (d) => (d.athletesInvolved && d.athletesInvolved[0] ? d.athletesInvolved[0].shortName || d.athletesInvolved[0].displayName : '');
  function facts(c) {
    const goals = (c.details || []).filter((d) => d.scoringPlay && !d.shootout).map((d) => `${who(d)} ${d.clock ? d.clock.displayValue : ''}${d.ownGoal ? ' (k.k.)' : d.penaltyKick ? ' (p)' : ''}`.trim());
    const reds = (c.details || []).filter((d) => d.redCard).map((d) => `${who(d)} ${d.clock ? d.clock.displayValue : ''}`.trim());
    return { goals, reds };
  }
  // Maç notundaki skor satırları (lib/notes.js ile aynı ifadeler)
  const SCORE_LINE = /^(Canlı( \(|:)|Berabere:|Kazanan:|Bitti:|Goller:|Gol yok\.|Kırmızı kart:)/;
  function scoreLines(m) {
    if (m.status !== 'live' && m.status !== 'post') return [];
    const sc = `${m.home.name} ${m.home.score}–${m.away.score} ${m.away.name}`; const h = Number(m.home.score); const a = Number(m.away.score);
    const out = [m.status === 'live' ? `Canlı${liveSt(m) ? ` (${liveSt(m)})` : ''}: ${sc}.` : h === a ? (m.sport === 'football' ? `Berabere: ${sc}.` : `Bitti: ${sc}.`) : `Kazanan: ${h > a ? m.home.name : m.away.name}.`];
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
      if (m.kind !== 'versus' || !sportOn(m.sport)) continue;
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
  // Sunucu yoktur: bildirim, site bir sekmede açıkken gelir; sekme arka planda olsa da çalışır.
  // Android Chrome sayfa içinden bildirim açamaz; bu yüzden yalnızca bildirim gösteren, önbellek tutmayan
  // küçük bir hizmet çalışanı (sw.js) kullanılır. Ekranda her zaman kısa bir uyarı da çıkar.
  const HAS_N = typeof Notification === 'function';
  const canNotify = () => HAS_N && Notification.permission === 'granted';
  let swReg = null;
  async function swReady() {
    if (swReg || SITE || !('serviceWorker' in navigator)) return swReg;
    try { swReg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; } catch { swReg = null; }
    return swReg;
  }
  async function notify(title, body, tag) {
    if (!canNotify()) return;
    const opt = { body, tag, renotify: true, lang: 'tr', vibrate: [180, 80, 180] };
    try { const r = await swReady(); if (r) { await r.showNotification(title, opt); return; } } catch { /* aşağıdaki yola düş */ }
    try { const n = new Notification(title, opt); n.onclick = () => { window.focus(); n.close(); }; } catch { /* yalnızca ekran uyarısı */ }
  }
  function toast(text, ms = 7000, only = false) {
    const box = $('toast'); if (!box) return;
    if (only) box.querySelectorAll('.toast-i.mini').forEach((x) => x.remove());
    const el = document.createElement('div'); el.className = `toast-i${only ? ' mini' : ''}`; el.textContent = text;
    box.appendChild(el); setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, ms);
  }
  const mine = (m) => isFav(m) || isFollowed(m);
  const wants = (m) => sportOn(m.sport) && (mine(m) || (prefs.notify && prefs.notifyAll && isFoot(m)));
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
      await notify('Bildirim açık', prefs.notifyAll ? 'Canlı maçlarda gol, başlama ve bitiş.' : 'Favori ve ☆ maçlarda 15 dk kala, başlama, gol ve bitiş.', 'test');
      if (!prefs.notifyAll && !prefs.teams.length && !prefs.follow.length) toast('Bildirim açık. Maçları ☆ ile takip et.');
    } else toast('İzin verilmedi. Tarayıcı ayarlarından açabilirsin.');
    render(false);
  }
  if (prefs.notify && canNotify()) swReady();

  // Maç hatırlatması: takip edilen (☆) ya da favori takımın maçı başlamadan 15 dk önce bir kez haber verilir
  const REM_KEY = 'sb-remind';
  const reminded = new Set((() => { try { return JSON.parse(localStorage.getItem(REM_KEY)) || []; } catch { return []; } })());
  function remindSoon() {
    if (!LIVE_OK || !state.data) return;
    const now = Date.now(); let dirty = false;
    for (const m of allMatches()) {
      if (m.kind !== 'versus' || m.status !== 'pre' || !sportOn(m.sport) || !mine(m) || reminded.has(m.id)) continue;
      const left = ts(m) - now; if (left <= 0 || left > 15 * 60e3) continue;
      reminded.add(m.id); dirty = true;
      const title = '⏰ Maç yaklaşıyor'; const body = `${m.home.name} – ${m.away.name} · ${hm.format(new Date(m.start))}`;
      logEvent({ t: now, id: m.id, title, body }); toast(`${title}: ${body}`);
      if (prefs.notify) notify(title, `${body}\n${m.competition}`, `${m.id}-r`);
    }
    if (dirty) {
      const ids = new Set(allMatches().map((m) => m.id));
      try { localStorage.setItem(REM_KEY, JSON.stringify([...reminded].filter((x) => ids.has(x)))); } catch { /* depolama kapalı */ }
    }
  }
  if (LIVE_OK) { setInterval(remindSoon, 60e3); setTimeout(remindSoon, 3e3); }

  // ================= Maç ayrıntısı (not açılınca) =================
  // Aralarındaki maçlar, son 5 maç skorları ve ilk 11. İstek yalnızca not açılınca yapılır.
  const details = new Map(); // id → {st: 'loading'|'ok'|'err', lines: [[başlık, metin]]}
  const dmy = (iso) => new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso));
  const RES = { W: 'G', D: 'B', L: 'M' };
  const trN = (s) => String(s || '?').replace(/[A-Za-z]+/g, (w) => ((state.data && state.data.trNames) || {})[w] || w);
  // Sunucudaki lib/sources/espn.js matchStats ile aynı kurallar (canlı sitede maç notu açılınca tazelenir)
  const STAT_ROWS = [['possessionPct', 'Topa sahip olma', 1], ['totalShots', 'Şut'], ['shotsOnTarget', 'İsabetli şut'], ['wonCorners', 'Korner'],
    ['foulsCommitted', 'Faul'], ['yellowCards', 'Sarı kart'], ['redCards', 'Kırmızı kart'], ['offsides', 'Ofsayt'], ['saves', 'Kurtarış']];
  function matchStats(s) {
    const teams = (s.boxscore && s.boxscore.teams) || [];
    const H = teams.find((t) => t.homeAway === 'home'); const A = teams.find((t) => t.homeAway === 'away');
    const val = (t, n) => { const x = t && (t.statistics || []).find((y) => y.name === n); return x ? x.displayValue : null; };
    const stats = [];
    if (H && A) {
      for (const [n, label, pct] of STAT_ROWS) {
        const h = val(H, n); const a = val(A, n);
        if (h == null || a == null || h === '' || a === '') continue;
        stats.push([label, pct ? `%${Math.round(Number(h))}` : h, pct ? `%${Math.round(Number(a))}` : a]);
      }
      const pa = (t) => { const ok = Number(val(t, 'accuratePasses')); const all = Number(val(t, 'totalPasses')); return all > 0 ? `%${Math.round((ok / all) * 100)}` : null; };
      if (pa(H) && pa(A)) stats.push(['Pas isabeti', pa(H), pa(A)]);
    }
    const any = stats.some(([, h, a]) => !/^%?0$/.test(h) || !/^%?0$/.test(a));
    const homeId = H && H.team && String(H.team.id);
    const events = [];
    for (const k of s.keyEvents || []) {
      const ty = (k.type && k.type.type) || '';
      const ic = k.scoringPlay ? (/own/i.test(ty) ? 'kk' : /penalty/i.test(ty) ? 'pen' : 'gol') : /yellow-red|second-yellow/i.test(ty) ? 'sk' : /red/i.test(ty) ? 'kirmizi' : /yellow/i.test(ty) ? 'sari' : '';
      if (!ic || /shootout/i.test(ty)) continue;
      const p = (k.participants || [])[0];
      events.push({ min: (k.clock && k.clock.displayValue) || '', t: ic, side: k.team && String(k.team.id) === homeId ? 'h' : 'a', p: (p && p.athlete && (p.athlete.shortName || p.athlete.displayName)) || '' });
    }
    return { stats: any ? stats : [], events };
  }
  function parseSummary(m, s) {
    const ms = matchStats(s);
    if (ms.stats.length) m.stats = ms.stats;
    if (ms.events.length) m.events = ms.events;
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
    let ls = m.note || [];
    if (dup) ls = ls.filter((x) => !x.startsWith('Son 5 maç:'));
    // Maç akışı gösteriliyorsa goller ve kırmızı kartlar ayrıca yazılmaz
    if (m.events && m.events.length) ls = ls.filter((x) => !/^(Goller:|Kırmızı kart:)/.test(x));
    return ls;
  }
  // Skor ayrıntısı: istatistik tablosu (ev | ölçüt | deplasman, oran çubuğuyla) ve gol/kart akışı
  const EV_IC = { gol: '⚽', pen: '⚽', kk: '⚽', sari: '🟨', sk: '🟨🟥', kirmizi: '🟥' };
  const EV_TX = { pen: ' (penaltı)', kk: ' (kendi kalesine)', sk: ' (ikinci sarı)' };
  function statsHtml(m) {
    if (m.kind !== 'versus') return '';
    let h = '';
    if (m.events && m.events.length) {
      h += `<div class="evs"><div class="evs-h">Maç akışı</div>${m.events.map((e) => `<div class="ev ev-${e.side}"><span class="ev-m">${esc(e.min)}</span><span class="ev-i" aria-hidden="true">${EV_IC[e.t] || ''}</span><span>${e.p ? `${esc(e.p)}${EV_TX[e.t] || ''}` : esc((EV_TX[e.t] || '').trim())} <small>${esc(e.side === 'h' ? m.home.name : m.away.name)}</small></span></div>`).join('')}</div>`;
    }
    if (m.stats && m.stats.length) {
      const num = (x) => Number(String(x).replace('%', '')) || 0;
      h += `<table class="stx"><caption>İstatistik${m.status === 'live' ? ' (maç sürüyor)' : ''}</caption><thead><tr><th>${esc(m.home.name)}</th><th></th><th>${esc(m.away.name)}</th></tr></thead><tbody>${m.stats.map(([k, a, b]) => {
        const x = num(a), y = num(b), t = x + y || 1;
        return `<tr><td class="${x > y ? 'up' : ''}">${esc(a)}</td><td><span class="stx-k">${esc(k)}</span><span class="stx-b"><i style="width:${Math.round((x / t) * 100)}%"></i></span></td><td class="${y > x ? 'up' : ''}">${esc(b)}</td></tr>`;
      }).join('')}</tbody></table>`;
    }
    return h;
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
    // Maçı olmayan lig: sekme değişmez, sıradaki maç tarihi birkaç saniyelik uyarıyla yazılır
    if (t && t.dataset.next !== undefined) {
      const n = t.dataset.next; const dt = n ? new Date(n) : null;
      toast(dt ? `${t.dataset.lname} · Sıradaki maç: ${wdF.format(dt)} ${dmLong.format(dt)} ${hm.format(dt)}` : `${t.dataset.lname} · Sıradaki maç ESPN fikstüründe henüz yok.`, 3500, true);
      return;
    }
    if (t) { const v = t.dataset.tab; const i = v.indexOf(':'); state.tab[v.slice(0, i)] = v.slice(i + 1); render(false); if (t.classList.contains('h3-link')) window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const cpy = e.target.closest('[data-copy]');
    if (cpy) {
      const txt = dailyText(state.data);
      const done = (ok) => { cpy.textContent = ok ? '✓ Kopyalandı' : 'Kopyalanamadı'; setTimeout(() => { cpy.textContent = '📋 Kopyala'; }, 2500); };
      const fallback = () => { const ta = document.createElement('textarea'); ta.value = txt; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; } ta.remove(); done(ok); };
      try { navigator.clipboard.writeText(txt).then(() => done(true), fallback); } catch { fallback(); }
      return;
    }
    const sy = e.target.closest('[data-sync]');
    if (sy) {
      const a = sy.dataset.sync;
      if (a === 'gate') gateLogin(($('gate-code') || {}).value || '');
      else if (a === 'in') syncLogin(($('acct-code') || {}).value || '');
      else if (a === 'out' && GATE) { lockOut(''); toast('Çıkış yapıldı. Tercihlerin bu cihazda kaldı.', 3500, true); }
      else if (a === 'out') syncLogout(); else syncPull();
      return;
    }
    const go = e.target.closest('[data-goto]');
    if (go) { const m = allMatches().find((x) => x.id === go.dataset.goto); if (m) goTo(m); return; }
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
      fb.setAttribute('aria-pressed', on); fb.textContent = on ? '★' : '☆'; fb.title = on ? 'Takibi ve bildirimi kapat' : 'Takip et · bildirim kur';
      fb.classList.remove('pop'); void fb.offsetWidth; fb.classList.add('pop');
      // ☆ = maça bildirim kurmak: bildirim kapalıysa izin istenir (dokunuşla), sonra ne zaman haber verileceği yazılır
      if (on) {
        const msg = '🔔 Bildirim kuruldu: başlamadan 15 dk önce, başlayınca, golde ve bitişte.';
        if (!LIVE_OK) toast(`★ Takibe alındı. Bildirimler canlı sitede gelir: ${SITE_URL.replace('https://', '')}`);
        else if (!prefs.notify || !canNotify()) enableNotify().then(() => { if (canNotify()) toast(msg); });
        else toast(msg);
      }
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
    const sel = e.target.dataset && e.target.dataset.casSel;
    if (sel) { cas[sel] = e.target.value; cas.shown = 50; const c = casinoData(state.data); if (c) $('cas-quick').innerHTML = casQuick(c); casinoRefresh(); return; }
    const p = e.target.dataset && e.target.dataset.pref; if (!p) return;
    if (p === 'notify') {
      if (e.target.checked) enableNotify(); else { prefs.notify = false; savePrefs(); render(false); }
      return;
    }
    if (p.startsWith('sport:')) prefs.sports[p.slice(6)] = e.target.checked; else prefs[p] = e.target.checked;
    savePrefs();
    if (p.startsWith('sport:')) render(false);
  });
  document.addEventListener('toggle', (e) => {
    const k = e.target.dataset && e.target.dataset.acc; if (k == null) return;
    if (e.target.open) state.acc.add(k); else state.acc.delete(k);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'acct-code') syncLogin(e.target.value);
    else if (e.target.id === 'gate-code' && !gate.busy) gateLogin(e.target.value);
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'team-q') { state.teamQuery = e.target.value; $('team-chips').innerHTML = teamChips(); }
    if (e.target.id === 'cas-q') { cas.q = e.target.value; cas.shown = 50; casinoRefresh(); }
    if (e.target.id === 'cas-pq') { cas.pq = e.target.value; const c = casinoData(state.data); if (c) $('cas-pchips').innerHTML = casPickList(c); }
  });
  $('refresh').addEventListener('click', refreshNow);
  document.addEventListener('click', casinoClick);
  window.addEventListener('hashchange', () => { if (!takeGiris()) route(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.data && Date.now() - Date.parse(state.data.generatedAt) > (state.data.refreshInSec || 300) * 1000) load();
    // Başka cihazda yapılan değişiklikler sekmeye dönülünce alınır (en sık dakikada bir)
    if (!document.hidden && sync.code && Date.now() - (sync.last || 0) > 60e3) syncPull();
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
  // Kişisel giriş bağlantısı (…/#giris=KOD ya da …/#giris=KOD/sayfa): kod adres çubuğundan hemen silinir.
  // Site açıkken bağlantı aynı sekmede açılırsa da (hashchange) çalışır.
  function takeGiris() {
    const gm = /^#giris=([0-9A-Za-z-]{16,40})(?:\/([a-z]+))?$/.exec(location.hash);
    if (!gm) return false;
    const page = PAGES.includes(gm[2]) ? gm[2] : '';
    history.replaceState(null, '', `${location.pathname}${location.search}#${GATE ? page || 'ana' : 'tercihler'}`);
    route();
    if (GATE) gateLogin(gm[1], page); else syncLogin(gm[1]);
    return true;
  }
  if (takeGiris()) { if (!GATE) load(); }
  else { route(); load(); syncPull(); }
})();
