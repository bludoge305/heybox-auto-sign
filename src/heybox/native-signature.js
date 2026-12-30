// 小黑盒 App 请求签名（hkey / _rnd / nonce）本地实现。
// 算法逆向自小黑盒 Android 客户端，参考实现：
// https://github.com/cc96063123-lgtm/Loon-Plugins/blob/main/插件/heybox_sign.js
// 该实现只做本地计算，不依赖第三方 hkey 服务。仅用于个人签到。
const crypto = require("crypto");

var U64_MASK = BigInt("0xffffffffffffffff");

function u64From(bytes, off) {
  var v = BigInt(0);
  for (var i = 0; i < 8; i++) {
    v = (v << BigInt(8)) | BigInt(bytes[off + i]);
  }
  return v;
}

function u64To(bytes, off, v) {
  for (var i = 7; i >= 0; i--) {
    bytes[off + i] = Number(v & BigInt(255));
    v = v >> BigInt(8);
  }
}

function ror64(x, bits) {
  return ((x >> BigInt(bits)) | (x << BigInt(64 - bits))) & U64_MASK;
}

// ---------------- SHA-512 核心（标准 / 小黑盒定制） ----------------
var K512_CUSTOM = [
  BigInt("0x428a2f98d728ae22"), BigInt("0x7137449123ef65cd"), BigInt("0xb5c0fbcfec4d3b2f"), BigInt("0xe9b5dba58189dbbc"),
  BigInt("0x3956c25bf348b538"), BigInt("0x59f111f1b605d019"), BigInt("0x923f82a4af194f9b"), BigInt("0xab1c5ed5da6d8118"),
  BigInt("0xd807aa98a3030242"), BigInt("0x12835b0145706fbe"), BigInt("0x243185be4ee4b28c"), BigInt("0x550c7dc3d5ffb4e2"),
  BigInt("0x72be5d74f27b896f"), BigInt("0x80deb1fe3b1696b1"), BigInt("0x9bdc06a725c71235"), BigInt("0xc19bf174cf692694"),
  BigInt("0xe49b69c19ef14ad2"), BigInt("0xefbe4786384f25e3"), BigInt("0xfc19dc68b8cd5b5"), BigInt("0x240ca1cc77ac9c65"),
  BigInt("0x2de92c6f592b0275"), BigInt("0x4a7484aa6ea6e483"), BigInt("0x5cb0a9dcbd41fbd4"), BigInt("0x76f988da831153b5"),
  BigInt("0x983e5152ee66dfab"), BigInt("0xa831c66d2db43210"), BigInt("0xb00327c898fb213f"), BigInt("0xbf597fc7beef0ee4"),
  BigInt("0xc6e00bf33da88fc2"), BigInt("0xd5a79147930aa725"), BigInt("0x6ca6351e003826f"), BigInt("0x142929670a0e6e70"),
  BigInt("0x27b70a8546d22ffc"), BigInt("0x2e1b21385c26c926"), BigInt("0x4d2c6dfc5ac42aed"), BigInt("0x53380d139d95b3df"),
  BigInt("0x650a73548baf63de"), BigInt("0x766a0abb3c77b2a8"), BigInt("0x81c2c92e47edaee6"), BigInt("0x92722c851482353b"),
  BigInt("0xa2bfe8a14cf10364"), BigInt("0xa81a664bbc423001"), BigInt("0xc24b8b70d0f89791"), BigInt("0xc76c51a30654be30"),
  BigInt("0xd192e819d6ef5218"), BigInt("0xd69906245565a910"), BigInt("0xf40e35855771202a"), BigInt("0x106aa07032bbd1b8"),
  BigInt("0x19a4c116b8d2d0c8"), BigInt("0x1e376c085141ab53"), BigInt("0x2748774cdf8eeb99"), BigInt("0x34b0bcb5e19b48a8"),
  BigInt("0x391c0cb3c5c95a63"), BigInt("0x4ed8aa4ae3418acb"), BigInt("0x5b9cca4f7763e373"), BigInt("0x682e6ff3d6b2b8a3"),
  BigInt("0x748f82ee5defb2fc"), BigInt("0x78a5636f43172f60"), BigInt("0x84c87814a1f0ab72"), BigInt("0x8cc702081a6439ec"),
  BigInt("0x7ba0ea2d98160007"), BigInt("0x7eabf2d0c21f964a"), BigInt("0x8dbe8d038b409545"), BigInt("0x90bb1721582e8285"),
  BigInt("0x99a2ad45936d4e61"), BigInt("0x9f86e289fe03e73a"), BigInt("0xa84c4472faa9a82f"), BigInt("0xb3df34fce89e0532"),
  BigInt("0xb99bb8d7b173534f"), BigInt("0xbc76cbab1aea1f9c"), BigInt("0xc226a69a780f3cc3"), BigInt("0xd304f19aa233957d"),
  BigInt("0xde1be20a212129dd"), BigInt("0xe39bb43755141950"), BigInt("0xee84927cea48ddd2"), BigInt("0xf3edd2773c523b67"),
  BigInt("0xfbfdfe53a8d32f2a"), BigInt("0xbee2c7ab77e9e25"), BigInt("0xe90181cf1b09e56"), BigInt("0x25f57204c725bed8"),
];

var K512_STD = [
  BigInt("0x428a2f98d728ae22"), BigInt("0x7137449123ef65cd"), BigInt("0xb5c0fbcfec4d3b2f"), BigInt("0xe9b5dba58189dbbc"),
  BigInt("0x3956c25bf348b538"), BigInt("0x59f111f1b605d019"), BigInt("0x923f82a4af194f9b"), BigInt("0xab1c5ed5da6d8118"),
  BigInt("0xd807aa98a3030242"), BigInt("0x12835b0145706fbe"), BigInt("0x243185be4ee4b28c"), BigInt("0x550c7dc3d5ffb4e2"),
  BigInt("0x72be5d74f27b896f"), BigInt("0x80deb1fe3b1696b1"), BigInt("0x9bdc06a725c71235"), BigInt("0xc19bf174cf692694"),
  BigInt("0xe49b69c19ef14ad2"), BigInt("0xefbe4786384f25e3"), BigInt("0x0fc19dc68b8cd5b5"), BigInt("0x240ca1cc77ac9c65"),
  BigInt("0x2de92c6f592b0275"), BigInt("0x4a7484aa6ea6e483"), BigInt("0x5cb0a9dcbd41fbd4"), BigInt("0x76f988da831153b5"),
  BigInt("0x983e5152ee66dfab"), BigInt("0xa831c66d2db43210"), BigInt("0xb00327c898fb213f"), BigInt("0xbf597fc7beef0ee4"),
  BigInt("0xc6e00bf33da88fc2"), BigInt("0xd5a79147930aa725"), BigInt("0x06ca6351e003826f"), BigInt("0x142929670a0e6e70"),
  BigInt("0x27b70a8546d22ffc"), BigInt("0x2e1b21385c26c926"), BigInt("0x4d2c6dfc5ac42aed"), BigInt("0x53380d139d95b3df"),
  BigInt("0x650a73548baf63de"), BigInt("0x766a0abb3c77b2a8"), BigInt("0x81c2c92e47edaee6"), BigInt("0x92722c851482353b"),
  BigInt("0xa2bfe8a14cf10364"), BigInt("0xa81a664bbc423001"), BigInt("0xc24b8b70d0f89791"), BigInt("0xc76c51a30654be30"),
  BigInt("0xd192e819d6ef5218"), BigInt("0xd69906245565a910"), BigInt("0xf40e35855771202a"), BigInt("0x106aa07032bbd1b8"),
  BigInt("0x19a4c116b8d2d0c8"), BigInt("0x1e376c085141ab53"), BigInt("0x2748774cdf8eeb99"), BigInt("0x34b0bcb5e19b48a8"),
  BigInt("0x391c0cb3c5c95a63"), BigInt("0x4ed8aa4ae3418acb"), BigInt("0x5b9cca4f7763e373"), BigInt("0x682e6ff3d6b2b8a3"),
  BigInt("0x748f82ee5defb2fc"), BigInt("0x78a5636f43172f60"), BigInt("0x84c87814a1f0ab72"), BigInt("0x8cc702081a6439ec"),
  BigInt("0x90befffa23631e28"), BigInt("0xa4506cebde82bde9"), BigInt("0xbef9a3f7b2c67915"), BigInt("0xc67178f2e372532b"),
  BigInt("0xca273eceea26619c"), BigInt("0xd186b8c721c0c207"), BigInt("0xeada7dd6cde0eb1e"), BigInt("0xf57d4f7fee6ed178"),
  BigInt("0x06f067aa72176fba"), BigInt("0x0a637dc5a2c898a6"), BigInt("0x113f9804bef90dae"), BigInt("0x1b710b35131c471b"),
  BigInt("0x28db77f523047d84"), BigInt("0x32caab7b40c72493"), BigInt("0x3c9ebe0a15c9bebc"), BigInt("0x431d67c49c100d4c"),
  BigInt("0x4cc5d4becb3e42b6"), BigInt("0x597f299cfc657e2a"), BigInt("0x5fcb6fab3ad6faec"), BigInt("0x6c44198c4a475817")
];

var IV512 = [BigInt("0x6a09e667f3bcc908"), BigInt("0xbb67ae8584caa73b"), BigInt("0x3c6ef372fe94f82b"), BigInt("0xa54ff53a5f1d36f1"), BigInt("0x510e527fade682d1"), BigInt("0x9b05688c2b3e6c1f"), BigInt("0x1f83d9abfb41bd6b"), BigInt("0x5be0cd19137e2179")];

var SHA_STD = {
  S0: function (x) { return ror64(x, 28) ^ ror64(x, 34) ^ ror64(x, 39); },
  S1: function (x) { return ror64(x, 14) ^ ror64(x, 18) ^ ror64(x, 41); },
  s0: function (x) { return ror64(x, 1) ^ ror64(x, 8) ^ (x >> BigInt(7)); },
  s1: function (x) { return ror64(x, 19) ^ ror64(x, 61) ^ (x >> BigInt(6)); },
  ch: function (x, y, z) { return (x & y) ^ ((U64_MASK ^ x) & z); },
  maj: function (x, y, z) { return (x & y) ^ (x & z) ^ (y & z); }
};

var SHA_CUSTOM = {
  S0: function (x) { return ror64(x, 21) ^ ror64(x, 31) ^ ror64(x, 39); },
  S1: function (x) { return ror64(x, 14) ^ ror64(x, 18) ^ ror64(x, 41); },
  s0: function (x) { return ror64(x, 1) ^ ror64(x, 8) ^ (x >> BigInt(7)); },
  s1: function (x) { return ror64(x, 38) ^ ror64(x, 55) ^ (x >> BigInt(6)); },
  ch: function (x, y, z) { return (x & (y ^ z)) ^ y; },
  maj: function (x, y, z) { return (x & (y | z)) | (y & z); }
};

function sha512Core(data, F, K) {
  var len = data.length;
  var size = Math.ceil((len + 1 + 16) / 128) * 128;
  var padded = new Uint8Array(size);
  padded.set(data);
  padded[len] = 0x80;
  var bits = BigInt(len) * BigInt(8);
  u64To(padded, size - 16, bits >> BigInt(64));
  u64To(padded, size - 8, bits & U64_MASK);
  var h = IV512.slice();
  var W = new Array(80);
  for (var off = 0; off < size; off += 128) {
    for (var i = 0; i < 16; i++) W[i] = u64From(padded, off + i * 8);
    for (i = 16; i < 80; i++) {
      W[i] = (F.s1(W[i - 2]) + W[i - 7] + F.s0(W[i - 15]) + W[i - 16]) & U64_MASK;
    }
    var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (i = 0; i < 80; i++) {
      var t1 = (hh + F.S1(e) + F.ch(e, f, g) + K[i] + W[i]) & U64_MASK;
      var t2 = (F.S0(a) + F.maj(a, b, c)) & U64_MASK;
      hh = g; g = f; f = e; e = (d + t1) & U64_MASK;
      d = c; c = b; b = a; a = (t1 + t2) & U64_MASK;
    }
    h[0] = (h[0] + a) & U64_MASK; h[1] = (h[1] + b) & U64_MASK;
    h[2] = (h[2] + c) & U64_MASK; h[3] = (h[3] + d) & U64_MASK;
    h[4] = (h[4] + e) & U64_MASK; h[5] = (h[5] + f) & U64_MASK;
    h[6] = (h[6] + g) & U64_MASK; h[7] = (h[7] + hh) & U64_MASK;
  }
  var out = new Uint8Array(64);
  for (i = 0; i < 8; i++) u64To(out, i * 8, h[i]);
  return out;
}

function hmacSha512(keyBytes, msgBytes, F, padIn, padOut, K) {
  var key = keyBytes;
  if (key.length > 128) key = sha512Core(key, F, K);
  var ipad = new Uint8Array(128), opad = new Uint8Array(128);
  for (var i = 0; i < 128; i++) {
    var kb = i < key.length ? key[i] : 0;
    ipad[i] = (kb ^ padIn) & 255;
    opad[i] = (kb ^ padOut) & 255;
  }
  var inner = new Uint8Array(128 + msgBytes.length);
  inner.set(ipad); inner.set(msgBytes, 128);
  var innerHash = sha512Core(inner, F, K);
  var outer = new Uint8Array(128 + 64);
  outer.set(opad); outer.set(innerHash, 128);
  return sha512Core(outer, F, K);
}

// ---------------- 字节工具 ----------------
function utf8Bytes(str) {
  var out = [];
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(out);
}

function bytesToHexLower(bytes) {
  var s = "";
  for (var i = 0; i < bytes.length; i++) {
    var h = bytes[i].toString(16);
    s += h.length < 2 ? "0" + h : h;
  }
  return s;
}

function hex8(v) {
  var s = (v >>> 0).toString(16).toUpperCase();
  while (s.length < 8) s = "0" + s;
  return s;
}

function crc32Reflected(bytes, poly) {
  var crc = 0xffffffff;
  for (var i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (var j = 0; j < 8; j++) crc = (crc >>> 1) ^ ((crc & 1) ? poly : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function eE2(input) {
  var b = utf8Bytes(input);
  var n = Math.min(127, b.length);
  var out = new Uint8Array(n);
  for (var i = 0; i < n; i++) {
    var c = b[i];
    var x = (c & 0x7f) ^ 0x37;
    out[i] = (x === 0 || (i + 1) % 3 === 0) ? (((c & 7) << 4) ^ 0x37) & 255 : x;
  }
  return out;
}

function eE3(input) {
  var b = eE2(input);
  var n = b.length;
  var out = new Uint8Array(n);
  for (var i = 0; i < n; i++) {
    var c = b[i];
    var x = (c & 0x7f) ^ 0x46;
    out[i] = (x === 0 || (i + 1) % 5 === 0) ? (((c & 31) << 2) ^ 0x46) & 255 : x;
  }
  return out;
}

// ---------------- 小黑盒签名 ----------------
var HEYBOX_HKEY_KEY = utf8Bytes("LFEJGJJOKCEHODNMNFIKKONFBKIHJFKB");
var HEYBOX_NONCE_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

function makeNativeNonce(timeStr) {
  var d = new Date(Number(timeStr) * 1000);
  var day = d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  var alpha = "";
  for (var i = 0; i < 32; i++) alpha += HEYBOX_NONCE_ALPHABET.charAt((day + 705 + i * 7) % 62);
  var nonce = "";
  for (i = 0; i < 32; i++) nonce += alpha.charAt(Math.floor(Math.random() * 32));
  return nonce;
}

// path 需带首尾斜杠（如 "/task/sign_v3/sign/"），timeStr 为秒级字符串
function heyboxSign(path, timeStr, debugInfo, osVersion, version, shaderVersion) {
  var stdDigest = hmacSha512(HEYBOX_HKEY_KEY, utf8Bytes(path + timeStr + debugInfo), SHA_STD, 0x36, 0x5c, K512_STD);
  var hkey = hex8(crc32Reflected(stdDigest, 0x88a4b5a0));

  var customDigest = hmacSha512(eE2(path + timeStr), eE3(debugInfo + osVersion + version), SHA_CUSTOM, 0x52, 0x6c, K512_CUSTOM);
  var customHex = bytesToHexLower(customDigest);
  var rnd = (shaderVersion || "14") + ":" + hex8(crc32Reflected(utf8Bytes(customHex), 0xad350290));

  return {
    _time: timeStr,
    nonce: makeNativeNonce(timeStr),
    hkey: hkey,
    _rnd: rnd
  };
}

function makeNativeSignature(path, timeStr, debugInfo, osVersion, version, shaderVersion) {
  return heyboxSign(path, timeStr, debugInfo, osVersion, version, shaderVersion || "14");
}

module.exports = { heyboxSign, makeNativeSignature, makeNativeNonce };
