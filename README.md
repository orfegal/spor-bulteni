# Günlük Spor Bülteni (MVP)

Türkiye'de ve dünyada ilgi gören karşılaşmaları ve spor haberlerini tek sayfada toplayan hafif bir web uygulaması.
Bütün veriler gerçek kaynaklardan alınır; her kart ve her haber kendi kaynağına bağlantı verir.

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
| Süper Lig, 1. Lig, UEFA ŞL/AL/KL, Premier League, La Liga, Bundesliga, Serie A, Ligue 1 | ESPN skor uç noktaları (`site.api.espn.com`) | Anahtar gerekmez. Gol dakikaları ve kırmızı kartlar dahil. |
| NBA | ESPN | En skorer oyuncular, turnuva notları |
| ATP / WTA | ESPN | Tekler maçları, set skorları |
| Formula 1 | ESPN | Seanslar ve ilk 3 |
| UFC | ESPN | Ana kartın ilk 3 dövüşü |
| EuroLeague, EuroCup | EuroLeague resmî API (`api-live.euroleague.net`) | Periyot skorları |
| Basketbol Süper Ligi, Türkiye voleybol ligi | TheSportsDB | **Yalnızca `THESPORTSDB_KEY` (premium) tanımlıysa.** Ücretsiz anahtar lig başına 1 maç döndürdüğü için yanıltıcı olur; bu yüzden varsayılan kapalı. |
| Haberler | Anadolu Ajansı Spor RSS, TRT Haber Spor RSS, BBC Sport RSS (genel + futbol) | Yayın tarihi olmayan veya 24 saatten eski haberler elenir. |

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
- EuroLeague açık API'si canlı skoru gecikmeli verebilir; skor gelmemişse kart "Başladı · skor bekleniyor" der.
- MotoGP, WRC ve boks fikstürü için ücretsiz ve güvenilir bir skor kaynağı bağlı değildir; bunlar yalnızca haberlerde yer alır
  ve "Veri kaynakları" bölümünde açıkça listelenir.
- ESPN'in Türkiye 1. Lig akışı test sırasında boş döndü; kapsamı sınırlı olabilir.
- Öne çıkanlar seçimi anahtar kelime ve yenilik puanına dayanır, editoryal bir seçim değildir. BBC haberleri İngilizce gösterilir (EN etiketi).
- TheSportsDB adaptörü premium anahtarla test edilmemiştir.

## Yayına alma

Herhangi bir Node.js barındırma hizmetinde (VPS, Render, Railway, Fly.io vb.) `npm start` ile çalışır; `PORT` ortam değişkeni desteklenir.
Ters proxy (nginx vb.) arkasında `/api/bulletin` için ek önbellek gerekmez; sunucu kaynak isteklerini zaten sınırlar.
