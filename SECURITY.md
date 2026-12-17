# Güvenlik

Bu site **statik** bir sitedir: sunucu, veritabanı, kullanıcı hesabı, form veya API anahtarı yoktur.
Saldırı yüzeyi bu yüzden çok küçüktür. Alınan önlemler:

| Risk | Önlem |
|---|---|
| Betik enjeksiyonu (XSS) | Haber ve skor metinleri HTML'e yazılmadan önce kaçışlanır; sitede dış bağlantı yoktur. ESPN ve EuroLeague API'sinden tarayıcıda alınan canlı skor ve maç ayrıntıları da yalnızca düz metin olarak, kaçışlanarak yazılır. Sıkı içerik güvenlik politikası (CSP) yalnızca sitenin kendi betik ve stil dosyalarına izin verir; dışarıya yalnızca `site.api.espn.com` ve `api-live.euroleague.net` adreslerine okuma isteği yapılabilir; satır içi betik/stil, harici betik, `eval`, eklenti ve form gönderimi engellenir. |
| Tıklama tuzağı (clickjacking) | Site başka bir sayfanın içine gömülürse içerik gösterilmez. Tek istisna `widget.html`'dir: yalnızca saat, özet ve maç listesi gösterir; form, hesap, ayar ya da düğmeyle tetiklenen işlem içermez, bu yüzden çerçevelenmesi risk taşımaz. |
| Bağlantı üzerinden sekme ele geçirme / kimlik avı | Sitede dış bağlantı yoktur; yönlendiren bilgisi yine de sınırlıdır (`strict-origin-when-cross-origin`). |
| Gizli bilgi sızıntısı | Kodda veya sitede API anahtarı yoktur. İsteğe bağlı TheSportsDB anahtarı yalnızca GitHub Actions gizli değişkeninde (`THESPORTSDB_KEY`) tutulur ve siteye yazılmaz. |
| Ziyaretçi verisi | Tercihler yalnızca ziyaretçinin kendi tarayıcısında (`localStorage`) tutulur; hiçbir yere gönderilmez. Çerez ve izleme kodu yoktur. ESPN ve EuroLeague'e giden canlı skor isteklerinde çerez ve yönlendiren bilgisi gönderilmez (`credentials: 'omit'`, `no-referrer`); istekte ziyaretçinin tercihleri yer almaz. Bildirimler tarayıcının kendi izniyle ve yalnızca cihazda gösterilir; izin yalnızca ziyaretçi düğmeye dokununca istenir. Bildirim için kaydedilen `sw.js` yalnızca bildirim gösterir: `fetch` olayı dinlemez, önbellek tutmaz, dışarıya istek yapmaz. |
| Şifrelenmemiş bağlantı | GitHub Pages HTTPS'i zorunlu kılar; CSP `upgrade-insecure-requests` içerir. |
| İş akışının kötüye kullanılması | GitHub Actions varsayılan yetkisi sıfırdır; her iş yalnızca gerekenini alır (yayın için `pages`, veri güncellemesi için `contents`). Dependabot eylem sürümlerini haftalık denetler. |
| Hizmet dışı bırakma (DDoS) | Site GitHub'ın CDN'inden sunulur; trafik saldırılarını GitHub karşılar. Veri 15 dakikada bir GitHub Actions'ta derlenir; yalnızca canlı maç varken tarayıcı 15 saniyede bir, yalnızca o maçların lig skor tablosunu (ESPN) ya da tek maç kaydını (EuroLeague) okur. |

Hesap tarafında önerilenler (depo sahibi yapmalıdır): GitHub hesabında **iki adımlı doğrulama** açık olmalı;
Settings → Branches altında `main` için **dal koruması** tanımlanabilir (Actions botunun gönderimine izin verilerek).
