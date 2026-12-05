// 邮箱验证码：存储（内存 Map，单进程）+ SMTP 发信
// scene: register | bind | reset | login
// nodemailer 懒加载：服务器未安装该依赖时仍可正常启动，仅发码时提示

const CODE_TTL = 5 * 60 * 1000;      // 验证码 5 分钟有效
const COOLDOWN = 60 * 1000;           // 同邮箱同场景 60 秒冷却
const DAILY_LIMIT = 10;               // 同邮箱同场景每日上限
const MAX_TRIES = 5;                  // 同一码最多错 5 次，错满作废（防暴力猜解）
const GLOBAL_WINDOW = 60 * 1000;      // 全局发码窗口
const GLOBAL_LIMIT = 20;              // 全服每分钟最多 20 封（防轮换邮箱刷爆 SMTP/内存）

const codes = new Map(); // 'email|scene' → { code, exp, lastSent, daily: { date, n }, tries }
let transporter = null;
let globalSends = []; // 窗口内发码时间戳

function isSmtpConfigured() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER);
}

function normEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function makeCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

// 发送验证码：冷却 / 日限 / 生成 / 发信；失败抛中文 Error
async function sendCode(email, scene) {
  email = normEmail(email);
  if (!isSmtpConfigured()) throw new Error('邮件服务未配置');
  if (!transporter) {
    let nm;
    try { nm = require('nodemailer'); }
    catch { throw new Error('邮件依赖未安装，请在服务端执行 npm install nodemailer'); }
    transporter = nm.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 465,
      secure: (Number(process.env.SMTP_PORT) || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  const key = email + '|' + scene;
  const now = Date.now();
  const rec = codes.get(key);
  if (rec) {
    if (now - rec.lastSent < COOLDOWN) throw new Error('发送过于频繁，请稍后再试');
    const today = new Date().toDateString();
    if (rec.daily.date === today && rec.daily.n >= DAILY_LIMIT) throw new Error('今日发送次数已达上限');
  }
  // 全局速率限制：轮换邮箱绕过单点冷却时兜底（挡邮件轰炸与 SMTP 滥用）
  globalSends = globalSends.filter(t => now - t < GLOBAL_WINDOW);
  if (globalSends.length >= GLOBAL_LIMIT) throw new Error('系统发送繁忙，请稍后再试');
  globalSends.push(now);
  const code = makeCode();
  const daily = rec && rec.daily.date === new Date().toDateString()
    ? { date: rec.daily.date, n: rec.daily.n + 1 }
    : { date: new Date().toDateString(), n: 1 };
  codes.set(key, { code, exp: now + CODE_TTL, lastSent: now, daily });
  sweepExpired();

  const sceneNames = { register: '注册', bind: '绑定邮箱', reset: '找回密码', login: '无密码登录' };
  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: email,
      subject: `【棋类对战】${sceneNames[scene] || ''}验证码`,
      text: `您的验证码是 ${code}，5分钟内有效。若非本人操作请忽略本邮件。`,
      html: `<p>您的验证码是 <b style="font-size:20px">${code}</b></p><p>5分钟内有效。若非本人操作请忽略本邮件。</p>`,
    });
  } catch (e) {
    throw new Error('邮件发送失败，请稍后重试');
  }
}

// 校验并消费验证码（一次性）；过期/不匹配返回 false；同一码错满 MAX_TRIES 次作废
function verifyCode(email, scene, code) {
  const key = normEmail(email) + '|' + scene;
  const rec = codes.get(key);
  if (!rec) return false;
  if (Date.now() > rec.exp) { codes.delete(key); return false; }
  if (String(code || '').trim() !== rec.code) {
    rec.tries = (rec.tries || 0) + 1;
    if (rec.tries >= MAX_TRIES) codes.delete(key); // 防暴力猜解：错5次即失效
    return false;
  }
  codes.delete(key);
  return true;
}

// 清理过期条目（发码时调用，防膨胀）
function sweepExpired() {
  const now = Date.now();
  for (const [k, v] of codes) if (now > v.exp) codes.delete(k);
}

module.exports = { isSmtpConfigured, sendCode, verifyCode, normEmail, sweepExpired, _codes: codes };
