// 两步验证：TOTP（RFC 6238）+ 登录待验证票据
// 纯 crypto 实现，无第三方 TOTP 依赖；qrcode 懒加载（缺失时只显示手动密钥）
const crypto = require('crypto');

const TICKET_TTL = 5 * 60 * 1000;   // 2FA 登录票据 5 分钟
const SETUP_TTL = 10 * 60 * 1000;   // TOTP 待确认密钥 10 分钟
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const tickets = new Map();      // ticket → { username, exp }
const totpPending = new Map();  // username → { secret, exp }

// ---- TOTP ----
function genSecret() {
  const bytes = crypto.randomBytes(20); // 160 bit
  let bits = '', out = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out.slice(0, 32); // RFC 4648 无填充
}

function base32Decode(s) {
  const clean = String(s || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of clean) bits += B32.indexOf(ch).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function hotp(key, counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(buf).digest();
  const off = h[19] & 0xf;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return bin % 1e6; // 6 位
}

function totp(secret, time) {
  const counter = Math.floor(((time === undefined ? Date.now() : time) / 1000) / 30);
  return String(hotp(base32Decode(secret), counter)).padStart(6, '0');
}

// 校验：允许 ±1 个时间步（±30s）漂移
function verifyTotp(secret, code) {
  if (!secret || code == null) return false;
  const c = String(code).trim();
  if (!/^\d{6}$/.test(c)) return false;
  const now = Date.now();
  for (let d = -1; d <= 1; d++) {
    if (totp(secret, now + d * 30000) === c) return true;
  }
  return false;
}

function otpauthURI(secret, account, issuer) {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

// 二维码（qrcode 未安装时返回空串，前端回退手动输密钥）
async function qrDataURL(uri) {
  try { return await require('qrcode').toDataURL(uri); }
  catch { return ''; }
}

// ---- 登录 2FA 票据（密码已过、待二次验证） ----
function createTicket(username) {
  const now = Date.now();
  for (const [k, v] of tickets) if (now > v.exp) tickets.delete(k);
  const id = crypto.randomBytes(24).toString('hex');
  tickets.set(id, { username, exp: now + TICKET_TTL });
  return id;
}
// 只查不消费（发验证码等中间步骤用）
function peekTicket(id) {
  const rec = tickets.get(id);
  if (!rec || Date.now() > rec.exp) { tickets.delete(id); return null; }
  return rec;
}
// 验证成功后消费（一次性）
function consumeTicket(id) {
  const rec = peekTicket(id);
  if (rec) tickets.delete(id);
  return rec;
}

// ---- TOTP 待确认密钥 ----
function saveTotpPending(username, secret) {
  const now = Date.now();
  for (const [k, v] of totpPending) if (now > v.exp) totpPending.delete(k);
  totpPending.set(username, { secret, exp: now + SETUP_TTL });
}
function takeTotpPending(username) {
  const rec = totpPending.get(username);
  totpPending.delete(username);
  if (!rec || Date.now() > rec.exp) return null;
  return rec.secret;
}

module.exports = {
  genSecret, totp, verifyTotp, otpauthURI, qrDataURL,
  createTicket, peekTicket, consumeTicket,
  saveTotpPending, takeTotpPending,
  _tickets: tickets, _totpPending: totpPending,
};
