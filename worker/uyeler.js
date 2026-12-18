'use strict';
// Üye kodu yönetimi (yöneticinin bilgisayarında çalışır; uye-kodlari.txt gerekir).
//   node worker/uyeler.js anahtar        → veri anahtarını kurar (yoksa üretir) ve public/uyeler.json'u yazar
//   node worker/uyeler.js ekle 3         → 3 yeni üye kodu üretir
//   node worker/uyeler.js iptal "Üye 05" → kodu iptal eder ve veri anahtarını yeniler
// Kodların kendisi yalnızca uye-kodlari.txt'de durur (depoya girmez). Depoya giden:
//   public/uyeler.json            her üye için koduyla sarılmış veri anahtarı (kod olmadan açılamaz)
//   worker/migrations/NNNN_*.sql  eşitleme sunucusu için kodların SHA-256 özetleri
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { loadKey, readMembers, writeKeys, LIST_FILE, KEY_LINE } = require('../lib/kilit');

const root = path.join(__dirname, '..');
const migDir = path.join(__dirname, 'migrations');
const SITE = 'https://orfegal.github.io/spor-bulteni/';
const ALPHA = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // karışan karakterler (0/O, 1/I) yok; 20 karakter = 100 bit

function newCode() {
  const b = crypto.randomBytes(20);
  return [...b].map((x) => ALPHA[x & 31]).join('').replace(/(.{5})(?=.)/g, '$1-');
}
const hash = (code) => crypto.createHash('sha256').update(code.replace(/-/g, '')).digest('hex');
const sqlStr = (s) => `'${String(s).replace(/'/g, "''")}'`;
function nextMigration(slug) {
  const n = fs.readdirSync(migDir).filter((f) => /^\d{4}_/.test(f)).map((f) => Number(f.slice(0, 4))).reduce((a, b) => Math.max(a, b), 0) + 1;
  return path.join(migDir, `${String(n).padStart(4, '0')}_${slug}.sql`);
}
const readList = () => fs.readFileSync(LIST_FILE, 'utf8');
const writeList = (s) => { fs.writeFileSync(LIST_FILE, s, { mode: 0o600 }); fs.chmodSync(LIST_FILE, 0o600); };
// Veri anahtarını dosyaya yazar (varsa satırı değiştirir, yoksa üye satırlarının önüne ekler)
function setKey(key) {
  const line = `${KEY_LINE}\t${key.toString('base64')}\tGitHub secret: DATA_KEY`;
  const lines = readList().split('\n');
  const i = lines.findIndex((l) => l.startsWith(`${KEY_LINE}\t`));
  if (i >= 0) lines[i] = line;
  else { const j = lines.findIndex((l) => /^Üye \d+\t/.test(l)); lines.splice(j < 0 ? lines.length : j, 0, line, ''); }
  writeList(lines.join('\n'));
}
const SECRET_NOTE = 'GitHub > depo > Settings > Secrets and variables > Actions > DATA_KEY değerini uye-kodlari.txt\'deki VERI_ANAHTARI satırındaki değerle güncelle (yoksa site güncellenmez).';

if (!fs.existsSync(LIST_FILE)) { console.error('uye-kodlari.txt bulunamadı (depo kökünde olmalı).'); process.exit(1); }
const [cmd, arg] = process.argv.slice(2);
if (cmd === 'anahtar') {
  let key = loadKey();
  if (!key) { key = crypto.randomBytes(32); setKey(key); console.log('Yeni veri anahtarı üretildi.'); console.log(SECRET_NOTE); }
  writeKeys(key, readMembers());
  console.log(`public/uyeler.json yazıldı (${readMembers().length} üye).`);
} else if (cmd === 'ekle') {
  const key = loadKey(); if (!key) { console.error('Önce: node worker/uyeler.js anahtar'); process.exit(1); }
  const n = Math.max(1, Math.min(50, Number(arg) || 1));
  let last = readList().split('\n').map((l) => /^Üye (\d+)\t/.exec(l)).filter(Boolean).map((m) => Number(m[1])).reduce((a, b) => Math.max(a, b), 0);
  const rows = []; const lines = [];
  for (let i = 0; i < n; i++) {
    const label = `Üye ${String(++last).padStart(2, '0')}`; const code = newCode();
    rows.push(`  (${sqlStr(hash(code))}, ${sqlStr(label)}, ${Date.now()})`);
    lines.push(`${label}\t${code}\t${SITE}#giris=${code}`);
  }
  const f = nextMigration('uye_ekle');
  fs.writeFileSync(f, `-- ${n} yeni üye (yalnızca kod özetleri)\nINSERT OR IGNORE INTO users (code_hash, label, created_at) VALUES\n${rows.join(',\n')};\n`);
  writeList(`${readList().replace(/\n*$/, '\n')}${lines.join('\n')}\n`);
  writeKeys(key, readMembers());
  console.log(`${n} kod üretildi → uye-kodlari.txt\nDepoya gönderilecek: public/uyeler.json, ${path.relative(root, f)}`);
} else if (cmd === 'iptal' && /^Üye \d+$/.test(arg || '')) {
  const lines = readList().split('\n');
  if (!lines.some((l) => l.startsWith(`${arg}\t`))) { console.error(`${arg} listede yok.`); process.exit(1); }
  writeList(lines.map((l) => (l.startsWith(`${arg}\t`) ? `# ${arg} iptal edildi: ${new Date().toISOString().slice(0, 10)}` : l)).join('\n'));
  // Anahtar yenilenir: iptal edilen kişi eski anahtarı saklamış olsa bile yeni veriyi çözemez
  const key = crypto.randomBytes(32); setKey(key); writeKeys(key, readMembers());
  const f = nextMigration('uye_iptal');
  fs.writeFileSync(f, `-- ${arg} kodu iptal\nDELETE FROM prefs WHERE user_id IN (SELECT id FROM users WHERE label = ${sqlStr(arg)});\nDELETE FROM users WHERE label = ${sqlStr(arg)};\n`);
  console.log(`${arg} iptal edildi; veri anahtarı yenilendi. Diğer üyeler otomatik geçer.\nDepoya gönderilecek: public/uyeler.json, ${path.relative(root, f)}\n${SECRET_NOTE}`);
} else {
  console.log('Kullanım:\n  node worker/uyeler.js anahtar\n  node worker/uyeler.js ekle <sayı>\n  node worker/uyeler.js iptal "Üye 05"');
}
