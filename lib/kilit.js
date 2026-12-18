'use strict';
// Üyelere özel yayın: sitedeki veri dosyaları (data.bin, arsiv/*.bin) AES-256-GCM ile şifrelenir.
// Veri anahtarı (DATA_KEY) yalnızca GitHub secret'ında ve yöneticinin uye-kodlari.txt dosyasında durur.
// Her üye için anahtar, üye kodundan türetilen ayrı bir anahtarla sarılıp uyeler.json'a yazılır;
// tarayıcı kodu girince kendi kaydını açar, veri anahtarını alır ve veriyi çözer. Kod olmadan veri okunamaz.
// Biçim (tarayıcıdaki public/app.js ile aynı olmalı):
//   kimlik  = hex(SHA-256("sb-id:"  + KOD)).slice(0, 16)   KOD: büyük harf, yalnızca harf/rakam
//   sarma   = SHA-256("sb-kek:" + KOD)                      (kodlar 100 bit rastgele olduğu için yavaş türetme gerekmez)
//   şifreli = iv(12 bayt) || şifreli metin || etiket(16 bayt)
//   veri    = şifreli(gzip(JSON))
const crypto = require('crypto');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const LIST_FILE = path.join(ROOT, 'uye-kodlari.txt');
const KEYS_FILE = path.join(ROOT, 'public', 'uyeler.json');
const KEY_LINE = 'VERI_ANAHTARI';

const norm = (c) => String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const sha = (s) => crypto.createHash('sha256').update(s).digest();
const idFor = (code) => sha(`sb-id:${norm(code)}`).toString('hex').slice(0, 16);
const kekFor = (code) => sha(`sb-kek:${norm(code)}`);

function enc(key, buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, c.update(buf), c.final(), c.getAuthTag()]);
}
function dec(key, buf) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(buf.length - 16));
  return Buffer.concat([d.update(buf.subarray(12, buf.length - 16)), d.final()]);
}
const seal = (key, obj) => enc(key, zlib.gzipSync(JSON.stringify(obj), { level: 9 }));
const open = (key, buf) => JSON.parse(zlib.gunzipSync(dec(key, buf)).toString('utf8'));
const wrapFor = (key, code, label) => enc(kekFor(code), Buffer.from(JSON.stringify({ k: key.toString('base64'), l: label }))).toString('base64');

function parseKey(s) {
  const b = Buffer.from(String(s || '').trim(), 'base64');
  return b.length === 32 ? b : null;
}
// Önce ortam değişkeni (GitHub Actions), yoksa yöneticinin yerel dosyası
function loadKey() {
  if (process.env.DATA_KEY) {
    const k = parseKey(process.env.DATA_KEY);
    if (!k) throw new Error('DATA_KEY geçersiz: 32 baytlık base64 değer olmalı');
    return k;
  }
  try {
    const line = fs.readFileSync(LIST_FILE, 'utf8').split('\n').find((l) => l.startsWith(`${KEY_LINE}\t`));
    return line ? parseKey(line.split('\t')[1]) : null;
  } catch { return null; }
}
// uye-kodlari.txt → [{label, code}]
function readMembers() {
  try {
    return fs.readFileSync(LIST_FILE, 'utf8').split('\n').map((l) => l.split('\t'))
      .filter((p) => /^Üye \d+$/.test(p[0]) && p[1]).map((p) => ({ label: p[0], code: p[1] }));
  } catch { return []; }
}
function writeKeys(key, members) {
  const k = {};
  for (const m of members) k[idFor(m.code)] = wrapFor(key, m.code, m.label);
  fs.writeFileSync(KEYS_FILE, `${JSON.stringify({ v: 1, k })}\n`);
}

module.exports = { norm, idFor, kekFor, enc, dec, seal, open, wrapFor, loadKey, parseKey, readMembers, writeKeys, LIST_FILE, KEYS_FILE, KEY_LINE };
