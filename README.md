# Günlük Spor Bülteni (MVP)

Türkiye'de ve dünyada ilgi gören karşılaşmaları ve spor haberlerini tek sayfada toplayan hafif bir web uygulaması.
Bütün veriler gerçek kaynaklardan alınır. Sitede dış bağlantı yoktur. Her haberin yanında kaynağı ve saati yazar; veri sağlayıcılar alt bilgide tek satırda anılır.

## Çalıştırma

Gereksinim: Node.js 18 veya üstü. Harici paket yoktur.

```bash
cp .env.example .env      # isteğe bağlı
npm start                 # http://localhost:3000
npm run check             # tüm veri kaynaklarını bir kez sorgular ve durumlarını yazdırır
```

Sunucu bir HTTP proxy arkasındaysa (kurumsal ağ vb.) Node 22.21+ ile `NODE_USE_ENV_PROXY=1 npm start` kullanın.

## Mimari

```
tarayıcı (public/)  ──GET /api/bulletin──▶  server.js  ──▶ lib/bulletin.js (toplama, süzme, sıralama)
                                                          ├─ lib/sources/espn.js        skorlar
                                                          ├─ lib/sources/euroleague.js  EuroLeague / EuroCup
                                                          ├─ lib/sources/thesportsdb.js BSL, voleybol (isteğe bağlı)
                                                          └─ lib/sources/news.js        RSS haberleri
```

- **Backend** (`server.js`): statik dosyaları sunar, `/api/bulletin` ucunda tüm kaynakları paralel çağırır.
  Kaynak başına önbellek: bugünün skorları 45 sn, geçmiş günler 10 dk, EuroLeague 90 sn, RSS 10 dk.
  Kaynak çökerse son başarılı veri **"eski veri"** etiketiyle ve alınma saatiyle gösterilir; hiç veri yoksa arayüz bunu açıkça yazar.
- **API anahtarları** yalnızca sunucu ortam değişkenlerindedir (`.env`); tarayıcıya hiçbir anahtar gönderilmez.
  Mevcut kaynakların çoğu anahtar gerektirmez.
- **Frontend** (`public/`): saf HTML/CSS/JS, ~25 KB. Canlı maç varsa 60 sn'de bir, yoksa 5 dk'da bir otomatik yenilenir
  (sekme arka plandayken durur). Sıkı CSP başlığı uygulanır; dış metinler HTML'e kaçışlanarak yazılır.

## Veri kaynakları

| Alan | Kaynak | Not |
|---|---|---|
| Süper Lig, 1. Lig, UEFA ŞL/AL/KL, Premier League, La Liga, Bundesliga, Serie A, Ligue 1 | ESPN skor uç noktaları (`site.api.espn.com`) | Anahtar gerekmez. Gol dakikaları ve kırmızı kartlar dahil. Canlı ve biten maçlarda maç özetinden (`summary`) istatistik tablosu (topa sahip olma, şut, isabetli şut, korner, faul, kart, ofsayt, kurtarış, pas isabeti) ve gol/kart akışı. Puan durumundaki tüm takımlar favori listesine girer (maçı olmasa da). |
| NBA | ESPN | En skorer oyuncular, turnuva notları |
| ATP / WTA | ESPN | Tekler maçları, set skorları |
| Formula 1 | ESPN | Seanslar ve ilk 3 |
| UFC | ESPN | Ana kartın ilk 3 dövüşü |
| EuroLeague, EuroCup | EuroLeague resmî API (`api-live.euroleague.net`) | Periyot skorları |
| Efeler Ligi (voleybol, erkekler) | TheSportsDB | `THESPORTSDB_KEY` yoksa herkese açık test anahtarıyla yalnızca sıradaki ve son maç; anahtarla tüm maçlar. Sultanlar Ligi için ücretsiz kaynak yok. |
| Hentbol: EHF Şampiyonlar Ligi, EHF Avrupa Ligi | TheSportsDB | Varsayılan olarak kapalı. Ücretsiz veri lig başına yalnızca sıradaki ve son maç. Türkiye Hentbol Süper Ligi için ücretsiz kaynak yok. |
| Beyzbol: MLB | ESPN | Varsayılan olarak kapalı. Sezon arasında Diğer Sporlar'da sıradaki maç tarihi yazar. |
| Basketbol Süper Ligi | TheSportsDB | **Yalnızca `THESPORTSDB_KEY` (premium) tanımlıysa.** Ücretsiz anahtar lig başına 1 maç döndürdüğü için yanıltıcı olur; bu yüzden varsayılan kapalı. |
| Haberler | Anadolu Ajansı Spor RSS, TRT Haber Spor RSS, BBC Sport RSS (genel + futbol) | Yayın tarihi olmayan, 24 saatten eski ya da hiçbir branşa uymayan haberler elenir. Başlık kaynağın sayfasına gider; altında kaynağın RSS'te verdiği kısa giriş cümlesi yer alır (haberin tam metni yayımlanmaz). |

## Sayfalar

Tek dosyalık uygulama, adres çubuğundaki `#` ile sayfa sayfa gezilir (mobilde alt sekme çubuğu):

| Sayfa | İçerik |
|---|---|
| `#ana` Ana Sayfa | Günün özeti, Günün Yorumu, canlı maçlar, favoriler, sıradaki maçlar (geri sayımlı), **Gündem** (konuşulan maçlar + ilk 3 haber), Diğer Sporlar bağlantısı |
| `#canli` Canlı | Şu an oynanan maçlar: futbol (lig sekmeli), altında seçili diğer branşlar; canlı maç yoksa sıradaki 5 maç. Menüde canlı maç sayısı rozeti |
| `#maclar` Maçlar | Önümüzdeki 7 günün futbol maçları; Gün ve Lig sıralı filtre çubuğu; lig seçilince o ligin tüm maçları gün gün; ☆ ile maç takibi |
| `#sonuclar` Sonuçlar | Son 24 saatin futbol sonuçları ve **arşiv** (önceki 7 gün, `docs/arsiv/`, şifreli); maç notunda istatistik ve maç akışı |
| `#haberler` Gündem | Haberlerde en çok konuşulan maçlar ve tüm branşların haberleri (Tümü / Türkiye / branş sekmeleri) |
| `#diger` Diğer Sporlar | Basketbol, voleybol, tenis, motor sporları, hentbol, beyzbol, UFC: canlı/yaklaşan, sonuçlar, gündem ve haberler |
| `#tercihler` Tercihlerim | Favori takımlar (aramalı), Diğer Sporlar'da gösterilecek branşlar, Türkiye önceliği, sıfırlama |

Uygulama futbol odaklıdır; diğer branşlar bilinçli olarak ayrı sayfada ve daha geri planda tutulur.
Dedikodu / söylenti içerikleri (ör. "gossip", "dedikodu") haber akışına alınmaz.

Tercihler yalnızca ziyaretçinin tarayıcısında (`localStorage`) saklanır; sunucuya gönderilmez.

**Gündemdeki Maçlar:** Bir maçın son 24 saatteki haberlerde (AA, TRT, BBC) kaç kez anıldığı sayılır; iki takımın birlikte
geçtiği haber maçla doğrudan ilgili kabul edilir ve 3 kat ağırlık alır. Kartta haber sayısı ve Türkçe **maç notu** gösterilir.
Bu bir anket veya tahmin değil, gerçek haber sayımıdır.

**Maç notları:** Her maç için kaynak verilerinden Türkçe kısa not üretilir (`lib/notes.js`): başlama saati ve stat, puan durumu (sıra/puan),
son 5 maç (G/B/M), biten maçta sonuç, golcüler ve kırmızı kartlar. "Veriye göre" cümlesi yalnızca maç başı puan ortalaması ve son 5 maç
puanının karşılaştırmasıdır; haber metni çevrilmez, yorum uydurulmaz. Maç listelerinde maç adına dokununca not açılır.
**Maç listesi, saat, durum, skor ve oranlar** Norabahis'in (BetConstruct) sunucusundan derleme sırasında alınır
(`lib/sources/betco.js`); sanal/simülasyon maçları elenir. Yukarıdaki tablodaki kaynaklar aynı maça logo, stadyum, golcü ve
puan durumu ekler ve sayfa açıkken canlı skoru yeniler. Bu sunucu tarayıcıdan gelen veri sorgularını bot doğrulaması
istediği için reddeder; bu yüzden yalnız Norabahis'te olan maçların canlı skoru derleme saatine aittir. Sunucuya
ulaşılamazsa bülten ESPN verisiyle ve oransız üretilir.

Puan durumu ESPN'in `standings` uç noktasından gelir (30 dk önbellek).

**Günün Özeti (ana sayfa):** Üç kısa liste: 🔔 Bildirimlerim (favori ve ☆ maçlardan bugün gelen başlama/gol/bitiş uyarıları;
yalnızca bu tarayıcıda, `localStorage`'da, yalnızca bugünün kayıtları), 🇹🇷 Bugün TR maçları (Türk takımlarının bugünkü maçları, futbol önce)
ve ✓ Sonuçlarım (favori ve ☆ maçların son 36 saatteki sonuçları).

**Gün seçimi:** Maçlar sayfasında ve Ana › Sıradaki'de gün düğmeleri var (Bugün, Yarın, Cmt 19 Ara … ve Maçlar'da "Tüm günler").
Futbol maçları bugün dahil 7 gün ileriye kadar alınır (`matches.later`); ESPN tarih aralığı kabul etmediği için lig başına ay sorgusu
(`dates=YYYYMM`, 30 dk önbellek) kullanılır. İleri günlerdeki maçlar da karşılaştırma tablosu ve "veriye göre" notuyla gelir.

**Günün Yorumu özeti:** Kartların üstünde tek paragraf: bugünkü futbol maçı sayısı, önce Türk takımlarının maçları (saat/durum/skor,
lig ve "veriye göre" sonucu), sonra öne çıkan diğer maçlar. Yalnızca verideki bilgilerden kurulur; canlı skorla birlikte güncellenir.
Maç kartlarındaki takım karşılaştırması tablo halindedir (sıra, puan, son 5 maç; önde olan ▲).

**📋 Kopyala:** Günün Yorumu başlığındaki düğme özeti ve gösterilen maçları (saat, skor, notlar) WhatsApp/Telegram grubuna yapıştırmaya hazır düz metin olarak panoya kopyalar; metin "Tahmin değildir · 18+" uyarısı ve site adresiyle biter.

**Günün Yorumu (08:00):** Ana sayfada her sabah 08:00'de (TSİ) bir kez hazırlanan ve gün boyu sabit kalan yorum (`lib/daily.js`).
O günün tüm futbol maçları için maç notlarından yorum saklanır; GitHub Actions her yayında bir önceki `docs/data.bin` içindeki yorumu
korur, 08:00'den sonraki ilk yayında yenisini üretir. Tarayıcıda önce ziyaretçinin favori takımlarının ve ☆ ile takip ettiği maçlar
gösterilir; favori yoksa "Türkiye'de günün en çok ilgi gören maçları" (ilk 6) gelir. İlgi puanı = maç önceliği (Türk takımı/Süper Lig,
ligin önemi) + Türkçe haberlerde anılma sayısı × 6. **Bahis oynanma verisi değildir**; bu veri için güvenilir, erişilebilir bir kaynak
bağlanmadı. 08:00'den önce yorum yerine geri sayım görünür.

**Temalar:** Tercihlerim sayfasının en altından 5 tema seçilir: Altın Gece (varsayılan: antrasit zemin, altın gradyan
butonlar ve altın kenar parıltıları, yüzen alt menü), Gece Maçı, Lacivert Arena, Kırmızı Derbi ve Gündüz (açık renk). Renkler `styles.css` içindeki CSS değişkenleridir; tema `<html data-theme>` ile uygulanır ve seçim
tarayıcıda saklanır. Giriş bölümü her temada koyu kalır.

**Saat:** Sayfanın en üstünde Türkiye saatini gösteren dijital saat (SS:DD:ss) vardır. Son güncelleme saati alt bilgidedir.

**Canlı skor:** Maç listesi (`data.bin`, şifreli) GitHub Actions'ta derlenir. Canlı (ya da başlama saati son 4 saat içinde geçmiş) maç varken
tarayıcı skorları 15 saniyede bir doğrudan kaynaktan çeker: futbol, NBA ve tenis için ESPN, EuroLeague/EuroCup için EuroLeague API
(ikisi de tarayıcı isteklerine izin verir; anahtar gerekmez). Skor, dakika, set, goller, durum (başladı/bitti; EuroLeague'de skor maç bitince), liste ve kayan şerit
güncellenir; alt bilgide "Canlı skor SS:DD" yazar. Yeni veri daha eski skor getirirse tarayıcıdaki canlı skor korunur.
Liste 45 dakikadan eskiyse sayfanın üstünde "Maç listesi SS:DD'de güncellendi. Canlı skorlar anlık." uyarısı çıkar.

**Maç ayrıntısı:** Futbol maçında nota dokununca ESPN'den aralarındaki son maçlar, iki takımın skorlu son 5 maçı, açıklandıysa ilk 11
(maçtan yaklaşık 1 saat önce) gösterilir. Bahis oranı gösterilmez.

**Bildirim:** Ana sayfadaki "🔔 Gol olunca bildirim al → Aç" düğmesi ya da Tercihlerim > Bildirim ile açılır. Gol (golü atan takım ve
oyuncuyla), başlama ve bitişte tarayıcı bildirimi gelir; ekranda da kısa uyarı çıkar. Varsayılan olarak favori ve ☆ ile takip edilen
maçlar içindir; "Tüm canlı maçlar" açılırsa bütün canlı futbol maçları için gelir. Site bir sekmede açık olduğu sürece sekme arka
planda olsa da çalışır (tarayıcılar arka plandaki sekmeleri yavaşlatabilir; bildirim birkaç saniye ile bir dakika arası gecikebilir).
Android Chrome'da bildirim için yalnızca bildirim gösteren küçük bir hizmet çalışanı (`sw.js`) kaydedilir: önbellek tutmaz,
istek yakalamaz, uygulama kurulumu sağlamaz. Site kapalıyken bildirim gelmez (bunun için sunucu gerekir). iPhone Safari site
bildirimini desteklemez; orada uyarı yalnızca ekranda çıkar.

**Canlı:** Canlı maçlar ayrı bir kategoridedir (menüde "Canlı", canlı maç sayısı kırmızı rozetle). Maçlar sayfası yalnızca yaklaşan maçları gösterir.

**Paylaşım önizlemesi:** WhatsApp, Telegram ve sosyal ağlarda bağlantı paylaşılınca başlık, açıklama ve `og.png` görseli görünür.

**Haber metinleri:** Telif nedeniyle haber özetleri yayımlanmaz; yalnızca başlık, kaynak adı ve saat gösterilir.
Özetler yalnızca derleme sırasında maç eşleştirme ve puanlamada kullanılır, veri dosyasına yazılmaz.

**Dil:** Arayüzde açıklama cümlesi yoktur; başlıklar ve maç notları kısadır (ör. "Son 5 maç: A 2G 2B 1M", "Veriye göre: denk maç."). Haber özetleri yalnızca Gündem sayfasında gösterilir. Gündem ve haberler tek kategoridedir.

**Görünüm:** Lig adları ülkesiyle birlikte Türkçe yazılır (ör. "İngiltere Premier Lig", "İtalya Serie A") ve branş ikonuyla
(⚽ 🏀 🎾 🏎️ 🥊) gösterilir. Takımlar kısaltma yerine tam adlarıyla yazılır (ör. "Crystal Palace"). Sayfalarda yalnızca Türkçe haberler
yer alır; İngilizce kaynaklar (BBC Sport) yalnızca gündem sayımında kullanılır.

**Tasarım:** "gece maçı" teması: koyu çim yeşili zemin, tebeşir beyazı saha çizgileri, canlı için kırmızı, takip için sarı vurgu.
Başlık, skor ve sayılarda dar yazı tipi Barlow Condensed; metin, not ve menülerde okunaklı Inter kullanılır. İkisi de siteyle birlikte sunulur
(`public/fonts`, SIL Open Font License 1.1), dışarıdan yüklenmez, bu yüzden CSP gevşetilmez.

**Efektler (kalıcı):**
- Ana sayfada CSS ile çizilmiş saha (orta çizgi, orta yuvarlak, ceza sahası) ve üzerinden geçen ışık süzmesi.
- 0'dan sayan tabela sayaçları.
- Üst bantta kayan skor şeridi (canlı ve biten maçlar; fareyle üzerine gelince durur).
- Menüde aktif sayfanın altında kayan sarı çizgi.
- Canlı maç satırında akan kırmızı ışık ve parlayan skor kutusu.
- Skor değiştiğinde tabela gibi dönme.
- Gündem kartlarında üzerine gelince yükselme ve sıra numarasının yanması; dolan, parlayan gündem çubukları.
- Sayfa geçişinde satırların sırayla belirmesi; takip yıldızında "pop".

Efektler yalnızca ziyaretçinin cihazında "hareketi azalt" erişilebilirlik ayarı açıksa devre dışı kalır.

## Bölümler ve kurallar

- **Bugünün Maçları:** canlı maçlar ve şu andan ertesi gün 08:00'e (TSİ) kadar başlayacak maçlar (gece NBA maçları dahil).
- **Sonuçlar:** dün 12:00'den (TSİ) bu yana tamamlanan maçlar; her kartta "Dün/Bugün" ve saat yazar.
- **Günün Öne Çıkanları:** son 24 saatteki haberlerden kural tabanlı puanlamayla en fazla 8 haber
  (en az 15 puan; futboldan en fazla 5; dünya gündemini kaçırmamak için uluslararası kaynaklara 2 yer).
  Aynı gelişmeyi işleyen haberler tekilleştirilir, diğer kaynaklar "Ayrıca" olarak listelenir.
- **Önceliklendirme** (`lib/priority.js`): Süper Lig ve Türk takımlarının uluslararası maçları → UEFA turnuvaları ve büyük
  Avrupa ligleri → NBA / EuroLeague → diğerleri. Maçlar lig gruplarında, grupların en önemli maçına göre sıralanır.
- Hiç maç veya haber olmayan kategoriler gösterilmez. Hiçbir skor, maç veya haber uydurulmaz.

## Bilinen sınırlar

- ESPN uç noktaları herkese açıktır ancak resmî olarak belgelenmemiştir; yapı değişirse ilgili kaynak "ulaşılamadı" olarak görünür.
- EuroLeague açık API'si maç sırasında skor vermez; yalnızca başladığını ve bitince sonucu verir. Kart maç sürerken "Başladı · skor maç sonunda" der.
- MotoGP, WRC ve boks fikstürü için ücretsiz ve güvenilir bir skor kaynağı bağlı değildir; bunlar yalnızca haberlerde yer alır
  ve "Veri kaynakları" bölümünde açıkça listelenir.
- ESPN'in Türkiye 1. Lig akışı test sırasında boş döndü; kapsamı sınırlı olabilir.
- Öne çıkanlar seçimi anahtar kelime ve yenilik puanına dayanır, editoryal bir seçim değildir. BBC haberleri İngilizce gösterilir (EN etiketi).
- Basketbol Süper Ligi, Efeler Ligi ve EHF hentbol için ücretsiz ve eksiksiz bir kaynak yoktur: TheSportsDB'nin herkese açık test
  anahtarı lig başına yalnızca sıradaki ve son maçı döndürür (BSL bu durumda hiç gösterilmez). Depo ayarlarında
  (Settings → Secrets and variables → Actions) `THESPORTSDB_KEY` gizli değişkeni tanımlanırsa tam fikstür kendiliğinden eklenir.
  Sultanlar Ligi ve Türkiye Hentbol Süper Ligi için ücretsiz kaynak yoktur.
- Skor ayrıntısı (istatistik, maç akışı) ESPN'in belgelenmemiş `summary` uç noktasından gelir; sözleşmeli bir kaynak değildir.
- Canlı maçlarda dakika gösterilmez (anlık görüntüde bayatladığı için); yalnızca "CANLI" ve dakika dışı durumlar (set, uzun not) yazılır.
- Sonuç arşivi bu özelliğin eklendiği günden itibaren birikir; daha eski günler yoktur. 60 günden eski arşiv dosyaları silinir.
- TheSportsDB adaptörü premium anahtarla test edilmemiştir.

## GitHub Pages ile yayın (sunucusuz)

`.github/workflows/pages.yml` 15 dakikada bir (saat başı yoğunluğundan kaçmak için :07, :22, :37, :52'de) `node scripts/build-site.js` çalıştırır.
GitHub zamanlanmış işleri garanti etmez; yoğun saatlerde saatlerce gecikebilir. Bu yüzden canlı skorlar listeye değil, tarayıcının 15 saniyelik
isteğine dayanır. İş gerçek veriyi çekip `docs/` klasörüne
statik siteyi (şifreli `data.bin` ve `arsiv/` dahil) üretir, **duman testinden** (`node scripts/smoke.js docs`: her sayfa başsız
Chrome'da açılır, boş/hatalı sayfa varsa yayın durur) geçirir ve main dalına gönderir. Gerekli ayarlar: depo **Public** olmalı ve
Settings → Pages → Source = **Deploy from a branch**, Branch = **main**, Folder = **/docs**.

## Yayına alma

Herhangi bir Node.js barındırma hizmetinde (VPS, Render, Railway, Fly.io vb.) `npm start` ile çalışır; `PORT` ortam değişkeni desteklenir.
Ters proxy (nginx vb.) arkasında `/api/bulletin` için ek önbellek gerekmez; sunucu kaynak isteklerini zaten sınırlar.

## Üyelere özel erişim

Site yalnızca üye koduyla açılır. Kodsuz açılışta yalnızca giriş ekranı görünür; veri dosyası hiç istenmez.

- **Neden şifreleme:** GitHub Pages ve bu depo herkese açıktır; ekranı gizlemek tek başına yetmez, çünkü
  veri dosyası doğrudan adresinden okunabilir. Bu yüzden `data.bin` ve `arsiv/*.bin` AES-256-GCM ile şifreli
  yayınlanır (`lib/kilit.js`). Şifresiz veri hiçbir durumda yayınlanmaz.
- **Anahtarlar:** Veri anahtarı GitHub secret'ı `DATA_KEY`'de ve yöneticinin `uye-kodlari.txt` dosyasında
  (`VERI_ANAHTARI` satırı) durur. `public/uyeler.json` her üye için bu anahtarı, o üyenin koduyla şifrelenmiş
  hâlde tutar; kod olmadan hiçbir kayıt açılamaz. Kodlar 100 bit rastgeledir (tahmin edilemez).
- **Tarayıcı:** Kod bir kez girilir (ya da kişisel `…/#giris=KOD` bağlantısı açılır, isteğe bağlı
  `…/#giris=KOD/maclar` gibi sayfa da verilebilir). Çözülen anahtar yalnızca o tarayıcıda saklanır. Anahtar
  yenilenince geçerli kodlar kendiliğinden geçer; iptal edilen kod kilit ekranına düşer.
- **Yönetim** (`uye-kodlari.txt` gerekir):
  - Yeni üye: `node worker/uyeler.js ekle 3`
  - Kod iptali: `node worker/uyeler.js iptal "Üye 05"` (veri anahtarı da yenilenir: önce GitHub'daki
    `DATA_KEY` secret'ını yeni değerle güncelle, sonra değişiklikleri gönder)
  - Değişen `public/uyeler.json` ve `worker/migrations/` depoya gönderilir.
- **Sınırlar:** Kodu ve anahtarı bilen bir üye veriyi başkasına aktarabilir; bunu teknik olarak engellemek
  mümkün değildir, iptal yalnızca sonraki yayınları kapatır. Depo geçmişinde bu değişiklikten önceki şifresiz
  `data.json` sürümleri durur (geçmiş günlerin kamuya açık maç verisi). Eski tarayıcılar (iOS 16.4 öncesi gibi)
  şifreli veriyi açamaz; giriş ekranında güncelleme uyarısı çıkar.

## Özelleştir: tek adımda yeniden yazma (Cloudflare sitesi)

`cloudflare/worker.js` içindeki `POST /api/yaz`, metni Workers AI ile 3 farklı biçimde yazdırır.
Yalnızca geçerli üye kodu (`Authorization: Bearer <kod>`) kabul edilir; sayfada API anahtarı yoktur.
Sınırlar: metin en fazla 2000 karakter, üye başına dakikada 6 istek, Cloudflare'in günlük ücretsiz
kotası (10.000 neuron). Metin ve sonuç kaydedilmez. GitHub Pages'te uç olmadığı için orada
kopyala-yapıştır yolu kalır. `worker.js` veya `wrangler.jsonc` değişirse Worker yeniden yayınlanmalıdır.

## Cihazlar arası eşitleme (isteğe bağlı)

Tercihler (favori takımlar, takip edilen maçlar, sporlar, tema, bildirim ayarı) aynı üye koduyla
tüm cihazlarda aynı kalır. Kişisel veri tutulmaz: sunucuda yalnızca kodun SHA-256 özeti,
"Üye NN" etiketi ve tercih JSON'u durur.

- Sunucu: `worker/` (Cloudflare Worker + D1). Uçlar: `GET /api/me`, `PUT /api/prefs`
  (`Authorization: Bearer <kod>`), yalnızca `orfegal.github.io` kaynağına CORS izni.
- Kurulum: Cloudflare hesabı + API anahtarı (Workers Scripts: Edit, D1: Edit), GitHub
  secret'ları `CLOUDFLARE_API_TOKEN` ve `CLOUDFLARE_ACCOUNT_ID`. Ardından **Senkron sunucusu**
  iş akışı veritabanını kurar, Worker'ı yayınlar ve adresi `worker/url.txt`'ye yazar; site
  bir sonraki derlemede bu adresi kullanmaya başlar. Secret yoksa iş akışı yalnızca uyarı verir.
- Çakışma kuralı: son yazan kazanır; ilk girişte yerel ve sunucudaki takımlar birleştirilir.
- Claude artifact anlık görüntüsünde kapı ve eşitleme kapalıdır (yalnızca sahibine açık, dış sunucuya erişemez).
