// Cloudflare yayını. Sayfa ve veri dosyaları GitHub deposundaki güncel docs/ klasöründen okunur
// (her gönderimde yeniden yayın gerekmez); GitHub'a ulaşılamazsa yayınla birlikte yüklenen kopya verilir.
const RAW = 'https://raw.githubusercontent.com/orfegal/spor-bulteni/main/docs';
const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8', bin: 'application/octet-stream',
};

export default {
  async fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405 });
    const { pathname } = new URL(request.url);
    const path = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
    const type = TYPES[path.split('.').pop()];
    if (type && /^\/[\w./-]+$/.test(path) && !path.includes('..')) {
      try {
        const res = await fetch(RAW + path, { cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 60, '300-599': 0 } } });
        if (res.ok) {
          return new Response(res.body, {
            headers: {
              'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
              'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Kaynak': 'github',
            },
          });
        }
      } catch { /* aşağıdaki yedek kopya */ }
    }
    return env.ASSETS.fetch(request);
  },
};
