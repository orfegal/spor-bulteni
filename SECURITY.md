# Güvenlik

Bu site **statik** bir sitedir: sunucu, veritabanı, kullanıcı hesabı, form veya API anahtarı yoktur.
Saldırı yüzeyi bu yüzden çok küçüktür. Alınan önlemler:

| Risk | Önlem |
|---|---|
| Betik enjeksiyonu (XSS) | Haber ve skor metinleri HTML'e yazılmadan önce kaçışlanır; sitede dış bağlantı yoktur. Sıkı içerik güvenlik politikası (CSP) yalnızca sitenin kendi betik ve stil dosyalarına izin verir; satır içi betik/stil, harici betik, `eval`, eklenti ve form gönderimi engellenir. |
| Tıklama tuzağı (clickjacking) | Site başka bir sayfanın içine gömülürse içerik gösterilmez. Tek istisna `widget.html`'dir: yalnızca saat, özet ve maç listesi gösterir; form, hesap, ayar ya da düğmeyle tetiklenen işlem içermez, bu yüzden çerçevelenmesi risk taşımaz. |
| Bağlantı üzerinden sekme ele geçirme / kimlik avı | Sitede dış bağlantı yoktur; yönlendiren bilgisi yine de sınırlıdır (`strict-origin-when-cross-origin`). |
| Gizli bilgi sızıntısı | Kodda veya sitede API anahtarı yoktur. İsteğe bağlı TheSportsDB anahtarı yalnızca sunucu ortam değişkeninde tutulur. |
| Ziyaretçi verisi | Tercihler yalnızca ziyaretçinin kendi tarayıcısında (`localStorage`) tutulur; hiçbir yere gönderilmez. Çerez ve izleme kodu yoktur. |
| Şifrelenmemiş bağlantı | GitHub Pages HTTPS'i zorunlu kılar; CSP `upgrade-insecure-requests` içerir. |
| İş akışının kötüye kullanılması | GitHub Actions varsayılan yetkisi sıfırdır; her iş yalnızca gerekenini alır (yayın için `pages`, veri güncellemesi için `contents`). Dependabot eylem sürümlerini haftalık denetler. |
| Hizmet dışı bırakma (DDoS) | Site GitHub'ın CDN'inden sunulur; trafik saldırılarını GitHub karşılar. Veri kaynaklarına ziyaretçi tarayıcısından değil, 30 dakikada bir GitHub Actions'tan gidilir. |

Hesap tarafında önerilenler (depo sahibi yapmalıdır): GitHub hesabında **iki adımlı doğrulama** açık olmalı;
Settings → Branches altında `main` için **dal koruması** tanımlanabilir (Actions botunun gönderimine izin verilerek).
