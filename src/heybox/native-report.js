// 小黑盒 App 上报数据加密（data_report 的 data/key/sid）本地实现。
// 参考：https://github.com/cc96063123-lgtm/Loon-Plugins/blob/main/插件/heybox_sign.js
const crypto = require("crypto");

function randBytes(n) {
  return new Uint8Array(crypto.randomBytes(n));
}
function bytesToHex(b) {
  var s = "";
  for (var i = 0; i < b.length; i++) s += ("0" + b[i].toString(16)).slice(-2);
  return s;
}
function uuidv4() {
  var a = randBytes(16);
  a[6] = (a[6] & 15) | 64;
  a[8] = (a[8] & 63) | 128;
  var h = bytesToHex(a);
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
}
function bytesToBase64(bytes) {
  return Buffer.from(bytes).toString("base64");
}
function base64ToBytes(s) {
  var clean = s.replace(/\s/g, "");
  while (clean.length % 4) clean += "=";
  return new Uint8Array(Buffer.from(clean, "base64"));
}
function androidBase64(bytes) {
  var s = bytesToBase64(bytes);
  return (s.match(/.{1,76}/g) || []).join("\n") + "\n";
}

// ---- MD5 ----
var MD5_SHIFT = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
var MD5_K = [];
(function () {
  for (var i = 0; i < 64; i++) MD5_K.push(Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0);
})();
function md5Hex(text) {
  var input = new TextEncoder().encode(text), n = input.length;
  var total = ((n + 9 + 63) >> 6) << 6;
  var data = new Uint8Array(total);
  data.set(input);
  data[n] = 128;
  var bits = BigInt(n) * BigInt(8);
  for (var i = 0; i < 8; i++) data[total - 8 + i] = Number((bits >> BigInt(i * 8)) & BigInt(255));
  var a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (var off = 0; off < total; off += 64) {
    var a = a0, b = b0, c = c0, d = d0;
    var M = [];
    for (var j = 0; j < 16; j++) {
      M.push((data[off + j * 4] | (data[off + j * 4 + 1] << 8) | (data[off + j * 4 + 2] << 16) | (data[off + j * 4 + 3] << 24)) >>> 0);
    }
    for (var k = 0; k < 64; k++) {
      var F, g;
      if (k < 16) { F = (b & c) | (~b & d); g = k; }
      else if (k < 32) { F = (d & b) | (~d & c); g = (5 * k + 1) % 16; }
      else if (k < 48) { F = b ^ c ^ d; g = (3 * k + 5) % 16; }
      else { F = c ^ (b | ~d); g = (7 * k) % 16; }
      var x = (a + F + MD5_K[k] + M[g]) | 0;
      var sh = MD5_SHIFT[k];
      var rot = (x << sh) | (x >>> (32 - sh));
      a = d; d = c; c = b; b = (b + rot) | 0;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
  }
  return [a0, b0, c0, d0].map(function (x) {
    return [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, (x >>> 24) & 255].map(function (v) {
      return ("0" + v.toString(16)).slice(-2);
    }).join("");
  }).join("");
}

// ---- CRC32（反射多项式）----
function crc32Ref(bytes, polynomial) {
  var crc = 0xffffffff;
  for (var i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (var bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? polynomial : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// ---- 未压缩的 gzip 块（store）----
function gzipStore(bytes) {
  if (bytes.length > 65535) throw new Error("上报内容过长");
  var n = bytes.length;
  var out = new Uint8Array(10 + 5 + n + 8);
  out.set([31, 139, 8, 0, 0, 0, 0, 0, 0, 255], 0);
  out[10] = 1;
  out[11] = n & 255;
  out[12] = (n >>> 8) & 255;
  var inv = (~n) & 65535;
  out[13] = inv & 255;
  out[14] = inv >>> 8;
  out.set(bytes, 15);
  var crc = crc32Ref(bytes, 0xedb88320);
  var p = 15 + n;
  for (var i = 0; i < 4; i++) out[p + i] = (crc >>> (8 * i)) & 255;
  var size = n >>> 0;
  for (var j = 0; j < 4; j++) out[p + 4 + j] = (size >>> (8 * j)) & 255;
  return out;
}

// ---- AES-128-CBC（纯 JS）----
var AES_SBOX = (function () {
  function xtime(a) { return ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; }
  function mul(a, b) {
    var p = 0;
    for (var i = 0; i < 8; i++) {
      if (b & 1) p ^= a;
      a = xtime(a);
      b >>= 1;
    }
    return p;
  }
  function rotl(v, n) { return ((v << n) | (v >> (8 - n))) & 0xff; }
  function inv(a) {
    if (!a) return 0;
    var r = 1;
    for (var i = 0; i < 254; i++) r = mul(r, a);
    return r;
  }
  var sbox = [];
  for (var x = 0; x < 256; x++) {
    var s = inv(x);
    sbox.push((s ^ rotl(s, 1) ^ rotl(s, 2) ^ rotl(s, 3) ^ rotl(s, 4) ^ 0x63) & 0xff);
  }
  return sbox;
})();
var AES_RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

function aesExpandKey(key) {
  var w = new Uint8Array(176);
  w.set(key, 0);
  for (var i = 16; i < 176; i += 4) {
    var t0 = w[i - 4], t1 = w[i - 3], t2 = w[i - 2], t3 = w[i - 1];
    if (i % 16 === 0) {
      var tmp = t0;
      t0 = AES_SBOX[t1] ^ AES_RCON[i / 16 - 1];
      t1 = AES_SBOX[t2];
      t2 = AES_SBOX[t3];
      t3 = AES_SBOX[tmp];
    }
    w[i] = w[i - 16] ^ t0;
    w[i + 1] = w[i - 15] ^ t1;
    w[i + 2] = w[i - 14] ^ t2;
    w[i + 3] = w[i - 13] ^ t3;
  }
  return w;
}
function gfMul(a, b) {
  var p = 0;
  for (var i = 0; i < 8; i++) {
    if (b & 1) p ^= a;
    var hi = a & 0x80;
    a = (a << 1) & 0xff;
    if (hi) a ^= 0x1b;
    b >>= 1;
  }
  return p;
}
function aesEncryptBlock(input, rk) {
  var s = new Uint8Array(16);
  s.set(input);
  for (var i = 0; i < 16; i++) s[i] ^= rk[i];
  for (var round = 1; round <= 10; round++) {
    for (var j = 0; j < 16; j++) s[j] = AES_SBOX[s[j]];
    var t;
    t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
    t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
    if (round !== 10) {
      for (var c = 0; c < 4; c++) {
        var i0 = 4 * c;
        var a0 = s[i0], a1 = s[i0 + 1], a2 = s[i0 + 2], a3 = s[i0 + 3];
        s[i0] = gfMul(a0, 2) ^ gfMul(a1, 3) ^ a2 ^ a3;
        s[i0 + 1] = a0 ^ gfMul(a1, 2) ^ gfMul(a2, 3) ^ a3;
        s[i0 + 2] = a0 ^ a1 ^ gfMul(a2, 2) ^ gfMul(a3, 3);
        s[i0 + 3] = gfMul(a0, 3) ^ a1 ^ a2 ^ gfMul(a3, 2);
      }
    }
    for (var k = 0; k < 16; k++) s[k] ^= rk[round * 16 + k];
  }
  return s;
}
function aesCbcEncrypt(keyBytes, ivBytes, data) {
  var rk = aesExpandKey(keyBytes);
  var pad = 16 - (data.length % 16);
  var total = data.length + pad;
  var out = new Uint8Array(total);
  var prev = new Uint8Array(ivBytes);
  var block = new Uint8Array(16);
  for (var off = 0; off < total; off += 16) {
    for (var j = 0; j < 16; j++) {
      var v = (off + j < data.length) ? data[off + j] : pad;
      block[j] = v ^ prev[j];
    }
    var enc = aesEncryptBlock(block, rk);
    out.set(enc, off);
    prev = enc;
  }
  return out;
}

// ---- RSA PKCS#1 v1.5 ----
var RSA_N_B64URL = "2YI1cAIik42eeZxvpluq900lOBArzWKgzCEv24Qo9kGh-RiPymW9kwafggb1I_UixZ5iUNJMx8x6BmQkPPFXrwn3xeyXjxhfXJikKqLZX0ym1eKMVeYi8-yUhum_1YOwF7a06JTbVrGvB4gdLSNGApWGkJTl5uFMS3ksUMEhRE8";
function bytesToBigInt(b) {
  var x = BigInt(0);
  for (var i = 0; i < b.length; i++) x = (x << BigInt(8)) | BigInt(b[i]);
  return x;
}
function bigIntToBytes(x, n) {
  var a = new Uint8Array(n);
  for (var i = n - 1; i >= 0; i--) {
    a[i] = Number(x & BigInt(255));
    x >>= BigInt(8);
  }
  return a;
}
function modPow(b, e, m) {
  var r = BigInt(1);
  b = b % m;
  while (e > BigInt(0)) {
    if (e & BigInt(1)) r = (r * b) % m;
    b = (b * b) % m;
    e >>= BigInt(1);
  }
  return r;
}
function rsaPkcs1Encrypt(message) {
  var modulusBytes = base64ToBytes(RSA_N_B64URL.replace(/-/g, "+").replace(/_/g, "/"));
  var k = modulusBytes.length;
  var ps = new Uint8Array(k - message.length - 3);
  var i = 0;
  while (i < ps.length) {
    var z = randBytes(Math.min(64, ps.length - i));
    for (var j = 0; j < z.length && i < ps.length; j++) if (z[j]) ps[i++] = z[j];
  }
  var em = new Uint8Array(k);
  em[0] = 0;
  em[1] = 2;
  em.set(ps, 2);
  em[2 + ps.length] = 0;
  em.set(message, 3 + ps.length);
  var m = bytesToBigInt(modulusBytes);
  var c = modPow(bytesToBigInt(em), BigInt(65537), m);
  return bigIntToBytes(c, k);
}

function encryptReport(events, time) {
  var keyBytes = randBytes(8);
  var aesKey = bytesToHex(keyBytes); // 16 ascii chars
  var payload = gzipStore(new TextEncoder().encode(JSON.stringify({ events: events })));
  var encrypted = aesCbcEncrypt(new TextEncoder().encode(aesKey), new TextEncoder().encode("abcdefghijklmnop"), payload);
  var data = androidBase64(encrypted);
  var key = androidBase64(rsaPkcs1Encrypt(new TextEncoder().encode(aesKey)));
  return { data: data, key: key, sid: md5Hex(key + time) + md5Hex(data), time: time };
}

// 按 App 的 data_report 格式加密任意 JSON 文本（textPayload 已经是完整 JSON）
function encryptPayload(textPayload, time) {
  var keyBytes = randBytes(8);
  var aesKey = bytesToHex(keyBytes); // 16 ascii chars
  var payload = gzipStore(new TextEncoder().encode(String(textPayload)));
  var encrypted = aesCbcEncrypt(new TextEncoder().encode(aesKey), new TextEncoder().encode("abcdefghijklmnop"), payload);
  var data = androidBase64(encrypted);
  var key = androidBase64(rsaPkcs1Encrypt(new TextEncoder().encode(aesKey)));
  return { data: data, key: key, sid: md5Hex(key + time) + md5Hex(data), time: time };
}

module.exports = { encryptPayload };
