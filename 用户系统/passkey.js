// Passkey（WebAuthn）支持：RP 配置 + 挑战存储 + simplewebauthn 懒加载
// 未安装 @simplewebauthn/server 时服务器仍可启动，仅 Passkey 接口报错提示

const CHALLENGE_TTL = 5 * 60 * 1000; // 挑战 5 分钟有效、一次性
const challenges = new Map(); // username → { challenge, exp, mode: 'reg' | 'auth' }

// RP 配置：优先显式环境变量，其次从 SITE_URL 推导（http/https 互备），本地默认 localhost
function rpConfig() {
  const site = process.env.SITE_URL || '';
  let rpID = process.env.WEBAUTHN_RP_ID || '';
  let origins = (process.env.WEBAUTHN_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  try { if (!rpID && site) rpID = new URL(site).hostname; } catch {}
  if (!rpID) rpID = 'localhost';
  if (!origins.length) {
    if (site) {
      origins = [site];
      if (site.startsWith('http://')) origins.push('https://' + site.slice(7));
      else if (site.startsWith('https://')) origins.push('http://' + site.slice(8));
    } else {
      origins = ['http://localhost:3002', 'https://localhost', 'http://localhost'];
    }
  }
  return { rpID, rpName: '棋类对战', origins };
}

// 懒加载：依赖缺失时报中文错误而不是炸启动
function loadSWA() {
  try { return require('@simplewebauthn/server'); }
  catch { throw new Error('Passkey 依赖未安装，请在服务端执行 npm install @simplewebauthn/server'); }
}

function saveChallenge(username, challenge, mode) {
  const now = Date.now();
  for (const [k, v] of challenges) if (now > v.exp) challenges.delete(k);
  challenges.set(username, { challenge, exp: now + CHALLENGE_TTL, mode });
}

// 取出并立即删除（一次性）；过期/场景不符返回 null
function takeChallenge(username, mode) {
  const rec = challenges.get(username);
  challenges.delete(username);
  if (!rec || Date.now() > rec.exp || rec.mode !== mode) return null;
  return rec.challenge;
}

module.exports = { rpConfig, loadSWA, saveChallenge, takeChallenge, _challenges: challenges };
