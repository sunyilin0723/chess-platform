// 临时测试：OAuth 模块（用完即删）
const assert = require('assert');
const { providerEnabled, safeRet, createState, takeState, createBindTicket, takeBindTicket,
  sanitizeNickname, parseJsonp, getAuthorizeUrl, _states } = require('./oauth');

let passed = 0;
function ok(name, fn) { fn(); passed++; console.log('OK  ' + name); }

ok('providerEnabled：env 未配 false，配齐 true', () => {
  delete process.env.GITHUB_CLIENT_ID; delete process.env.GITHUB_CLIENT_SECRET;
  delete process.env.QQ_CLIENT_ID; delete process.env.QQ_CLIENT_SECRET;
  assert.strictEqual(providerEnabled('github'), false);
  assert.strictEqual(providerEnabled('qq'), false);
  assert.strictEqual(providerEnabled('other'), false);
  process.env.GITHUB_CLIENT_ID = 'id'; process.env.GITHUB_CLIENT_SECRET = 'sec';
  assert.strictEqual(providerEnabled('github'), true);
  assert.strictEqual(providerEnabled('qq'), false);
  delete process.env.GITHUB_CLIENT_ID; delete process.env.GITHUB_CLIENT_SECRET;
});

ok('safeRet：拒绝开放重定向', () => {
  assert.strictEqual(safeRet('/profile'), '/profile');
  assert.strictEqual(safeRet('/login?a=1'), '/login?a=1');
  assert.strictEqual(safeRet('//evil.com'), '/login');
  assert.strictEqual(safeRet('https://evil.com'), '/login');
  assert.strictEqual(safeRet('\\\\evil.com'), '/login');
  assert.strictEqual(safeRet('javascript:alert(1)'), '/login');
  assert.strictEqual(safeRet(''), '/login');
});

ok('state：一次性 + 过期 + provider 匹配', () => {
  const s = createState('github', 'login', '', '/login');
  const rec = takeState(s);
  assert.strictEqual(rec.provider, 'github');
  assert.strictEqual(rec.mode, 'login');
  assert.strictEqual(takeState(s), null); // 一次性
  const s2 = createState('qq', 'bind', 'alice', '/profile');
  const rec2 = takeState(s2);
  assert.strictEqual(rec2.mode, 'bind');
  assert.strictEqual(rec2.username, 'alice');
  assert.strictEqual(rec2.ret, '/profile');
  const s3 = createState('github', 'login', '', '/login');
  _states.get(s3).exp = Date.now() - 1;
  assert.strictEqual(takeState(s3), null); // 过期
});

ok('绑定票据：一次性', () => {
  const t = createBindTicket('bob');
  assert.strictEqual(takeBindTicket(t).username, 'bob');
  assert.strictEqual(takeBindTicket(t), null);
});

ok('sanitizeNickname：清洗与截断', () => {
  assert.strictEqual(sanitizeNickname('Alice_01'), 'Alice_01');
  assert.strictEqual(sanitizeNickname('小明😀'), '小明');
  assert.strictEqual(sanitizeNickname('a b-c.d!'), 'abcd');
  assert.strictEqual(sanitizeNickname('一二三四五六七八九十十一'), '一二三四五六七八九十'); // 10 位
  assert.strictEqual(sanitizeNickname('!!!'), '');
});

ok('parseJsonp：JSONP 与纯 JSON 都可解析', () => {
  assert.deepStrictEqual(parseJsonp('callback( {"openid":"abc"} );'), { openid: 'abc' });
  assert.deepStrictEqual(parseJsonp('{"access_token":"x"}'), { access_token: 'x' });
});

ok('getAuthorizeUrl：含 client_id/redirect/state', () => {
  process.env.GITHUB_CLIENT_ID = 'gid';
  const u = getAuthorizeUrl('github', 'https://qiyou.xin/api/oauth/github/callback', 'st123');
  assert.ok(u.startsWith('https://github.com/login/oauth/authorize?'));
  assert.ok(u.includes('client_id=gid'));
  assert.ok(u.includes('state=st123'));
  process.env.QQ_CLIENT_ID = 'qid';
  const q = getAuthorizeUrl('qq', 'https://qiyou.xin/api/oauth/qq/callback', 'st456');
  assert.ok(q.startsWith('https://graph.qq.com/oauth2.0/authorize?'));
  assert.ok(q.includes('client_id=qid'));
  delete process.env.GITHUB_CLIENT_ID; delete process.env.QQ_CLIENT_ID;
});

console.log(`\n全部通过：${passed} 项`);
