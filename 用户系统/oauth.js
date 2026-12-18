// OAuth 第三方登录：GitHub / QQ 互联（授权码流程）
// state 与绑定票据存内存（单进程，5/10 分钟一次性）
const crypto = require('crypto');

const STATE_TTL = 10 * 60 * 1000;
const BIND_TTL = 10 * 60 * 1000;

const states = new Map();       // state → { provider, mode, username, ret, exp }
const bindTickets = new Map();  // bt → { username, exp }

function providerEnabled(p) {
  if (p === 'github') return !!(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
  if (p === 'qq') return !!(process.env.QQ_CLIENT_ID && process.env.QQ_CLIENT_SECRET);
  return false;
}

function redirectUri(req, provider) {
  const base = (process.env.SITE_URL || (req.protocol + '://' + req.get('host'))).replace(/\/+$/, '');
  return `${base}/api/oauth/${provider}/callback`;
}

// 防开放重定向：仅允许站内绝对路径
function safeRet(r) {
  r = String(r || '');
  return (r.startsWith('/') && !r.startsWith('//') && !r.includes('\\')) ? r : '/login';
}

function getAuthorizeUrl(provider, redirectUri_, state) {
  if (provider === 'github') {
    return `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(process.env.GITHUB_CLIENT_ID)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri_)}&scope=${encodeURIComponent('read:user user:email')}&state=${state}`;
  }
  // QQ 互联
  return `https://graph.qq.com/oauth2.0/authorize?response_type=code` +
    `&client_id=${encodeURIComponent(process.env.QQ_CLIENT_ID)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri_)}&scope=get_user_info&state=${state}`;
}

function createState(provider, mode, username, ret) {
  const now = Date.now();
  for (const [k, v] of states) if (now > v.exp) states.delete(k);
  const state = crypto.randomBytes(16).toString('hex');
  states.set(state, { provider, mode, username: username || '', ret: ret || '/login', exp: now + STATE_TTL });
  return state;
}
function takeState(state) {
  const rec = states.get(state);
  states.delete(state);
  if (!rec || Date.now() > rec.exp) return null;
  return rec;
}

function createBindTicket(username) {
  const now = Date.now();
  for (const [k, v] of bindTickets) if (now > v.exp) bindTickets.delete(k);
  const id = crypto.randomBytes(18).toString('hex');
  bindTickets.set(id, { username, exp: now + BIND_TTL });
  return id;
}
function takeBindTicket(id) {
  const rec = bindTickets.get(id);
  bindTickets.delete(id);
  if (!rec || Date.now() > rec.exp) return null;
  return rec;
}

// ---- 身份获取（服务端换 code，密钥不出服务器） ----
function parseJsonp(text) {
  const s = String(text || '').trim();
  if (s.startsWith('{')) return JSON.parse(s);
  const m = s.match(/\(([\s\S]*)\)/);
  if (m) return JSON.parse(m[1]);
  return JSON.parse(s);
}

async function githubIdentity(code, redirectUri_) {
  const r = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: process.env.GITHUB_CLIENT_ID, client_secret: process.env.GITHUB_CLIENT_SECRET, code, redirect_uri: redirectUri_ }),
  });
  const tok = await r.json();
  if (!tok.access_token) throw new Error('GitHub 授权失败');
  const headers = { Authorization: 'Bearer ' + tok.access_token, 'User-Agent': 'chess-platform' };
  const ur = await fetch('https://api.github.com/user', { headers });
  const u = await ur.json();
  if (!u.id) throw new Error('GitHub 获取用户信息失败');
  let email = u.email || null;
  if (!email) {
    try {
      const er = await fetch('https://api.github.com/user/emails', { headers });
      const arr = await er.json();
      if (Array.isArray(arr)) email = (arr.find(x => x.primary && x.verified) || arr.find(x => x.verified) || {}).email || null;
    } catch {}
  }
  return { uid: String(u.id), nickname: u.name || u.login || '', email };
}

async function qqIdentity(code, redirectUri_) {
  const tok = parseJsonp(await (await fetch(
    `https://graph.qq.com/oauth2.0/token?grant_type=authorization_code` +
    `&client_id=${encodeURIComponent(process.env.QQ_CLIENT_ID)}` +
    `&client_secret=${encodeURIComponent(process.env.QQ_CLIENT_SECRET)}` +
    `&code=${encodeURIComponent(code)}&redirect_uri=${encodeURIComponent(redirectUri_)}`,
  )).text());
  if (!tok.access_token) throw new Error('QQ 授权失败');
  const me = parseJsonp(await (await fetch(`https://graph.qq.com/oauth2.0/me?access_token=${encodeURIComponent(tok.access_token)}`)).text());
  if (!me.openid) throw new Error('QQ 获取 OpenID 失败');
  const info = await (await fetch(
    `https://graph.qq.com/user/get_user_info?access_token=${encodeURIComponent(tok.access_token)}` +
    `&oauth_consumer_key=${encodeURIComponent(process.env.QQ_CLIENT_ID)}&openid=${encodeURIComponent(me.openid)}`,
  )).json();
  if (info.ret !== 0) throw new Error('QQ 获取用户信息失败');
  return { uid: String(me.openid), nickname: info.nickname || '', email: null };
}

// 昵称清洗：中英文/数字/下划线，2-10 位
function sanitizeNickname(raw) {
  let s = String(raw || '').normalize('NFC').replace(/[^\w一-龥]/g, '');
  if (s.length > 10) s = s.slice(0, 10);
  return s;
}

module.exports = {
  providerEnabled, redirectUri, safeRet, getAuthorizeUrl,
  createState, takeState, createBindTicket, takeBindTicket,
  githubIdentity, qqIdentity, sanitizeNickname, parseJsonp,
  _states: states, _bindTickets: bindTickets,
};
