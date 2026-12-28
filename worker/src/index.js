// Spor Bülteni senkron sunucusu (Cloudflare Worker + D1)
// Her üyenin tercihleri (favori takımlar, ☆ maçlar, sporlar, tema) cihazlar arasında taşınır.
// Giriş: üyeye verilen davet kodu. Kod sunucuda saklanmaz, yalnızca SHA-256 özeti tutulur.
// Kişisel veri tutulmaz: yalnızca "Üye 03" gibi bir etiket ve tercih kaydı.

const ORIGINS = new Set(['https://orfegal.github.io']);
const DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/; // yerel deneme
const MAX_BODY = 16 * 1024;

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
// Kod büyük/küçük harf ve tire fark etmeksizin kabul edilir
export const normCode = (c) => String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
export async function codeHash(code) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(normCode(code)))); }

function corsHeaders(req) {
  const o = req.headers.get('Origin') || '';
  const h = { Vary: 'Origin' };
  if (ORIGINS.has(o) || DEV_ORIGIN.test(o)) {
    h['Access-Control-Allow-Origin'] = o;
    h['Access-Control-Allow-Methods'] = 'GET, PUT, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}
const json = (req, status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...corsHeaders(req) },
});

// Yalnızca bilinen alanlar, sınırlı boyutta saklanır (cihaza özgü bildirim izni senkronlanmaz)
const SPORTS = ['basketball', 'volleyball', 'tennis', 'motorsport', 'handball', 'baseball', 'other'];
const strList = (a, max, len) => (Array.isArray(a) ? [...new Set(a.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= len))].slice(0, max) : []);
export function cleanPrefs(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  const out = { teams: strList(p.teams, 200, 80), follow: strList(p.follow, 400, 60), games: strList(p.games, 500, 20), providers: strList(p.providers, 200, 60), sports: {} };
  if (p.sports && typeof p.sports === 'object') for (const s of SPORTS) if (typeof p.sports[s] === 'boolean') out.sports[s] = p.sports[s];
  if (typeof p.turkeyFirst === 'boolean') out.turkeyFirst = p.turkeyFirst;
  if (typeof p.notifyAll === 'boolean') out.notifyAll = p.notifyAll;
  if (typeof p.themeSel === 'string' && /^[a-z]{1,20}$/.test(p.themeSel)) out.themeSel = p.themeSel;
  return out;
}

async function member(req, env) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('Authorization') || '');
  if (!m || normCode(m[1]).length < 16) return null;
  return env.DB.prepare('SELECT id, label FROM users WHERE code_hash = ?').bind(await codeHash(m[1])).first();
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
    if (url.pathname === '/' || url.pathname === '/api/health') return json(req, 200, { ok: true });

    if (url.pathname === '/api/me' && req.method === 'GET') {
      const u = await member(req, env);
      if (!u) return json(req, 401, { error: 'Kod geçersiz' });
      const row = await env.DB.prepare('SELECT data, updated_at FROM prefs WHERE user_id = ?').bind(u.id).first();
      return json(req, 200, { label: u.label, prefs: row ? JSON.parse(row.data) : null, updatedAt: row ? row.updated_at : 0 });
    }

    if (url.pathname === '/api/prefs' && req.method === 'PUT') {
      const u = await member(req, env);
      if (!u) return json(req, 401, { error: 'Kod geçersiz' });
      const raw = await req.text();
      if (raw.length > MAX_BODY) return json(req, 413, { error: 'Kayıt çok büyük' });
      let body; try { body = JSON.parse(raw); } catch { return json(req, 400, { error: 'Geçersiz veri' }); }
      const prefs = cleanPrefs(body && body.prefs);
      if (!prefs) return json(req, 400, { error: 'Geçersiz veri' });
      const now = Date.now();
      await env.DB.prepare('INSERT INTO prefs (user_id, data, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(user_id) DO UPDATE SET data = ?2, updated_at = ?3')
        .bind(u.id, JSON.stringify(prefs), now).run();
      return json(req, 200, { updatedAt: now });
    }

    return json(req, 404, { error: 'Bulunamadı' });
  },
};
