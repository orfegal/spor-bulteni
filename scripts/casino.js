'use strict';
// Casino RTP listesini (docs/casino.bin) eskidiyse yeniler. Oyun listesi sunucusu GitHub Actions'a yanıt vermediği
// için bu adım derleme dışında, erişebilen bir makinede günde bir çalıştırılır; dosya sonra depoya gönderilir.
const path = require('path');
const { loadKey } = require('../lib/kilit');
const { refreshCatalog } = require('../lib/sources/casino');

const KEY = loadKey();
if (!KEY) { console.error('Veri anahtarı yok'); process.exit(1); }
refreshCatalog(path.join(__dirname, '..', 'docs'), KEY, 22 * 3600e3).then(({ catalog, error }) => {
  if (error) { console.error(`casino listesi yenilenemedi: ${error}`); process.exit(1); }
  console.log(`casino · ${catalog.games.length} oyun · ${catalog.at}`);
});
