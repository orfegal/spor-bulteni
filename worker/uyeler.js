'use strict';
// Üye kodu yönetimi (yöneticinin bilgisayarında çalışır).
//   node worker/uyeler.js ekle 3        → 3 yeni üye kodu üretir
//   node worker/uyeler.js iptal "Üye 05" → o üyenin kodunu ve tercih kaydını siler
// Her işlem worker/migrations/ altına yeni bir SQL dosyası yazar; depoya gönderilince
// "Senkron sunucusu" iş akışı veritabanına uygular. Kodların kendisi yalnızca uye-kodlari.txt'de
// (depoya girmez) durur; depoya yalnızca SHA-256 özetleri girer.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const migDir = path.join(__dirname, 'migrations');
const listFile = path.join(root, 'uye-kodlari.txt');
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
function labels() {
  try { return fs.readFileSync(listFile, 'utf8').split('\n').map((l) => l.split('\t')[0]).filter((l) => /^Üye \d+$/.test(l)); } catch { return []; }
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'ekle') {
  const n = Math.max(1, Math.min(50, Number(arg) || 1));
  let last = labels().map((l) => Number(l.slice(4))).reduce((a, b) => Math.max(a, b), 0);
  const rows = []; const lines = [];
  for (let i = 0; i < n; i++) {
    const label = `Üye ${String(++last).padStart(2, '0')}`; const code = newCode();
    rows.push(`  (${sqlStr(hash(code))}, ${sqlStr(label)}, ${Date.now()})`);
    lines.push(`${label}\t${code}\t${SITE}#giris=${code}`);
  }
  const f = nextMigration('uye_ekle');
  fs.writeFileSync(f, `-- ${n} yeni üye (yalnızca kod özetleri)\nINSERT OR IGNORE INTO users (code_hash, label, created_at) VALUES\n${rows.join(',\n')};\n`);
  fs.appendFileSync(listFile, `${lines.join('\n')}\n`, { mode: 0o600 });
  console.log(`${n} kod üretildi → uye-kodlari.txt\nVeritabanı değişikliği: ${path.relative(root, f)} (depoya gönderince uygulanır)`);
} else if (cmd === 'iptal' && arg) {
  const f = nextMigration('uye_iptal');
  fs.writeFileSync(f, `-- ${arg} kodu iptal\nDELETE FROM prefs WHERE user_id IN (SELECT id FROM users WHERE label = ${sqlStr(arg)});\nDELETE FROM users WHERE label = ${sqlStr(arg)};\n`);
  console.log(`${arg} iptal edilecek: ${path.relative(root, f)} (depoya gönderince uygulanır). Yeni kod için: node worker/uyeler.js ekle 1`);
} else {
  console.log('Kullanım:\n  node worker/uyeler.js ekle <sayı>\n  node worker/uyeler.js iptal "Üye 05"');
}
