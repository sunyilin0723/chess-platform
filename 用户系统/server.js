process.on('uncaughtException', (err) => { console.error('未捕获异常:', err.message); });
process.on('unhandledRejection', (err) => { console.error('未处理Promise:', err); });

// 读取.env文件
const path = require('path');
const fs = require('fs');
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf-8').split('\n').forEach(line => {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      const [key, ...valueParts] = trimmed.split('=');
      if (key && valueParts.length) process.env[key.trim()] = valueParts.join('=').trim();
    }
  });
}

const express = require('express');
const http = require('http');
const https = require('https');
const { WebSocketServer } = require('ws');
const mongoose = require('mongoose');

const app = express();

// async 路由统一兜底：未自带 try 的 async 处理器抛错时返回 5xx 而非挂起
const asyncRoute = (fn) => (req, res, next) => { Promise.resolve().then(() => fn(req, res, next)).catch(next); };
const wrapAsyncRoutes = (orig) => function (p, ...hs) {
  return orig.call(this, p, ...hs.map(h => (h && h.constructor && h.constructor.name === 'AsyncFunction') ? asyncRoute(h) : h));
};
app.get = wrapAsyncRoutes(app.get.bind(app));
app.post = wrapAsyncRoutes(app.post.bind(app));

// HTTPS（可选）：配置了 Cloudflare Origin Certificate 时用 TLS 提供服务，否则回退 HTTP
// SSL_CERT_PATH / SSL_KEY_PATH 相对路径以项目根目录（.env 所在目录）为基准
const resolveEnvPath = (p) => (path.isAbsolute(p) ? p : path.join(__dirname, '..', p));
const sslCertPath = process.env.SSL_CERT_PATH ? resolveEnvPath(process.env.SSL_CERT_PATH) : '';
const sslKeyPath = process.env.SSL_KEY_PATH ? resolveEnvPath(process.env.SSL_KEY_PATH) : '';
let usingHTTPS = false;
let server;
if (sslCertPath && sslKeyPath) {
  if (fs.existsSync(sslCertPath) && fs.existsSync(sslKeyPath)) {
    server = https.createServer({
      key: fs.readFileSync(sslKeyPath),
      cert: fs.readFileSync(sslCertPath)
    }, app);
    usingHTTPS = true;
    console.log(`[ssl] 已加载 Origin 证书: ${sslCertPath}`);
  } else {
    console.warn('[ssl] 已配置 SSL_CERT_PATH/SSL_KEY_PATH 但文件不存在，回退 HTTP:', sslCertPath, sslKeyPath);
    server = http.createServer(app);
  }
} else if (sslCertPath || sslKeyPath) {
  console.warn('[ssl] SSL_CERT_PATH 与 SSL_KEY_PATH 必须成对配置，当前回退 HTTP');
  server = http.createServer(app);
} else {
  server = http.createServer(app);
}
const wss = new WebSocketServer({ server });

// 导入模块
const { User, Ban, Report, GameLog, Appeal, Token, Notification, ChatLog, DM, Feedback } = require('./models');
const { hashPw, verifyPw, genId, genToken } = require('./utils');
const { checkSensitive, filterSensitive, isMuted, addViolation } = require('./utils/sensitive');
const { createGomokuBoard, checkGomokuWin, getAIMove: gomokuAI, isForbiddenMove } = require('./game/gomoku');
const { createGoBoard, getGoLiberties, goRemoveCaptures, goCountTerritory, getAIMove: goAI } = require('./game/go');
const { createChessBoard, getChessMoves, chessFindKing, chessIsAttacked, chessInCheck, chessHasLegalMove, getAIMove: chessAI } = require('./game/chess');
const { createIntlChessBoard, intlPieceColor, getIntlChessLegalMoves, intlHasLegalMoves, makeIntlMove, intlCheck, intlCheckmate, intlStalemate, intlPositionKey, intlUpdateDrawState, intlGetAIMove } = require('./game/intl_chess');
const { sendCode, verifyCode, normEmail } = require('./email_codes');
const { rpConfig, loadSWA, saveChallenge, takeChallenge } = require('./passkey');
const { genSecret, verifyTotp, otpauthURI, qrDataURL, createTicket, peekTicket, consumeTicket, saveTotpPending, takeTotpPending } = require('./two_fa');
const { providerEnabled, redirectUri: oauthRedirectUri, safeRet, getAuthorizeUrl, createState, takeState, createBindTicket, takeBindTicket, githubIdentity, qqIdentity, sanitizeNickname } = require('./oauth');

// 该用户当前可用的两步验证方式（过滤掉已失效的：如 Passkey 被删光、邮箱解绑）
function available2FAMethods(user) {
  const m = [];
  const tf = user.twoFA;
  if (!tf) return m;
  if (tf.totpEnabled && tf.totpSecret) m.push('totp');
  if (tf.emailEnabled && user.email) m.push('email');
  if (tf.passkeyEnabled && (user.passkeys || []).length) m.push('passkey');
  return m;
}

// 中间件
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  next();
});
app.use(express.static(path.join(__dirname, 'public')));
app.use('/screenshots', express.static(path.join(__dirname, 'data', 'screenshots')));
app.use(express.json({ limit: '10mb' }));

// MongoDB连接
mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/gomoku')
  .then(() => console.log('MongoDB 连接成功'))
  .catch(err => { console.error('MongoDB 连接失败:', err.message); process.exit(1); });

// ==================== 工具函数 ====================
const rooms = new Map();
const mutedChat = new Map();
const onlineUsers = new Map(); // username -> Set<ws>，多标签页累积；用于通知实时推送

function createRoom(roomId, gameType, timerSeconds, mode, difficulty, forbidden) {
  const size = gameType === 'chess' ? null : (gameType === 'go' ? 19 : 15);
  let board;
  if (gameType === 'chess') board = createChessBoard();
  else if (gameType === 'intl_chess') board = createIntlChessBoard();
  else if (gameType === 'go') board = createGoBoard(size);
  else board = createGomokuBoard(size);

  const room = {
    id: roomId, gameType: gameType || 'gomoku', players: [], spectators: [], names: {}, tokens: {},
    board,
    size: size || 15, turn: 1, started: false, choosing: false, moveCount: 0,
    moveHistory: [], undoCount: [0, 0], drawCount: [0, 0],
    pendingUndo: null, pendingDraw: null,
    timerSeconds: timerSeconds || 0, timeLeft: [timerSeconds || 0, timerSeconds || 0],
    timerInterval: null, gameOver: false, passCount: 0, lastMove: null,
    goCaptures: [0, 0], mode: mode || 'pvp', difficulty: difficulty || 'easy', aiLevel: difficulty === 'dynamic' ? null : (difficulty || 'easy'), aiColor: 0,
    forbidden: forbidden || false,
    intlLastMove: null,
    keyBeforeLast: null, // 简单劫：上一手落子前的棋盘指纹
    ply: 0, // 局面代数：悔棋/重开时自增，用于作废挂起的 AI 回调
    graceTimer: null, // PvP 断线宽限期计时器
  };
  seedIntl(room);
  return room;
}

// 棋盘指纹（用于简单劫检测）
function boardKey(b) { return b.map(row => row.join('')).join(';'); }

// 国际象棋和棋状态初始化：半回合计数 + 初始局面计数（三次重复从这里起算）
function seedIntl(room) {
  room.intlHalfmove = 0;
  room.intlPositions = room.gameType === 'intl_chess' ? new Map([[intlPositionKey(room.board, 1, null), 1]]) : null;
}

function getPlayerColor(room, ws) {
  const p = room.players.find(p => p.ws === ws);
  return p ? p.color : 0;
}

function broadcast(room, msg) {
  const data = JSON.stringify(msg);
  room.players.forEach(p => { if (p.ws && p.ws.readyState === 1) p.ws.send(data); });
  if (room.spectators) room.spectators.forEach(s => { if (s.ws && s.ws.readyState === 1) s.ws.send(data); });
}

// 通过 ws 查找玩家所在房间
function findRoomByWs(ws) {
  for (const [id, r] of rooms) {
    if (r.players.some(p => p.ws === ws)) return r;
    if (r.spectators && r.spectators.some(s => s.ws === ws)) return r;
  }
  return null;
}

function broadcastTo(ws, msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }

function startTimer(room) {
  if (room.timerSeconds <= 0 || room.gameOver) return;
  if (room.timerInterval) clearInterval(room.timerInterval);
  room.timerInterval = setInterval(() => {
    if (room.gameOver) { clearInterval(room.timerInterval); return; }
    const idx = room.turn - 1;
    room.timeLeft[idx]--;
    broadcast(room, { type: 'timer', timeLeft: room.timeLeft });
    if (room.timeLeft[idx] <= 0) {
      clearInterval(room.timerInterval);
      room.gameOver = true;
      const winner = idx === 0 ? 2 : 1;
      const wName = room.names[winner], lName = room.names[idx + 1];
      broadcast(room, { type: 'game_over', winner, reason: '超时', winnerName: wName, loserName: lName });
      if (wName && lName && wName !== lName) persistGame(room, wName, lName, room.moveCount, room.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, color: m.color, special: m.special })), room.gameType);
      cleanupRoom(room);
    }
  }, 1000);
}

function stopTimer(room) { if (room.timerInterval) { clearInterval(room.timerInterval); room.timerInterval = null; } }
function cleanupRoom(room) {
  stopTimer(room);
  room.pendingUndo = null; room.pendingDraw = null;
  if (room.graceTimer) { clearTimeout(room.graceTimer); room.graceTimer = null; }
  if (room.players.some(p => p.grace)) {
    room.players.filter(p => p.grace).forEach(g => { delete room.names[g.color]; delete room.tokens[g.color]; });
    room.players = room.players.filter(p => !p.grace);
  }
}

// 断线宽限期超时：移除断线座位并结算判负
function finishLeave(room) {
  room.graceTimer = null;
  const ghosts = room.players.filter(p => p.grace);
  for (const g of ghosts) {
    const lName = room.names[g.color];
    room.players = room.players.filter(p => p !== g);
    delete room.names[g.color]; delete room.tokens[g.color];
    if (!room.gameOver) {
      room.gameOver = true; stopTimer(room);
      const winner = g.color === 1 ? 2 : 1;
      const wName = room.names[winner];
      broadcast(room, { type: 'game_over', winner, reason: '对手离开', winnerName: wName, loserName: lName || '对手' });
      if (wName && lName && wName !== lName) persistGame(room, wName, lName, room.moveCount, room.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, color: m.color, special: m.special })), room.gameType);
    }
    broadcast(room, { type: 'player_left', color: g.color });
  }
  if (!room.players.some(p => !p.isAI)) { cleanupRoom(room); rooms.delete(room.id); } // 无人类玩家（含仅剩AI）即删房
  else if (room.gameOver) resetForNewGame(room);
}

// 终局/有人离开后重置房间为等待新对局
function resetForNewGame(room) {
  room.gameOver = false;
  room.started = false;
  room.choosing = false;
  room.turn = 1;
  room.moveCount = 0;
  room.moveHistory = [];
  room.undoCount = [0, 0];
  room.drawCount = [0, 0];
  room.pendingUndo = null;
  room.pendingDraw = null;
  room.passCount = 0;
  room.lastMove = null;
  room.intlLastMove = null;
  room.goCaptures = [0, 0];
  room.keyBeforeLast = null;
  room.timeLeft = [room.timerSeconds, room.timerSeconds];
  const gt = room.gameType;
  if (gt === 'chess') room.board = createChessBoard();
  else if (gt === 'intl_chess') room.board = createIntlChessBoard();
  else if (gt === 'go') room.board = createGoBoard(room.size);
  else room.board = createGomokuBoard(room.size);
  seedIntl(room);
  room.ply++;
  broadcast(room, { type: 'names', names: room.names, gameType: room.gameType });
  broadcast(room, { type: 'restart', board: room.board });
}

// 观战者加入房间
function joinAsSpectator(ws, room, name) {
  room.spectators.push({ ws, name });
  // 发送当前房间完整状态
  ws.send(JSON.stringify({
    type: 'joined', spectator: true, room: room.id,
    names: room.names, gameType: room.gameType, size: room.size,
    timerSeconds: room.timerSeconds, board: room.board,
    mode: room.mode, difficulty: room.difficulty,
    turn: room.turn, started: room.started, gameOver: room.gameOver,
  }));
}

// 重置房间状态为新对局
function resetRoomState(room) {
  const gt = room.gameType;
  if (gt === 'chess') room.board = createChessBoard();
  else if (gt === 'intl_chess') room.board = createIntlChessBoard();
  else if (gt === 'go') room.board = createGoBoard(room.size);
  else room.board = createGomokuBoard(room.size);
  seedIntl(room);
  room.turn = 1; room.moveCount = 0; room.moveHistory = [];
  room.undoCount = [0, 0]; room.drawCount = [0, 0];
  room.pendingUndo = null; room.pendingDraw = null;
  room.gameOver = false; room.started = false; room.choosing = false;
  room.passCount = 0; room.lastMove = null; room.intlLastMove = null;
  room.goCaptures = [0, 0];
  room.keyBeforeLast = null;
  room.timeLeft = [room.timerSeconds || 0, room.timerSeconds || 0];
  room.ply++;
}

// 玩家加入房间（对局）
async function joinAsPlayer(ws, room, name, token) {
  // 同一连接重复 join：先移除旧条目，避免一人控制双方
  room.players = room.players.filter(p => p.ws !== ws);
  // 清理断线死连接（保留 AI 条目 ws:null 与断线宽限座位）
  room.players = room.players.filter(p => p.isAI || p.grace || (p.ws && p.ws.readyState === 1));
  const aliveColors = room.players.map(p => p.color);
  if (!aliveColors.includes(1)) { delete room.names[1]; delete room.tokens[1]; }
  if (!aliveColors.includes(2)) { delete room.names[2]; delete room.tokens[2]; }

  // 对局未在进行中（新房间/已结束/玩家已全部退出）→ 重置房间状态
  if (!room.started || room.gameOver || room.players.length === 0) {
    resetRoomState(room);
    // 通知已在房间中的玩家棋盘已刷新
    if (room.players.length > 0) {
      broadcast(room, { type: 'restart', board: room.board });
      broadcast(room, { type: 'names', names: room.names, gameType: room.gameType });
    }
  }

  // 同一账号已是本房任一玩家时不允许再占另一位（转观战）
  const dupColor = [1, 2].find(cl => room.names[cl] && (room.names[cl] === name || (token && room.tokens[cl] === token)));
  if (dupColor) { joinAsSpectator(ws, room, name); return; }

  if (room.players.length >= 2) {
    joinAsSpectator(ws, room, name);
    return;
  }
  const takenColors = room.players.map(p => p.color);
  const color = !takenColors.includes(1) ? 1 : 2;
  room.players.push({ ws, color });
  room.names[color] = name;
  room.tokens[color] = token || '';

  ws.send(JSON.stringify({ type: 'joined', color, room: room.id, names: room.names, gameType: room.gameType, size: room.size, timerSeconds: room.timerSeconds, board: room.board, mode: room.mode, difficulty: room.difficulty, ...guestTicketPayload(ws, name) }));

  // 开局设置只在对局未开始时执行（防止中途重连重复 push AI / 重发 choose_first）
  const humanCount = room.players.filter(p => !p.isAI).length;
  if (room.mode === 'pve' && humanCount === 1 && !room.started) {
    // 同一房间重开：清掉上一局残留的 AI 座位，否则不会再补 AI 导致开不了局
    room.players = room.players.filter(p => !p.isAI);
    const aiColor = color === 1 ? 2 : 1;
    room.aiColor = aiColor;
    await resolveAiLevel(room); // 动态Elo：按玩家积分每100分一档设置
    room.names[aiColor] = aiNameOf(room.aiLevel);
    room.players.push({ ws: null, color: aiColor, isAI: true });
    room.started = true; room.choosing = true;
    broadcast(room, { type: 'names', names: room.names, gameType: room.gameType });
    const p1 = room.players.find(p => p.color === 1);
    if (p1 && p1.ws) p1.ws.send(JSON.stringify({ type: 'choose_first' }));
  } else if (room.mode !== 'pve' && room.players.length === 2 && !room.started) {
    room.started = true; room.choosing = true;
    broadcast(room, { type: 'names', names: room.names, gameType: room.gameType });
    const p1 = room.players.find(p => p.color === 1);
    const p2 = room.players.find(p => p.color === 2);
    if (p1 && p1.ws) p1.ws.send(JSON.stringify({ type: 'choose_first' }));
    // 只通知对手和观战者，不通知正在选择的玩家
    if (p2 && p2.ws) p2.ws.send(JSON.stringify({ type: 'waiting_choice' }));
    if (room.spectators) room.spectators.forEach(s => { if (s.ws && s.ws.readyState === 1) s.ws.send(JSON.stringify({ type: 'waiting_choice' })); });
  }
}

// ==================== Elo 天梯 ====================
const AI_RATINGS = { '简单': 800, '普通': 1200, '困难': 1600 };
function aiRatingOf(name) {
  const m = /^AI \((简单|普通|困难|\d+)\)$/.exec(name || '');
  if (!m) return null;
  return m[1] === '简单' || m[1] === '普通' || m[1] === '困难' ? AI_RATINGS[m[1]] : Number(m[1]); // 数字 = 动态档虚拟分
}
function eloDelta(ra, rb, score, k = 32) {
  return Math.round(k * (score - 1 / (1 + Math.pow(10, (rb - ra) / 400))));
}
function getRating(doc, gameType) {
  return (doc && doc.ratings && typeof doc.ratings[gameType] === 'number') ? doc.ratings[gameType] : 1200;
}

// 动态Elo：按玩家当前积分每100分一档自动设置 AI（深度分三段、噪声逐档递减），每开新一局重新评估
const AI_LEVEL_NAMES = { easy: '简单', medium: '普通', hard: '困难' };
const aiNameOf = (aiLevel) => (aiLevel && typeof aiLevel === 'object')
  ? 'AI (' + aiLevel.rating + ')'
  : 'AI (' + (AI_LEVEL_NAMES[aiLevel] || '普通') + ')';
// 区间下界 b∈[600,1800]：depth 按 1000/1400 分段（与原三档中点一致），noise 每降100分减一档
function dynAiProfile(r) {
  const b = Math.min(1800, Math.max(600, Math.floor(r / 100) * 100));
  let depth, noise;
  if (b < 1000) { depth = 1; noise = 40 - (b - 600) / 100 * 5; }        // 600→40 … 900→25
  else if (b < 1400) { depth = 2; noise = 20 - (b - 1000) / 100 * 5; }  // 1000→20 … 1300→5
  else { depth = 3; noise = 15 - (b - 1400) / 100 * 4; }                // 1400→15 … 1800→-1
  return { depth, noise: Math.max(0, noise), rating: b };
}
async function resolveAiLevel(room) {
  if (room.difficulty !== 'dynamic') { room.aiLevel = room.aiLevel || room.difficulty || 'easy'; return; }
  const human = room.players.find(p => !p.isAI);
  const humanName = human ? room.names[human.color] : '';
  let r = 1200;
  if (humanName) r = getRating(await User.findOne({ username: humanName }).select('ratings').lean(), room.gameType);
  room.aiLevel = dynAiProfile(r);
}

async function recordGame(winnerName, loserName, totalMoves, moves, gameType) {
  try {
    console.log('[recordGame] 开始保存:', winnerName, '胜', loserName, '负', gameType, totalMoves, '手');
    const gt = gameType || 'gomoku';
    const winnerDoc = await User.findOne({ username: winnerName });
    const loserDoc = await User.findOne({ username: loserName });
    // Elo 结算：AI 用固定虚拟分，不落库
    const wR = winnerDoc ? getRating(winnerDoc, gt) : (aiRatingOf(winnerName) ?? 1200);
    const lR = loserDoc ? getRating(loserDoc, gt) : (aiRatingOf(loserName) ?? 1200);
    const wDelta = eloDelta(wR, lR, 1);
    const lDelta = eloDelta(lR, wR, 0);
    if (winnerDoc) await User.updateOne({ username: winnerName }, { $inc: { wins: 1, games: 1, [`gameCounts.${gt}`]: 1 }, $set: { [`ratings.${gt}`]: wR + wDelta } });
    if (loserDoc) await User.updateOne({ username: loserName }, { $inc: { losses: 1, games: 1, [`gameCounts.${gt}`]: 1 }, $set: { [`ratings.${gt}`]: lR + lDelta } });
    const saved = await GameLog.create({ winner: winnerName, loser: loserName, totalMoves, gameType: gt, draw: false, moves: moves || [], time: new Date().toISOString() });
    console.log('[recordGame] 保存成功 ID:', saved._id, 'Elo:', wDelta >= 0 ? `+${wDelta}` : wDelta, '/', lDelta >= 0 ? `+${lDelta}` : lDelta);
  } catch (e) {
    console.error('[recordGame] 保存失败:', e.message, e.stack);
  }
}

// 平局记录（双方 Elo 按 S=0.5 结算）
async function recordDraw(nameA, nameB, totalMoves, moves, gameType) {
  try {
    if (!nameA || !nameB || nameA === nameB) return;
    const gt = gameType || 'gomoku';
    const docA = await User.findOne({ username: nameA });
    const docB = await User.findOne({ username: nameB });
    const rA = docA ? getRating(docA, gt) : (aiRatingOf(nameA) ?? 1200);
    const rB = docB ? getRating(docB, gt) : (aiRatingOf(nameB) ?? 1200);
    const dA = eloDelta(rA, rB, 0.5);
    const dB = eloDelta(rB, rA, 0.5);
    if (docA) await User.updateOne({ username: nameA }, { $inc: { draws: 1, games: 1, [`gameCounts.${gt}`]: 1 }, $set: { [`ratings.${gt}`]: rA + dA } });
    if (docB) await User.updateOne({ username: nameB }, { $inc: { draws: 1, games: 1, [`gameCounts.${gt}`]: 1 }, $set: { [`ratings.${gt}`]: rB + dB } });
    await GameLog.create({ winner: nameA, loser: nameB, totalMoves, gameType: gt, draw: true, moves: moves || [], time: new Date().toISOString() });
    console.log('[recordDraw] 平局保存:', nameA, 'vs', nameB, gt, 'Elo:', dA, '/', dB);
  } catch (e) {
    console.error('[recordDraw] 保存失败:', e.message);
  }
}

// 免注册模式：游客房间不落库（无 GameLog/Elo）——所有落库调用统一走这两个包装
function persistGame(room, ...a) { if (!room || !room.guestMode) recordGame(...a); }
function persistDraw(room, ...a) { if (!room || !room.guestMode) recordDraw(...a); }

async function isBanned(username) {
  const ban = await Ban.findOne({ username });
  if (!ban) return { banned: false };
  if (ban.permanent) return { banned: true, permanent: true, reason: ban.reason };
  const until = new Date(ban.until).getTime();
  if (Date.now() < until) return { banned: true, permanent: false, daysLeft: Math.ceil((until - Date.now()) / 86400000), reason: ban.reason };
  await Ban.deleteOne({ username });
  return { banned: false };
}

async function banUser(username, reason, days) {
  const permanent = !days;
  const until = days ? new Date(Date.now() + days * 86400000).toISOString() : null;
  await Ban.findOneAndUpdate({ username }, { username, permanent, until, reason, bannedAt: new Date().toISOString() }, { upsert: true });
}

async function pushNotif(username, title, content) {
  await Notification.create({ id: genId(), username, title, content, time: new Date().toISOString() });
  // 在线则实时推 WS（形状须与前端 game2.js 的 new_notif 契约一致）
  const online = onlineUsers.get(username);
  if (online && online.size) {
    const data = JSON.stringify({ type: 'new_notif', title, content });
    for (const c of online) { if (c && c.readyState === 1) c.send(data); }
  }
}

// ==================== Cloudflare Turnstile 人机验证 ====================
const TURNSTILE_SECRET_KEY = process.env.TURNSTILE_SECRET_KEY || '';
async function verifyTurnstile(token) {
  if (!TURNSTILE_SECRET_KEY) return true; // 未配置密钥则跳过验证
  if (!token) {
    console.log('[turnstile] 校验失败: token为空');
    return false;
  }
  try {
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: TURNSTILE_SECRET_KEY, response: token }),
    });
    const data = await resp.json();
    console.log('[turnstile] 校验结果:', data.success ? '通过' : '失败', 'error-codes:', JSON.stringify(data['error-codes'] || []));
    return data.success === true;
  } catch (e) {
    console.error('[turnstile] 验证请求失败:', e.message);
    return false;
  }
}

// 前端获取 siteKey（siteKey 是公开的）
app.get('/api/turnstile-key', (req, res) => {
  res.json({ siteKey: process.env.TURNSTILE_SITE_KEY || '' });
});

// ==================== 邮箱验证码发送 ====================
app.post('/api/send-code', async (req, res) => {
  try {
    const { email, scene, turnstileToken, ticket } = req.body || {};
    if (!['register', 'bind', 'reset', 'login', 'passwordless', '2fa'].includes(scene)) return res.json({ error: '无效场景' });
    // 2FA 场景：凭登录票据发码（密码已过、票据即门禁），无需 Turnstile，邮箱从票据推导
    if (scene === '2fa') {
      const t = peekTicket(ticket);
      if (!t) return res.json({ error: '验证已过期，请重新登录' });
      const u = await User.findOne({ username: t.username });
      if (!u || !u.email) return res.json({ error: '该账号未绑定邮箱' });
      await sendCode(u.email, '2fa');
      return res.json({ ok: true });
    }
    const em = normEmail(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return res.json({ error: '邮箱格式不正确' });
    // 其余发码场景统一人机验证（未配置 secret 时自动通过）
    if (!(await verifyTurnstile(turnstileToken))) return res.json({ error: '人机验证失败，请重试' });
    if (scene === 'bind' || scene === 'passwordless') {
      // 绑定/开关无密码模式：要求登录态，验证码只发给本人绑定的邮箱
      const t = await Token.findOne({ token: (req.headers.authorization || '').replace('Bearer ', '') });
      if (!t) return res.status(401).json({ error: '未登录' });
      const me = await User.findOne({ username: t.username });
      if (scene === 'bind') {
        if (me && me.email === em) return res.json({ error: '该邮箱已绑定' });
      } else {
        if (!me || !me.email) return res.json({ error: '请先绑定邮箱' });
        if (me.email !== em) return res.json({ error: '请使用本人绑定的邮箱' });
      }
    } else {
      if (scene === 'register') {
        const exists = await User.findOne({ email: em });
        if (exists) return res.json({ error: '该邮箱已注册' });
      } else if (scene === 'login') {
        // 绑定了邮箱即可收登录验证码（是否开启无密码模式不影响收码）
        const u = await User.findOne({ email: em });
        if (!u) return res.json({ error: '该邮箱未注册' });
      } else if (scene === 'reset') {
        // 防枚举：邮箱不存在也返回成功（静默不发信）
        const u = await User.findOne({ email: em });
        if (!u) return res.json({ ok: true });
      }
    }
    await sendCode(em, scene);
    res.json({ ok: true });
  } catch (e) { res.json({ error: e.message }); }
});

// ==================== 游客票据（免注册模式） ====================
// 纯内存不落库：主动进房每次都要人机验证；断线重连凭票据+grace座位免验
const guestTickets = new Map(); // 规范化昵称 → { ticket, exp }
function issueGuestTicket(name) {
  const ticket = genToken();
  guestTickets.set(name, { ticket, exp: Date.now() + 12 * 3600 * 1000 });
  return ticket;
}
function guestTicketPayload(ws, name) {
  if (!ws._guest) return {};
  const t = guestTickets.get(name);
  return t && Date.now() <= t.exp ? { guestTicket: t.ticket } : {};
}

// ==================== 在线匹配队列（App/通用） ====================
// gameType → [{ ws, exp, timerSeconds }]；配对成功双方收 matched 后各自走正常 join 进房
const matchQueue = new Map();
function dequeueWs(ws) {
  for (const [gt, q] of matchQueue) matchQueue.set(gt, q.filter(e => e.ws !== ws));
}

// ==================== 认证路由 ====================
app.post('/api/register', async (req, res) => {
  try {
    const { username, password, email, code } = req.body;
    if (!username || !password) return res.json({ error: '请输入用户名和密码' });
    if (username.length < 2 || username.length > 10) return res.json({ error: '用户名2-10个字符' });
    if (/^AI \((简单|普通|困难)\)$/.test(username)) return res.json({ error: '不可使用系统AI名称' });
    if (password.length < 4) return res.json({ error: '密码至少4位' });
    const em = normEmail(email);
    // Turnstile token 一次性：带邮箱注册时人机验证已在发码环节完成，此处不能再验同一 token
    if (!em && !(await verifyTurnstile(req.body.turnstileToken))) return res.json({ error: '人机验证失败，请重试' });
    if (em) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return res.json({ error: '邮箱格式不正确' });
      if (!verifyCode(em, 'register', code)) return res.json({ error: '验证码错误或已过期' });
      const emailExists = await User.findOne({ email: em });
      if (emailExists) return res.json({ error: '该邮箱已注册' });
    }
    const exists = await User.findOne({ username });
    if (exists) return res.json({ error: '用户名已存在' });
    const hashedPw = await hashPw(password);
    const user = await User.create({ username, password: hashedPw, ...(em ? { email: em } : {}) });
    const token = genToken();
    await Token.create({ token, username });
    res.json({ token, username });
  } catch (e) {
    if (e && e.code === 11000) return res.json({ error: '该邮箱已注册' });
    res.json({ error: e.message });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { username, password, code } = req.body;
    const id = String(username || '').trim();
    // 标识解析：用户名优先；未命中且含 @ 再按邮箱查
    let user = await User.findOne({ username: id });
    if (!user && id.includes('@')) user = await User.findOne({ email: normEmail(id) });
    if (!user) return res.json({ error: '用户不存在' });
    // 验证码登录：绑定了邮箱即可用（不看无密码模式开关）
    const useCode = code != null && code !== '';
    if (useCode) {
      if (!user.email) return res.json({ error: '该账号未绑定邮箱，无法验证码登录' });
      if (!verifyCode(user.email, 'login', code)) return res.json({ error: '验证码错误或已过期' });
    } else {
      // 无密码模式开启后禁用密码登录
      if (user.passwordless) return res.json({ error: '已开启无密码模式，请使用验证码登录' });
      const ok = await verifyPw(user.password, password);
      if (!ok) return res.json({ error: '密码错误' });
      // 密码通过且开启了两步验证 → 不直接发 token，返回待验证票据
      const methods = available2FAMethods(user);
      if (methods.length) return res.json({ need2fa: true, ticket: createTicket(user.username), methods });
    }
    // 软删除账号凭正确密码/验证码重新登录成功 → 自动恢复正常状态
    if (user.deletedAt) await User.updateOne({ username: user.username }, { deletedAt: null });
    const token = genToken();
    await Token.create({ token, username: user.username });
    res.json({ token, username: user.username, passwordless: !!user.passwordless });
  } catch (e) { res.json({ error: e.message }); }
});

// ---- 两步验证：密码后的第二因子（TOTP / 邮箱验证码） ----
app.post('/api/login/2fa', async (req, res) => {
  try {
    const { ticket, method, code } = req.body || {};
    const t = peekTicket(ticket);
    if (!t) return res.json({ error: '验证已过期，请重新登录' });
    const user = await User.findOne({ username: t.username });
    if (!user) return res.json({ error: '用户不存在' });
    if (!available2FAMethods(user).includes(method)) return res.json({ error: '该验证方式不可用' });
    if (method === 'totp') {
      if (!verifyTotp(user.twoFA.totpSecret, code)) return res.json({ error: '验证码错误或已过期' });
    } else if (method === 'email') {
      if (!verifyCode(user.email, '2fa', code)) return res.json({ error: '验证码错误或已过期' });
    } else {
      return res.json({ error: '无效验证方式' });
    }
    consumeTicket(ticket);
    if (user.deletedAt) await User.updateOne({ username: user.username }, { deletedAt: null });
    const token = genToken();
    await Token.create({ token, username: user.username });
    res.json({ token, username: user.username, passwordless: !!user.passwordless });
  } catch (e) { res.json({ error: e.message }); }
});

// ---- 两步验证：Passkey 作为第二因子 ----
app.post('/api/login/2fa/passkey-options', async (req, res) => {
  try {
    const t = peekTicket((req.body || {}).ticket);
    if (!t) return res.json({ error: '验证已过期，请重新登录' });
    const user = await User.findOne({ username: t.username });
    if (!user || !user.passkeys || !user.passkeys.length) return res.json({ error: '该账号没有可用 Passkey' });
    const { rpID } = rpConfig();
    const options = await loadSWA().generateAuthenticationOptions({
      rpID,
      allowCredentials: user.passkeys.map(p => ({ id: p.credentialId, transports: p.transports })),
      userVerification: 'preferred',
      timeout: 60000,
    });
    saveChallenge(t.username, options.challenge, '2fa');
    res.json(options);
  } catch (e) { res.json({ error: e.message }); }
});

app.post('/api/login/2fa/passkey', async (req, res) => {
  try {
    const { ticket, response } = req.body || {};
    const t = peekTicket(ticket);
    if (!t) return res.json({ error: '验证已过期，请重新登录' });
    const challenge = takeChallenge(t.username, '2fa');
    if (!challenge) return res.json({ error: '验证已过期，请重试' });
    const user = await User.findOne({ username: t.username });
    if (!user) return res.json({ error: '用户不存在' });
    const cred = (user.passkeys || []).find(p => p.credentialId === response.id);
    if (!cred) return res.json({ error: 'Passkey 不存在' });
    const { rpID, origins } = rpConfig();
    const result = await loadSWA().verifyAuthenticationResponse({
      response, expectedChallenge: challenge, expectedOrigin: origins, expectedRPID: rpID,
      credential: { id: cred.credentialId, publicKey: new Uint8Array(cred.publicKey), counter: cred.counter || 0, transports: cred.transports },
      requireUserVerification: false,
    });
    if (!result.verified) return res.json({ error: 'Passkey 验证失败' });
    await User.updateOne(
      { username: user.username, 'passkeys.credentialId': cred.credentialId },
      { $set: { 'passkeys.$.counter': result.authenticationInfo.newCounter } },
    );
    consumeTicket(ticket);
    if (user.deletedAt) await User.updateOne({ username: user.username }, { deletedAt: null });
    const token = genToken();
    await Token.create({ token, username: user.username });
    res.json({ token, username: user.username, passwordless: !!user.passwordless });
  } catch (e) { res.json({ error: e.message }); }
});

app.post('/api/logout', async (req, res) => {
  const h = req.headers.authorization || '';
  const token = h.replace('Bearer ', '');
  if (token) await Token.deleteOne({ token });
  res.json({ ok: true });
});

app.get('/api/me', async (req, res) => {
  const h = req.headers.authorization || '';
  const token = h.replace('Bearer ', '');
  const t = await Token.findOne({ token });
  if (!t) return res.status(401).json({ error: '未登录' });
  const user = await User.findOne({ username: t.username });
  if (!user || user.deletedAt) return res.status(401).json({ error: '用户不存在' });
  res.json({
    username: t.username, email: user.email || '', passwordless: !!user.passwordless,
    passkeys: (user.passkeys || []).map(p => ({ credentialId: p.credentialId, label: p.label, createdAt: p.createdAt })),
    twoFA: {
      totp: !!(user.twoFA && user.twoFA.totpEnabled && user.twoFA.totpSecret),
      email: !!(user.twoFA && user.twoFA.emailEnabled && user.email),
      passkey: !!(user.twoFA && user.twoFA.passkeyEnabled && (user.passkeys || []).length),
    },
    oauth: { github: !!(user.oauth && user.oauth.github), qq: !!(user.oauth && user.oauth.qq) },
  });
});

// ==================== 用户认证中间件 ====================
async function authMiddleware(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.replace('Bearer ', '');
  const t = await Token.findOne({ token });
  if (!t) return res.status(401).json({ error: '未登录' });
  req.username = t.username;
  next();
}

// ==================== 排行榜 ====================
app.get('/api/leaderboard', async (req, res) => {
  const game = ['gomoku', 'go', 'chess', 'intl_chess'].includes(req.query.game) ? req.query.game : 'gomoku';
  // 只排该棋类下有对局记录的用户（gameCounts 分棋类计数，没打过的不上榜）
  const users = await User.find({ deletedAt: null, [`gameCounts.${game}`]: { $gt: 0 } }).select('username games gameCounts ratings').lean();
  const list = users.map(u => ({
    username: u.username,
    games: (u.gameCounts && typeof u.gameCounts[game] === 'number') ? u.gameCounts[game] : 0,
    rating: getRating(u, game),
  }));
  list.sort((a, b) => b.rating - a.rating || b.games - a.games);
  res.json(list.slice(0, 20));
});

// ==================== AI 引擎列表与下载（App 用；引擎文件放 用户系统/engines/，命名 {gameType}-{名称}.{ext}） ====================
app.get('/api/engines', (req, res) => {
  try {
    const dir = path.join(__dirname, 'engines');
    if (!fs.existsSync(dir)) return res.json({ engines: [] });
    const files = fs.readdirSync(dir).filter(f => !f.startsWith('.') && fs.statSync(path.join(dir, f)).isFile());
    res.json({
      engines: files.map(f => {
        const st = fs.statSync(path.join(dir, f));
        return {
          name: f,
          gameType: f.includes('-') ? f.split('-')[0] : '',
          size: st.size,
          url: '/api/engines/' + encodeURIComponent(f),
        };
      }),
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/engines/:file', (req, res) => {
  const dir = path.join(__dirname, 'engines');
  const fp = path.join(dir, path.basename(req.params.file)); // basename 防目录穿越
  if (!fs.existsSync(fp) || !fs.statSync(fp).isFile()) return res.status(404).json({ error: '引擎不存在' });
  res.download(fp);
});

// ==================== 用户资料 ====================
app.get('/api/profile/:username', async (req, res) => {
  const u = await User.findOne({ username: req.params.username }).lean();
  if (!u) return res.status(404).json({ error: '用户不存在' });
  const { password, email, ...info } = u; // email 仅本人可用（/api/me），不公开
  info.username = req.params.username;
  info.winRate = u.games > 0 ? Math.round(u.wins / u.games * 100) : 0;
  info.deleted = !!u.deletedAt;
  // Elo：逐棋类兜底（lean 查询不套用 schema 默认值）
  info.ratings = {
    gomoku: getRating(u, 'gomoku'),
    go: getRating(u, 'go'),
    chess: getRating(u, 'chess'),
    intl_chess: getRating(u, 'intl_chess'),
  };
  info.draws = u.draws || 0;
  info.reportCount = await Report.countDocuments({ target: req.params.username, status: 'approved' });
  info.reports = await Report.find({ target: req.params.username }).sort({ time: -1 }).lean();
  res.json(info);
});

// ==================== 个人对局记录 ====================
app.get('/api/my-games', authMiddleware, async (req, res) => {
  const username = req.username;
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 20;
  const skip = (page - 1) * limit;

  const games = await GameLog.find({ $or: [{ winner: username }, { loser: username }] })
    .sort({ time: -1 })
    .skip(skip)
    .limit(limit)
    .lean();

  const total = await GameLog.countDocuments({ $or: [{ winner: username }, { loser: username }] });

  res.json({
    games,
    total,
    page,
    totalPages: Math.ceil(total / limit)
  });
});

// 调试：查看所有对局记录
app.get('/api/debug/games', async (req, res) => {
  const games = await GameLog.find().sort({ time: -1 }).limit(10).lean();
  res.json({ total: await GameLog.countDocuments(), games });
});

// ==================== 修改用户名 ====================
app.post('/api/change-username', authMiddleware, async (req, res) => {
  const { newUsername, password } = req.body || {};
  if (!newUsername || !password) return res.json({ error: '请输入新用户名和密码' });
  if (newUsername.length < 2 || newUsername.length > 10) return res.json({ error: '用户名2-10个字符' });
  const user = await User.findOne({ username: req.username });
  if (!user) return res.json({ error: '用户不存在' });
  const ok = await verifyPw(user.password, password);
  if (!ok) return res.json({ error: '密码错误' });
  const exists = await User.findOne({ username: newUsername });
  if (exists) return res.json({ error: '用户名已存在' });
  await User.updateOne({ username: req.username }, { username: newUsername });
  await Token.updateMany({ username: req.username }, { username: newUsername });
  await Report.updateMany({ reporter: req.username }, { reporter: newUsername });
  await Report.updateMany({ target: req.username }, { target: newUsername });
  await Notification.updateMany({ username: req.username }, { username: newUsername });
  await DM.updateMany({ from: req.username }, { from: newUsername });
  await DM.updateMany({ to: req.username }, { to: newUsername });
  await Appeal.updateMany({ username: req.username }, { username: newUsername });
  await GameLog.updateMany({ winner: req.username }, { winner: newUsername });
  await GameLog.updateMany({ loser: req.username }, { loser: newUsername });
  await ChatLog.updateMany({ username: req.username }, { username: newUsername });
  await Feedback.updateMany({ from: req.username }, { from: newUsername });
  const newToken = genToken();
  await Token.deleteOne({ token: req.headers.authorization.replace('Bearer ', '') });
  await Token.create({ token: newToken, username: newUsername });
  res.json({ ok: true, username: newUsername, token: newToken });
});

// ==================== 修改密码 ====================
app.post('/api/change-password', authMiddleware, async (req, res) => {
  const { oldPassword, newPassword } = req.body || {};
  if (!oldPassword || !newPassword) return res.json({ error: '请输入所有字段' });
  if (newPassword.length < 4) return res.json({ error: '新密码至少4位' });
  const user = await User.findOne({ username: req.username });
  if (!user) return res.json({ error: '用户不存在' });
  const ok = await verifyPw(user.password, oldPassword);
  if (!ok) return res.json({ error: '原密码错误' });
  const hashedPw = await hashPw(newPassword);
  await User.updateOne({ username: req.username }, { password: hashedPw, pwAuto: false });
  res.json({ ok: true });
});

// ==================== 绑定 / 换绑邮箱 ====================
app.post('/api/bind-email', authMiddleware, async (req, res) => {
  try {
    const { email, code } = req.body || {};
    const em = normEmail(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return res.json({ error: '邮箱格式不正确' });
    if (!verifyCode(em, 'bind', code)) return res.json({ error: '验证码错误或已过期' });
    const other = await User.findOne({ email: em });
    if (other && other.username !== req.username) return res.json({ error: '该邮箱已被其他账号绑定' });
    await User.updateOne({ username: req.username }, { email: em });
    res.json({ ok: true, email: em });
  } catch (e) {
    if (e && e.code === 11000) return res.json({ error: '该邮箱已被其他账号绑定' });
    res.json({ error: e.message });
  }
});

// ==================== 忘记密码（已绑邮箱验证码重置） ====================
app.post('/api/forgot-password', async (req, res) => {
  try {
    const { email, code, newPassword } = req.body || {};
    const em = normEmail(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return res.json({ error: '邮箱格式不正确' });
    if (!newPassword || newPassword.length < 4) return res.json({ error: '新密码至少4位' });
    const user = await User.findOne({ email: em });
    // 统一错误防枚举（不区分「邮箱不存在」与「验证码错误」）
    if (!user || !verifyCode(em, 'reset', code)) return res.json({ error: '验证码错误或已过期' });
    await User.updateOne({ username: user.username }, { password: await hashPw(newPassword), pwAuto: false });
    await Token.deleteMany({ username: user.username }); // 重置密码后吊销全部登录态
    res.json({ ok: true });
  } catch (e) { res.json({ error: e.message }); }
});

// ==================== 无密码模式开关（开/关均需邮箱验证码，关闭需重设密码） ====================
app.post('/api/toggle-passwordless', authMiddleware, async (req, res) => {
  try {
    const { enable, code, newPassword } = req.body || {};
    const user = await User.findOne({ username: req.username });
    if (!user) return res.json({ error: '用户不存在' });
    if (!user.email) return res.json({ error: '请先绑定邮箱' });
    if (!verifyCode(user.email, 'passwordless', code)) return res.json({ error: '验证码错误或已过期' });
    if (enable) {
      await User.updateOne({ username: req.username }, { passwordless: true });
      res.json({ ok: true, passwordless: true });
    } else {
      if (!newPassword || newPassword.length < 4) return res.json({ error: '关闭时需设置新密码（至少4位）' });
      await User.updateOne({ username: req.username }, { passwordless: false, password: await hashPw(newPassword), pwAuto: false });
      res.json({ ok: true, passwordless: false });
    }
  } catch (e) { res.json({ error: e.message }); }
});

// ==================== Passkey（WebAuthn）====================
// 注册：需登录态；挑战按用户名存内存（5分钟一次性）
app.post('/api/passkey/register/options', authMiddleware, async (req, res) => {
  try {
    const user = await User.findOne({ username: req.username });
    if (!user) return res.json({ error: '用户不存在' });
    const { rpName, rpID } = rpConfig();
    const options = await loadSWA().generateRegistrationOptions({
      rpName, rpID,
      userName: user.username,
      userID: new TextEncoder().encode(user._id.toString()),
      userDisplayName: user.username,
      attestationType: 'none',
      excludeCredentials: (user.passkeys || []).map(p => ({ id: p.credentialId, transports: p.transports })),
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
      timeout: 60000,
    });
    saveChallenge(req.username, options.challenge, 'reg');
    res.json(options);
  } catch (e) { res.json({ error: e.message }); }
});

app.post('/api/passkey/register/verify', authMiddleware, async (req, res) => {
  try {
    const { response, label } = req.body || {};
    const challenge = takeChallenge(req.username, 'reg');
    if (!challenge) return res.json({ error: '验证已过期，请重试' });
    const { rpID, origins } = rpConfig();
    const result = await loadSWA().verifyRegistrationResponse({
      response, expectedChallenge: challenge, expectedOrigin: origins, expectedRPID: rpID,
      requireUserVerification: false,
    });
    if (!result.verified) return res.json({ error: 'Passkey 注册验证失败' });
    const cred = result.registrationInfo.credential;
    const dup = await User.findOne({ 'passkeys.credentialId': cred.id });
    if (dup && dup.username !== req.username) return res.json({ error: '该 Passkey 已绑定其他账号' });
    const user = await User.findOne({ username: req.username });
    if ((user.passkeys || []).some(p => p.credentialId === cred.id)) return res.json({ error: '该 Passkey 已添加' });
    if ((user.passkeys || []).length >= 10) return res.json({ error: '最多添加 10 个 Passkey' });
    await User.updateOne({ username: req.username }, {
      $push: { passkeys: {
        credentialId: cred.id,
        publicKey: Buffer.from(cred.publicKey),
        counter: cred.counter || 0,
        transports: cred.transports || [],
        label: String(label || 'Passkey').slice(0, 32),
        createdAt: new Date().toISOString(),
      } },
    });
    res.json({ ok: true });
  } catch (e) { res.json({ error: e.message }); }
});

// 登录：按用户名/邮箱取其 Passkey 列表发起断言
app.post('/api/passkey/login/options', async (req, res) => {
  try {
    const id = String((req.body || {}).username || '').trim();
    let user = await User.findOne({ username: id });
    if (!user && id.includes('@')) user = await User.findOne({ email: normEmail(id) });
    if (!user || !user.passkeys || !user.passkeys.length) return res.json({ error: '该账号未注册 Passkey' });
    const { rpID } = rpConfig();
    const options = await loadSWA().generateAuthenticationOptions({
      rpID,
      allowCredentials: user.passkeys.map(p => ({ id: p.credentialId, transports: p.transports })),
      userVerification: 'preferred',
      timeout: 60000,
    });
    saveChallenge(user.username, options.challenge, 'auth');
    res.json(options);
  } catch (e) { res.json({ error: e.message }); }
});

app.post('/api/passkey/login/verify', async (req, res) => {
  try {
    const { username, response } = req.body || {};
    const id = String(username || '').trim();
    let user = await User.findOne({ username: id });
    if (!user && id.includes('@')) user = await User.findOne({ email: normEmail(id) });
    if (!user) return res.json({ error: '用户不存在' });
    const challenge = takeChallenge(user.username, 'auth');
    if (!challenge) return res.json({ error: '验证已过期，请重试' });
    const cred = (user.passkeys || []).find(p => p.credentialId === response.id);
    if (!cred) return res.json({ error: 'Passkey 不存在' });
    const { rpID, origins } = rpConfig();
    const result = await loadSWA().verifyAuthenticationResponse({
      response, expectedChallenge: challenge, expectedOrigin: origins, expectedRPID: rpID,
      credential: { id: cred.credentialId, publicKey: new Uint8Array(cred.publicKey), counter: cred.counter || 0, transports: cred.transports },
      requireUserVerification: false,
    });
    if (!result.verified) return res.json({ error: 'Passkey 验证失败' });
    // 更新签名计数器（防克隆）
    await User.updateOne(
      { username: user.username, 'passkeys.credentialId': cred.credentialId },
      { $set: { 'passkeys.$.counter': result.authenticationInfo.newCounter } },
    );
    // 与密码/验证码登录一致：软删账号凭验证通过自动恢复
    if (user.deletedAt) await User.updateOne({ username: user.username }, { deletedAt: null });
    const token = genToken();
    await Token.create({ token, username: user.username });
    res.json({ token, username: user.username, passwordless: !!user.passwordless });
  } catch (e) { res.json({ error: e.message }); }
});

app.post('/api/passkey/delete', authMiddleware, async (req, res) => {
  try {
    const { credentialId } = req.body || {};
    if (!credentialId) return res.json({ error: '缺少 credentialId' });
    await User.updateOne({ username: req.username }, { $pull: { passkeys: { credentialId } } });
    res.json({ ok: true });
  } catch (e) { res.json({ error: e.message }); }
});

// ==================== 两步验证设置（改动均需当前密码确认） ====================
app.post('/api/2fa/totp/setup', authMiddleware, async (req, res) => {
  try {
    const user = await User.findOne({ username: req.username });
    if (!user) return res.json({ error: '用户不存在' });
    const secret = genSecret();
    saveTotpPending(req.username, secret);
    const uri = otpauthURI(secret, user.username, '棋类对战');
    const qr = await qrDataURL(uri); // qrcode 未安装时为空 → 前端手动输密钥
    res.json({ secret, qr });
  } catch (e) { res.json({ error: e.message }); }
});

app.post('/api/2fa/totp/verify', authMiddleware, async (req, res) => {
  try {
    const { code, password } = req.body || {};
    const user = await User.findOne({ username: req.username });
    if (!user) return res.json({ error: '用户不存在' });
    if (!(await verifyPw(user.password, password))) return res.json({ error: '密码错误' });
    const secret = takeTotpPending(req.username);
    if (!secret) return res.json({ error: '设置已过期，请重新获取' });
    if (!verifyTotp(secret, code)) return res.json({ error: '验证码错误或已过期' });
    await User.updateOne({ username: req.username }, { 'twoFA.totpEnabled': true, 'twoFA.totpSecret': secret });
    res.json({ ok: true });
  } catch (e) { res.json({ error: e.message }); }
});

// 开关邮箱/Passkey 方式；TOTP 只允许关闭（开启走 setup+verify）
app.post('/api/2fa/method', authMiddleware, async (req, res) => {
  try {
    const { method, enable, password } = req.body || {};
    const user = await User.findOne({ username: req.username });
    if (!user) return res.json({ error: '用户不存在' });
    if (!(await verifyPw(user.password, password))) return res.json({ error: '密码错误' });
    if (!['totp', 'email', 'passkey'].includes(method)) return res.json({ error: '无效方式' });
    if (enable && method === 'totp') return res.json({ error: '请先完成验证器 App 设置' });
    if (method === 'email' && enable && !user.email) return res.json({ error: '请先绑定邮箱' });
    if (method === 'passkey' && enable && !(user.passkeys || []).length) return res.json({ error: '请先添加 Passkey' });
    if (method === 'totp') {
      await User.updateOne({ username: req.username }, { 'twoFA.totpEnabled': false, 'twoFA.totpSecret': null });
    } else {
      await User.updateOne({ username: req.username }, { ['twoFA.' + method + 'Enabled']: !!enable });
    }
    res.json({ ok: true });
  } catch (e) { res.json({ error: e.message }); }
});

// ==================== OAuth 第三方登录（GitHub / QQ） ====================
app.get('/api/oauth/providers', (req, res) => {
  res.json({ github: providerEnabled('github'), qq: providerEnabled('qq') });
});

// 发起授权：登录模式公开；绑定模式凭一次性票据识别用户（整页跳转带不了 Authorization 头）
app.get('/api/oauth/:provider/start', (req, res) => {
  try {
    const p = req.params.provider;
    if (!providerEnabled(p)) return res.status(400).send('该登录方式未配置');
    const mode = req.query.mode === 'bind' ? 'bind' : 'login';
    let username = '';
    if (mode === 'bind') {
      const bt = takeBindTicket(String(req.query.bt || ''));
      if (!bt) return res.status(400).send('绑定已过期，请回到个人页重试');
      username = bt.username;
    }
    const state = createState(p, mode, username, safeRet(req.query.ret));
    res.redirect(getAuthorizeUrl(p, oauthRedirectUri(req, p), state));
  } catch (e) { res.status(500).send('发起授权失败'); }
});

app.get('/api/oauth/:provider/callback', async (req, res) => {
  const p = req.params.provider;
  const fail = (msg) => res.redirect('/login?error=' + encodeURIComponent(msg));
  try {
    const st = takeState(String(req.query.state || ''));
    if (!st || st.provider !== p) return fail('授权状态失效，请重试');
    if (req.query.error) return fail('授权被取消或拒绝');
    const code = String(req.query.code || '');
    if (!code) return fail('授权失败，缺少 code');
    if (!providerEnabled(p)) return fail('该登录方式未配置');
    const redirect = oauthRedirectUri(req, p);
    const ident = p === 'github' ? await githubIdentity(code, redirect) : await qqIdentity(code, redirect);

    if (st.mode === 'bind') {
      const dup = await User.findOne({ ['oauth.' + p]: ident.uid });
      if (dup && dup.username !== st.username) return fail('该第三方账号已绑定其他用户');
      const user = await User.findOne({ username: st.username });
      if (!user) return fail('用户不存在');
      await User.updateOne({ username: st.username }, { ['oauth.' + p]: ident.uid });
      const ret = safeRet(st.ret);
      return res.redirect(ret + (ret.includes('?') ? '&' : '?') + 'oauth_bound=' + p);
    }

    // 登录：按第三方 uid 找号，没有则自动注册
    let user = await User.findOne({ ['oauth.' + p]: ident.uid });
    if (!user) {
      // 邮箱若已被其他账号占用则不带邮箱建号（避免唯一索引冲突）
      let email = ident.email || null;
      if (email && await User.findOne({ email })) email = null;
      let base = sanitizeNickname(ident.nickname) || 'user';
      if (base.length < 2) base = base + '0' + Math.floor(Math.random() * 10);
      if (/^AI \((简单|普通|困难)\)$/.test(base)) base = 'Q' + base;
      let name = base;
      for (let i = 1; await User.findOne({ username: name }); i++) {
        name = base.slice(0, Math.max(1, 10 - String(i).length)) + i;
      }
      const pw = require('crypto').randomBytes(16).toString('hex');
      user = await User.create({ username: name, password: await hashPw(pw), pwAuto: true, ...(email ? { email } : {}), oauth: { [p]: ident.uid } });
    }
    if (user.deletedAt) await User.updateOne({ username: user.username }, { deletedAt: null });
    const token = genToken();
    await Token.create({ token, username: user.username });
    const ret = safeRet(st.ret);
    res.redirect(ret + (ret.includes('?') ? '&' : '?') + 'oauth_token=' + token + '&oauth_user=' + encodeURIComponent(user.username));
  } catch (e) { fail(e.message || '第三方登录失败'); }
});

// 绑定：换一次性票据（整页跳转用 ?bt= 携带）
app.post('/api/oauth/bind-ticket', authMiddleware, async (req, res) => {
  res.json({ ticket: createBindTicket(req.username) });
});

// 解绑（需当前密码；防锁死：仅剩一种登录途径且无邮箱时禁止）
app.post('/api/oauth/unbind', authMiddleware, async (req, res) => {
  try {
    const { provider, password } = req.body || {};
    if (!['github', 'qq'].includes(provider)) return res.json({ error: '无效方式' });
    const user = await User.findOne({ username: req.username });
    if (!user) return res.json({ error: '用户不存在' });
    if (!(await verifyPw(user.password, password))) return res.json({ error: '密码错误' });
    const bound = ['github', 'qq'].filter(k => user.oauth && user.oauth[k]);
    if (bound.length === 1 && !user.email) return res.json({ error: '请先绑定邮箱再解绑，否则可能无法登录' });
    await User.updateOne({ username: req.username }, { $unset: { ['oauth.' + provider]: 1 } });
    res.json({ ok: true });
  } catch (e) { res.json({ error: e.message }); }
});

// ==================== 注销账号 ====================
app.post('/api/delete-account', authMiddleware, async (req, res) => {
  const { password } = req.body || {};
  const user = await User.findOne({ username: req.username });
  if (!user) return res.json({ error: '用户不存在' });
  const ok = await verifyPw(user.password, password);
  if (!ok) return res.json({ error: '密码错误' });
  await User.updateOne({ username: req.username }, { deletedAt: new Date().toISOString() });
  await Token.deleteMany({ username: req.username });
  res.json({ ok: true });
});

// ==================== 举报 ====================
app.post('/api/report', authMiddleware, async (req, res) => {
  const { target, reason, reasonType, screenshot } = req.body || {};
  if (!target || !reason) return res.status(400).json({ error: '请填写举报信息' });
  if (!(await verifyTurnstile(req.body.turnstileToken))) return res.status(400).json({ error: '人机验证失败，请重试' });
  if (target === req.username) return res.status(400).json({ error: '不能举报自己' });
  const targetUser = await User.findOne({ username: target });
  if (!targetUser) return res.status(400).json({ error: '用户不存在' });
  let screenshotPath = '';
  if (screenshot && screenshot.startsWith('data:image')) {
    const matches = screenshot.match(/^data:image\/(\w+);base64,(.+)$/);
    if (matches) {
      const ext = matches[1] === 'jpeg' ? 'jpg' : matches[1];
      const filename = `${Date.now()}_${require('crypto').randomBytes(4).toString('hex')}.${ext}`;
      screenshotPath = `screenshots/${filename}`;
      try {
        const dir = path.join(__dirname, 'data', 'screenshots');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, filename), Buffer.from(matches[2], 'base64'));
      } catch (e) {
        console.error('[report] 截图保存失败:', e.message);
        screenshotPath = ''; // 截图保存失败不阻断举报
      }
    }
  }
  await Report.create({ id: genId(), reporter: req.username, target, reason, reasonType: reasonType || 'other', screenshot: screenshotPath, status: 'pending', time: new Date().toISOString() });
  res.json({ ok: true });
});

// ==================== 撤回举报 ====================
app.post('/api/report/cancel', authMiddleware, async (req, res) => {
  const { reportId } = req.body || {};
  const result = await Report.findOneAndUpdate({ id: reportId, reporter: req.username, status: 'pending' }, { status: 'cancelled' });
  if (!result) return res.status(400).json({ error: '举报不存在或无法撤回' });
  res.json({ ok: true });
});

// ==================== 申诉 ====================
app.post('/api/appeal', authMiddleware, async (req, res) => {
  const { reportId, reason } = req.body || {};
  if (!reportId || !reason) return res.status(400).json({ error: '请填写申诉理由' });
  const report = await Report.findOne({ id: reportId });
  if (!report) return res.status(400).json({ error: '举报不存在' });
  if (report.target !== req.username) return res.status(400).json({ error: '只能申诉针对自己的举报' });
  const existing = await Appeal.findOne({ reportId });
  if (existing) return res.status(400).json({ error: '该举报已申诉过' });
  await Appeal.create({ id: genId(), reportId, username: req.username, reason, status: 'pending', time: new Date().toISOString() });
  res.json({ ok: true });
});

// ==================== 我的申诉 ====================
app.get('/api/appeal/mine', authMiddleware, async (req, res) => {
  const appeals = await Appeal.find({ username: req.username }).sort({ time: -1 }).limit(20).lean();
  res.json(appeals);
});

// ==================== 通知 ====================
app.get('/api/notifs', authMiddleware, async (req, res) => {
  const notifs = await Notification.find({ username: req.username }).sort({ time: -1 }).limit(30).lean();
  res.json({ notifs, unread: notifs.filter(n => !n.read).length });
});

app.post('/api/notifs/read', authMiddleware, async (req, res) => {
  const { notifId } = req.body || {};
  if (notifId) { await Notification.findOneAndUpdate({ id: notifId, username: req.username }, { read: true }); }
  else { await Notification.updateMany({ username: req.username }, { read: true }); }
  res.json({ ok: true });
});

// ==================== 私信 ====================
app.post('/api/dm/send', authMiddleware, async (req, res) => {
  const { to, content } = req.body || {};
  if (!to || !content || !content.trim()) return res.status(400).json({ error: '缺少收件人或内容' });
  if (isMuted(req.username)) return res.status(403).json({ error: '你已被临时禁言，请稍后再试' });
  if (to === req.username) return res.status(400).json({ error: '不能给自己发私信' });
  const target = await User.findOne({ username: to });
  if (!target) return res.status(400).json({ error: '收件人不存在' });
  const trimmed = content.trim();
  const filteredContent = filterSensitive(trimmed);
  if (filteredContent !== trimmed) addViolation(req.username);
  await DM.create({ id: genId(), from: req.username, to, content: filteredContent.substring(0, 500), read: false, time: new Date().toISOString() });
  res.json({ ok: true });
});

app.get('/api/dm/inbox', authMiddleware, async (req, res) => {
  const allDms = await DM.find({ $or: [{ from: req.username }, { to: req.username }] }).sort({ time: -1 }).lean();
  const conversations = new Map();
  for (const dm of allDms) {
    const other = dm.from === req.username ? dm.to : dm.from;
    if (!conversations.has(other)) conversations.set(other, { username: other, lastContent: dm.content, lastTime: dm.time, unread: 0 });
    if (dm.to === req.username && !dm.read) conversations.get(other).unread++;
  }
  res.json({ conversations: Array.from(conversations.values()) });
});

app.get('/api/dm/conversation/:username', authMiddleware, async (req, res) => {
  const messages = await DM.find({ $or: [{ from: req.username, to: req.params.username }, { from: req.params.username, to: req.username }] }).sort({ time: 1 }).lean();
  res.json({ messages });
});

app.post('/api/dm/read', authMiddleware, async (req, res) => {
  const { with: withUser } = req.body || {};
  if (!withUser) return res.status(400).json({ error: '缺少用户名' });
  await DM.updateMany({ from: withUser, to: req.username, read: false }, { read: true });
  res.json({ ok: true });
});

app.get('/api/dm/unread', authMiddleware, async (req, res) => {
  const count = await DM.countDocuments({ to: req.username, read: false });
  res.json({ count });
});

// ==================== 反馈系统 ====================
// 提交反馈
app.post('/api/feedback', authMiddleware, async (req, res) => {
  const { content } = req.body || {};
  if (!content || !content.trim()) return res.status(400).json({ error: '请输入反馈内容' });
  if (isMuted(req.username)) return res.status(403).json({ error: '你已被临时禁言，请稍后再试' });
  if (!(await verifyTurnstile(req.body.turnstileToken))) return res.status(400).json({ error: '人机验证失败，请重试' });
  const trimmed = content.trim();
  const filteredContent = filterSensitive(trimmed);
  if (filteredContent !== trimmed) addViolation(req.username);
  await Feedback.create({ id: genId(), from: req.username, content: filteredContent.substring(0, 1000), time: new Date().toISOString() });
  res.json({ ok: true });
});

// 查看我的反馈（含回复）
app.get('/api/feedback/mine', authMiddleware, async (req, res) => {
  const list = await Feedback.find({ from: req.username }).sort({ time: -1 }).limit(20).lean();
  res.json(list);
});

// ==================== WebSocket ====================
const WS_PING_INTERVAL = 30000;
const WS_PONG_TIMEOUT = 10000;

wss.on('connection', (ws) => {
  let currentRoom = null;
  let authenticated = false;

  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  const authTimer = setTimeout(() => {
    if (!authenticated) { ws.send(JSON.stringify({ type: 'error', msg: '认证超时' })); ws.close(); }
  }, 5000);

  ws.on('message', async (raw) => {
    try {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }

      if (msg.type === 'pong') { ws.isAlive = true; return; }
      if (msg.type !== 'join' && msg.type !== 'matchmake' && !authenticated) { ws.send(JSON.stringify({ type: 'error', msg: '未认证' })); return; }

      // ---- 在线匹配：token 认证 → 入队/配对；配对成功发 matched，由客户端发起 join 进房 ----
      if (msg.type === 'matchmake') {
        if (!msg.token || !msg.name) { ws.send(JSON.stringify({ type: 'error', msg: '请先登录' })); ws.close(); clearTimeout(authTimer); return; }
        try {
          const tokenDoc = await Token.findOne({ token: msg.token });
          if (!tokenDoc || tokenDoc.username !== msg.name) { ws.send(JSON.stringify({ type: 'error', msg: '认证失败' })); ws.close(); clearTimeout(authTimer); return; }
        } catch { ws.send(JSON.stringify({ type: 'error', msg: '认证失败' })); ws.close(); clearTimeout(authTimer); return; }
        authenticated = true; clearTimeout(authTimer);
        const ban = await isBanned(msg.name);
        if (ban.banned) { ws.send(JSON.stringify({ type: 'error', msg: '账号已被封禁' })); return; }
        ws._onlineUser = msg.name;
        if (!onlineUsers.has(msg.name)) onlineUsers.set(msg.name, new Set());
        onlineUsers.get(msg.name).add(ws);
        const gt = ['gomoku', 'go', 'chess', 'intl_chess'].includes(msg.gameType) ? msg.gameType : 'gomoku';
        let tSec = Math.floor(Number(msg.timerSeconds));
        if (!Number.isFinite(tSec) || tSec < 0 || (tSec > 0 && (tSec < 10 || tSec > 3600))) tSec = 0;
        dequeueWs(ws); // 同连接重新排队
        const now = Date.now();
        const alive = (matchQueue.get(gt) || []).filter(e => now - e.exp < 60000 && e.ws.readyState === 1);
        const opp = alive.find(e => e.ws !== ws);
        if (opp) {
          matchQueue.set(gt, alive.filter(e => e.ws !== opp));
          const roomId = 'mm_' + now.toString(36) + Math.random().toString(36).slice(2, 7);
          const payload = JSON.stringify({ type: 'matched', roomId, gameType: gt, timerSeconds: opp.timerSeconds || 0 });
          ws.send(payload); opp.ws.send(payload);
        } else {
          alive.push({ ws, exp: now + 60000, timerSeconds: tSec });
          matchQueue.set(gt, alive);
          ws.send(JSON.stringify({ type: 'matchmaking' }));
        }
        return;
      }
      if (msg.type === 'matchmake_cancel') {
        dequeueWs(ws);
        ws.send(JSON.stringify({ type: 'matchmake_cancelled' }));
        return;
      }

      if (msg.type === 'join') {
        if (msg.guest) {
          // ===== 免注册游客：仅人机、主动进房需人机验证、重连凭内存票据 =====
          const rejectJoin = (m) => { ws.send(JSON.stringify({ type: 'error', msg: m })); ws.close(); clearTimeout(authTimer); };
          if (msg.mode !== 'pve') return rejectJoin('游客仅支持人机对战');
          const normName = String(msg.name || '').trim().normalize('NFC');
          if (!/^[一-龥A-Za-z0-9_]{1,12}$/.test(normName)) return rejectJoin('昵称需为1-12位中英文/数字/下划线');
          if (await User.findOne({ username: normName })) return rejectJoin('昵称已被注册用户使用');
          const gGame = ['gomoku', 'go', 'chess', 'intl_chess'].includes(msg.gameType) ? msg.gameType : 'gomoku';
          if (msg.room !== gGame + '_gpve_' + normName) return rejectJoin('房间标识不合法');
          if (!['easy', 'medium', 'hard'].includes(msg.difficulty)) msg.difficulty = 'easy'; // 游客不支持动态档
          if (!TURNSTILE_SECRET_KEY) {
            issueGuestTicket(normName); // 未配置密钥：与 verifyTurnstile 一致恒过（本地开发）
          } else if (msg.turnstileToken) {
            if (!(await verifyTurnstile(String(msg.turnstileToken)))) return rejectJoin('人机验证失败，请重试');
            issueGuestTicket(normName);
          } else if (msg.guestTicket) {
            let stored = guestTickets.get(normName);
            if (stored && Date.now() > stored.exp) { guestTickets.delete(normName); stored = null; }
            const rm = rooms.get(msg.room);
            const graceSeat = rm && rm.graceTimer && rm.players.some(p => p.grace && rm.names[p.color] === normName);
            if (!stored || stored.ticket !== msg.guestTicket || !graceSeat) return rejectJoin('进入房间需人机验证');
            issueGuestTicket(normName); // 轮换，票据单次有效
          } else {
            return rejectJoin('进入房间需人机验证');
          }
          msg.name = normName;
          authenticated = true; clearTimeout(authTimer);
          ws._guest = true;
        } else {
          if (!msg.token) { ws.send(JSON.stringify({ type: 'error', msg: '请先登录' })); ws.close(); clearTimeout(authTimer); return; }
          try {
            const tokenDoc = await Token.findOne({ token: msg.token });
            if (!tokenDoc || tokenDoc.username !== msg.name) { ws.send(JSON.stringify({ type: 'error', msg: '认证失败' })); ws.close(); clearTimeout(authTimer); return; }
            authenticated = true; clearTimeout(authTimer);
          } catch { ws.send(JSON.stringify({ type: 'error', msg: '认证失败' })); ws.close(); clearTimeout(authTimer); return; }
        }

        const roomId = msg.room || 'default';
        const name = msg.name || '游客';
        const ban = await isBanned(name);
        if (ban.banned) {
          const timeInfo = ban.permanent ? '永久' : `还有${ban.daysLeft}天解封`;
          ws.send(JSON.stringify({ type: 'error', msg: `账号已被封禁：${ban.reason}（${timeInfo}）` }));
          return;
        }
        // 登记在线用户（多标签页用 Set 累积；游客不登记，避免与同名注册者纠缠）
        if (!ws._guest) {
          ws._onlineUser = name;
          if (!onlineUsers.has(name)) onlineUsers.set(name, new Set());
          onlineUsers.get(name).add(ws);
        }

        const gameType = ['gomoku', 'go', 'chess', 'intl_chess'].includes(msg.gameType) ? msg.gameType : 'gomoku';
        let timerSeconds = Math.floor(Number(msg.timerSeconds));
        if (!Number.isFinite(timerSeconds) || timerSeconds < 0 || (timerSeconds > 0 && (timerSeconds < 10 || timerSeconds > 3600))) timerSeconds = 0;

        let room = rooms.get(roomId);
        const isNewRoom = !room;
        if (isNewRoom) room = createRoom(roomId, gameType, timerSeconds, msg.mode, msg.difficulty, msg.forbidden);
        if (ws._guest) {
          // 房间隔离：游客只能进自己 gpve_ 房，且该房必须是游客人机房
          if (isNewRoom) room.guestMode = true;
          else if (!room.guestMode || room.mode !== 'pve') { ws.send(JSON.stringify({ type: 'error', msg: '房间不可用' })); ws.close(); return; }
        }

        // 清理断线的死连接后再判断房间人数（保留 AI 与断线宽限座位）
        if (!isNewRoom) {
          room.players = room.players.filter(p => p.isAI || p.grace || (p.ws && p.ws.readyState === 1));
          if (room.spectators) room.spectators = room.spectators.filter(s => s.ws && s.ws.readyState === 1);
          const aliveColors = room.players.map(p => p.color);
          if (!aliveColors.includes(1)) { delete room.names[1]; delete room.tokens[1]; }
          if (!aliveColors.includes(2)) { delete room.names[2]; delete room.tokens[2]; }
        }

        // 断线宽限期内本尊重连：恢复座位、取消判负计时
        if (!isNewRoom && msg.autoMode !== 'spectate' && room.graceTimer) {
          const seat = room.players.find(pp => pp.grace && room.names[pp.color] === name);
          if (seat) {
            seat.grace = false; seat.ws = ws;
            if (msg.token) room.tokens[seat.color] = msg.token;
            ws.send(JSON.stringify({ type: 'joined', color: seat.color, room: room.id, names: room.names, gameType: room.gameType, size: room.size, timerSeconds: room.timerSeconds, board: room.board, mode: room.mode, difficulty: room.difficulty, turn: room.turn, started: room.started, ...guestTicketPayload(ws, name) }));
            broadcast(room, { type: 'game_over', reason: '对局继续' });
            ws.send(JSON.stringify({ type: 'start', turn: room.turn }));
            if (!room.players.some(pp => pp.grace)) {
              clearTimeout(room.graceTimer); room.graceTimer = null;
              startTimer(room);
            }
            return;
          }
        }

        // 人机对战：个人房间，直接加入对局，不询问
        // 人人对战：房间未满 → 询问对局还是观战；已满 → 自动观战
        // 重连时根据 autoMode 直接处理
        const roomFull = room.players.length >= 2;
        if (msg.mode === 'pve') {
          rooms.set(roomId, room);
          await joinAsPlayer(ws, room, name, msg.token);
        } else if (msg.autoMode === 'play' && !roomFull) {
          rooms.set(roomId, room);
          await joinAsPlayer(ws, room, name, msg.token);
        } else if (msg.autoMode === 'spectate') {
          rooms.set(roomId, room);
          joinAsSpectator(ws, room, name);
        } else if (isNewRoom || !roomFull) {
          ws._pendingJoin = { roomId, name, gameType, timerSeconds, mode: msg.mode, difficulty: msg.difficulty, forbidden: msg.forbidden, token: msg.token, isNewRoom };
          ws.send(JSON.stringify({ type: 'join_ask', occupied: room.players.length, isNewRoom }));
        } else {
          rooms.set(roomId, room);
          joinAsSpectator(ws, room, name);
        }
        return;
      }

      if (msg.type === 'join_confirm' && ws._pendingJoin) {
        const pj = ws._pendingJoin;
        ws._pendingJoin = null;
        let room = rooms.get(pj.roomId);
        if (!room) room = createRoom(pj.roomId, pj.gameType, pj.timerSeconds, pj.mode, pj.difficulty, pj.forbidden);
        rooms.set(pj.roomId, room);
        if (msg.action === 'spectate') {
          joinAsSpectator(ws, room, pj.name);
        } else {
          await joinAsPlayer(ws, room, pj.name, pj.token);
        }
        return;
      }

    if (msg.type === 'choose_first') {
      const room = findRoomByWs(ws);
      if (!room || !room.choosing) return;
      const chooseColor = getPlayerColor(room, ws);
      if (chooseColor !== 1 && chooseColor !== 2) return;
      // PvP 由座位1选择；PvE 由入座的人类玩家选择（重开后其座位可能是2）
      if (room.mode !== 'pve' && chooseColor !== 1) return;
      room.choosing = false;
      if (msg.swap) {
        const p1 = room.players.find(p => p.color === 1);
        const p2 = room.players.find(p => p.color === 2);
        const tmpN = room.names[1], tmpT = room.tokens[1];
        p1.color = 2; p2.color = 1;
        room.names[1] = room.names[2]; room.names[2] = tmpN;
        room.tokens[1] = room.tokens[2]; room.tokens[2] = tmpT;
        ws.send(JSON.stringify({ type: 'color_swapped', color: 2 }));
        if (p2.ws) p2.ws.send(JSON.stringify({ type: 'color_swapped', color: 1 }));
        broadcast(room, { type: 'names', names: room.names, gameType: room.gameType });
        if (room.mode === 'pve' && room.aiColor) {
          room.aiColor = room.aiColor === 1 ? 2 : 1;
        }
      }
      // 动态Elo：每局开局按玩家当前积分重新定档（含换边后）
      if (room.mode === 'pve' && room.difficulty === 'dynamic') {
        await resolveAiLevel(room);
        if (room.aiColor) {
          room.names[room.aiColor] = aiNameOf(room.aiLevel);
          broadcast(room, { type: 'names', names: room.names, gameType: room.gameType });
        }
      }
      room.turn = 1; room.moveCount = 0;
      broadcast(room, { type: 'start', turn: 1 });
      startTimer(room);
      // 五子棋AI先手
      if (room.mode === 'pve' && room.aiColor === 1 && room.gameType === 'gomoku') {
        const gen = room.ply;
        setTimeout(() => {
          if (room.gameOver || room.ply !== gen || room.turn !== room.aiColor) return;
          const aiMove = gomokuAI(room.board, room.aiColor, room.difficulty, room.size, room.forbidden);
          if (aiMove) {
            const [aiR, aiC] = aiMove;
            if (room.forbidden && room.aiColor === 1) {
              const forbidden = isForbiddenMove(room.board, aiR, aiC, room.aiColor);
              if (forbidden) {
                room.gameOver = true; stopTimer(room);
                const humanColor = room.aiColor === 1 ? 2 : 1;
                const wName = room.names[humanColor], lName = room.names[room.aiColor];
                broadcast(room, { type: 'game_over', winner: humanColor, reason: `AI禁手：${forbidden.type}，判负`, winnerName: wName, loserName: lName });
                if (wName && lName && wName !== lName) persistGame(room, wName, lName, room.moveCount, room.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'gomoku');
                cleanupRoom(room);
                return;
              }
            }
            room.moveHistory.push({ type: 'move', r: aiR, c: aiC, color: room.aiColor, board: room.board.map(row => [...row]) });
            room.board[aiR][aiC] = room.aiColor;
            room.moveCount++; room.lastMove = [aiR, aiC];
            const aiWin = checkGomokuWin(room.board, aiR, aiC, room.aiColor);
            room.turn = room.aiColor === 1 ? 2 : 1;
            broadcast(room, { type: 'move', r: aiR, c: aiC, color: room.aiColor, turn: room.turn, win: aiWin ? room.aiColor : 0, lastMove: [aiR, aiC] });
            if (aiWin) {
              room.gameOver = true; stopTimer(room);
              const humanColor = room.aiColor === 1 ? 2 : 1;
              const wName = room.names[room.aiColor], lName = room.names[humanColor];
              broadcast(room, { type: 'game_over', winner: room.aiColor, reason: '五子连珠', winnerName: wName, loserName: lName });
              if (wName && lName && wName !== lName) persistGame(room, wName, lName, room.moveCount, room.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'gomoku');
              cleanupRoom(room);
            }
          }
        }, 500);
      }
      // 象棋AI先手
      if (room.mode === 'pve' && room.aiColor === 1 && room.gameType === 'chess') {
        const gen = room.ply;
        setTimeout(() => {
          if (room.gameOver || room.ply !== gen || room.turn !== room.aiColor) return;
          const aiMove = chessAI(room.board, room.aiColor, room.difficulty);
          if (aiMove) {
            const [aiFr, aiFc, aiTr, aiTc] = aiMove;
            const aiPiece = room.board[aiFr][aiFc]; const aiCaptured = room.board[aiTr][aiTc];
            const aiSaved = room.board.map(row => [...row]);
            room.board[aiTr][aiTc] = aiPiece; room.board[aiFr][aiFc] = '';
            room.moveHistory.push({ type: 'move', fr: aiFr, fc: aiFc, tr: aiTr, tc: aiTc, color: room.aiColor, captured: aiCaptured, board: aiSaved });
            room.lastMove = [aiTr, aiTc]; room.moveCount++;
            const aiOpponent = room.aiColor === 1 ? 2 : 1; room.turn = aiOpponent;
            broadcast(room, { type: 'move', fr: aiFr, fc: aiFc, tr: aiTr, tc: aiTc, color: room.aiColor, turn: room.turn, captured: aiCaptured, lastMove: [aiTr, aiTc], board: room.board });
          }
        }, 500);
      }
      // 国际象棋AI先手
      if (room.mode === 'pve' && room.aiColor === 1 && room.gameType === 'intl_chess') {
        const gen = room.ply;
        setTimeout(() => {
          if (room.gameOver || room.ply !== gen || room.turn !== room.aiColor) return;
          const aiMove = intlGetAIMove(room.board, room.aiLevel || room.difficulty, room.intlLastMove, room.aiColor);
          if (aiMove) {
            const { fr: aiFr, fc: aiFc, tr: aiTr, tc: aiTc, special: aiSpecial } = aiMove;
            const aiSaved = room.board.map(row => [...row]);
            const aiPrevIntl = room.intlLastMove;
            const aiPiece = room.board[aiFr][aiFc];
            const { captured: aiCaptured, newLastMove: aiLastMove } = makeIntlMove(room.board, aiFr, aiFc, aiTr, aiTc, aiSpecial, room.intlLastMove);
            room.intlLastMove = aiLastMove;
            room.lastMove = [aiTr, aiTc]; room.moveCount++;
            room.turn = room.aiColor === 1 ? 2 : 1;
            const aiDraw = intlUpdateDrawState(room, aiPiece, aiCaptured, aiSpecial);
            room.moveHistory.push({ type: 'move', fr: aiFr, fc: aiFc, tr: aiTr, tc: aiTc, special: aiSpecial, color: room.aiColor, captured: aiCaptured, board: aiSaved, prevIntl: aiPrevIntl, intlHalfmoveBefore: aiDraw.halfBefore, posKey: aiDraw.posKey });
            broadcast(room, { type: 'move', fr: aiFr, fc: aiFc, tr: aiTr, tc: aiTc, special: aiSpecial, color: room.aiColor, turn: room.turn, captured: aiCaptured, lastMove: [aiTr, aiTc], board: room.board });
          }
        }, 500);
      }
      // 围棋AI先手
      if (room.mode === 'pve' && room.aiColor === 1 && room.gameType === 'go') {
        const gen = room.ply;
        setTimeout(() => {
          if (room.gameOver || room.ply !== gen || room.turn !== room.aiColor) return;
          const aiMove = goAI(room.board, room.aiColor, room.difficulty, room.size);
          if (aiMove) {
            const [aiR, aiC] = aiMove;
            const aiTestBoard = room.board.map(row => [...row]);
            aiTestBoard[aiR][aiC] = room.aiColor;
            const aiResult = goRemoveCaptures(aiTestBoard, aiR, aiC, room.aiColor, room.size);
            const koBlocked = room.keyBeforeLast && boardKey(aiTestBoard) === room.keyBeforeLast;
            if (aiResult !== -1 && !koBlocked) {
              const aiOldKey = boardKey(room.board);
              room.moveHistory.push({ type: 'move', r: aiR, c: aiC, color: room.aiColor, board: room.board.map(row => [...row]), goCaptures: [...room.goCaptures], keyBeforeLast: room.keyBeforeLast });
              room.board[aiR][aiC] = room.aiColor;
              goRemoveCaptures(room.board, aiR, aiC, room.aiColor, room.size);
              room.keyBeforeLast = aiOldKey;
              room.goCaptures[room.aiColor - 1] += aiResult;
              room.lastMove = [aiR, aiC]; room.moveCount++; room.passCount = 0;
              room.turn = room.aiColor === 1 ? 2 : 1;
              broadcast(room, { type: 'move', r: aiR, c: aiC, color: room.aiColor, turn: room.turn, lastMove: [aiR, aiC], goCaptures: room.goCaptures, board: room.board.map(row => [...row]) });
            }
          }
        }, 500);
      }
    }

    // ==================== 走棋 ====================
    if (msg.type === 'move') {
      const currentRoom = findRoomByWs(ws);
      if (!currentRoom || currentRoom.gameOver) return;
      if (!currentRoom.started || currentRoom.choosing) return;
      if (currentRoom.players.some(p => p.grace)) return; // 断线宽限期内对局暂停
      const myColor = getPlayerColor(currentRoom, ws);
      if (currentRoom.turn !== myColor) return;

      if (currentRoom.gameType === 'gomoku') {
        const { r, c } = msg;
        if (r < 0 || r >= currentRoom.size || c < 0 || c >= currentRoom.size) return;
        if (currentRoom.board[r][c] !== 0) return;
        // 禁手检查（只对黑棋生效）
        if (currentRoom.forbidden && myColor === 1) {
          const forbidden = isForbiddenMove(currentRoom.board, r, c, myColor);
          if (forbidden) {
            // 禁手直接判负
            currentRoom.gameOver = true; stopTimer(currentRoom);
            const winner = 2;
            const wName = currentRoom.names[winner], lName = currentRoom.names[myColor];
            broadcast(currentRoom, { type: 'game_over', winner, reason: `黑棋禁手：${forbidden.type}，判负`, winnerName: wName, loserName: lName });
            if (wName && lName && wName !== lName) persistGame(currentRoom, wName, lName, currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'gomoku');
            cleanupRoom(currentRoom);
            return;
          }
        }
        currentRoom.moveHistory.push({ type: 'move', r, c, color: myColor, board: currentRoom.board.map(row => [...row]) });
        currentRoom.board[r][c] = myColor;
        currentRoom.moveCount++; currentRoom.lastMove = [r, c];
        const win = checkGomokuWin(currentRoom.board, r, c, myColor);
        currentRoom.turn = myColor === 1 ? 2 : 1;
        broadcast(currentRoom, { type: 'move', r, c, color: myColor, turn: currentRoom.turn, win: win ? myColor : 0, lastMove: [r, c] });
        if (win) {
          currentRoom.gameOver = true; stopTimer(currentRoom);
          const wName = currentRoom.names[myColor], lName = currentRoom.names[myColor === 1 ? 2 : 1];
          broadcast(currentRoom, { type: 'game_over', winner: myColor, reason: '五子连珠', winnerName: wName, loserName: lName });
          console.log('五子棋游戏结束:', { wName, lName, myColor, names: currentRoom.names });
          if (wName && lName && wName !== lName) {
            persistGame(currentRoom, wName, lName, currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'gomoku');
          } else {
            console.log('五子棋跳过recordGame:', { wName, lName });
          }
          cleanupRoom(currentRoom);
        } else if (currentRoom.moveCount >= currentRoom.size * currentRoom.size) {
          // 满盘无五连：和棋
          currentRoom.gameOver = true; stopTimer(currentRoom);
          broadcast(currentRoom, { type: 'game_over', winner: 0, reason: '满盘无五连，和棋', winnerName: '平局', loserName: '' });
          persistDraw(currentRoom, currentRoom.names[1], currentRoom.names[2], currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'gomoku');
          cleanupRoom(currentRoom);
        } else if (currentRoom.mode === 'pve' && currentRoom.turn === currentRoom.aiColor) {
          const gen = currentRoom.ply;
          setTimeout(() => {
            if (currentRoom.gameOver || currentRoom.ply !== gen || currentRoom.turn !== currentRoom.aiColor) return;
            const aiMove = gomokuAI(currentRoom.board, currentRoom.aiColor, currentRoom.difficulty, currentRoom.size, currentRoom.forbidden);
            if (aiMove) {
              const [aiR, aiC] = aiMove;
              // AI禁手检查（只对黑棋生效）
              if (currentRoom.forbidden && currentRoom.aiColor === 1) {
                const forbidden = isForbiddenMove(currentRoom.board, aiR, aiC, currentRoom.aiColor);
                if (forbidden) {
                  currentRoom.gameOver = true; stopTimer(currentRoom);
                  const humanColor = currentRoom.aiColor === 1 ? 2 : 1;
                  const wName = currentRoom.names[humanColor], lName = currentRoom.names[currentRoom.aiColor];
                  broadcast(currentRoom, { type: 'game_over', winner: humanColor, reason: `AI禁手：${forbidden.type}，判负`, winnerName: wName, loserName: lName });
                  if (wName && lName && wName !== lName) persistGame(currentRoom, wName, lName, currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'gomoku');
                  cleanupRoom(currentRoom);
                  return;
                }
              }
              currentRoom.moveHistory.push({ type: 'move', r: aiR, c: aiC, color: currentRoom.aiColor, board: currentRoom.board.map(row => [...row]) });
              currentRoom.board[aiR][aiC] = currentRoom.aiColor;
              currentRoom.moveCount++; currentRoom.lastMove = [aiR, aiC];
              const aiWin = checkGomokuWin(currentRoom.board, aiR, aiC, currentRoom.aiColor);
              currentRoom.turn = currentRoom.aiColor === 1 ? 2 : 1;
              broadcast(currentRoom, { type: 'move', r: aiR, c: aiC, color: currentRoom.aiColor, turn: currentRoom.turn, win: aiWin ? currentRoom.aiColor : 0, lastMove: [aiR, aiC] });
              if (aiWin) {
                currentRoom.gameOver = true; stopTimer(currentRoom);
                const humanColor = currentRoom.aiColor === 1 ? 2 : 1;
                const wName = currentRoom.names[currentRoom.aiColor], lName = currentRoom.names[humanColor];
                broadcast(currentRoom, { type: 'game_over', winner: currentRoom.aiColor, reason: '五子连珠', winnerName: wName, loserName: lName });
                if (wName && lName && wName !== lName) persistGame(currentRoom, wName, lName, currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'gomoku');
                cleanupRoom(currentRoom);
              } else if (currentRoom.moveCount >= currentRoom.size * currentRoom.size) {
                currentRoom.gameOver = true; stopTimer(currentRoom);
                broadcast(currentRoom, { type: 'game_over', winner: 0, reason: '满盘无五连，和棋', winnerName: '平局', loserName: '' });
                persistDraw(currentRoom, currentRoom.names[1], currentRoom.names[2], currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'gomoku');
                cleanupRoom(currentRoom);
              }
            }
          }, 500);
        }
      } else if (currentRoom.gameType === 'go') {
        const { r, c } = msg;
        if (r < 0 || r >= currentRoom.size || c < 0 || c >= currentRoom.size) return;
        if (currentRoom.board[r][c] !== 0) return;
        const testBoard = currentRoom.board.map(row => [...row]);
        testBoard[r][c] = myColor;
        const result = goRemoveCaptures(testBoard, r, c, myColor, currentRoom.size);
        if (result === -1) return;
        // 简单劫：新棋面不得与上一手落子前的棋面相同
        if (currentRoom.keyBeforeLast && boardKey(testBoard) === currentRoom.keyBeforeLast) {
          return ws.send(JSON.stringify({ type: 'error', msg: '劫争：不能立即提回' }));
        }
        const oldKey = boardKey(currentRoom.board);
        currentRoom.moveHistory.push({ type: 'move', r, c, color: myColor, board: currentRoom.board.map(row => [...row]), goCaptures: [...currentRoom.goCaptures], keyBeforeLast: currentRoom.keyBeforeLast });
        currentRoom.board[r][c] = myColor;
        goRemoveCaptures(currentRoom.board, r, c, myColor, currentRoom.size);
        currentRoom.keyBeforeLast = oldKey;
        const opponent = myColor === 1 ? 2 : 1;
        currentRoom.goCaptures[myColor - 1] += result;
        currentRoom.lastMove = [r, c]; currentRoom.moveCount++; currentRoom.passCount = 0;
        currentRoom.turn = opponent;
        broadcast(currentRoom, { type: 'move', r, c, color: myColor, turn: currentRoom.turn, lastMove: [r, c], goCaptures: currentRoom.goCaptures, board: currentRoom.board.map(row => [...row]) });
        if (currentRoom.mode === 'pve' && currentRoom.turn === currentRoom.aiColor) {
          const gen = currentRoom.ply;
          setTimeout(() => {
            if (currentRoom.gameOver || currentRoom.ply !== gen || currentRoom.turn !== currentRoom.aiColor) return;
            let aiMove = goAI(currentRoom.board, currentRoom.aiColor, currentRoom.difficulty, currentRoom.size);
            let aiResult = 0;
            if (aiMove) {
              const [aiR, aiC] = aiMove;
              const aiTestBoard = currentRoom.board.map(row => [...row]);
              aiTestBoard[aiR][aiC] = currentRoom.aiColor;
              aiResult = goRemoveCaptures(aiTestBoard, aiR, aiC, currentRoom.aiColor, currentRoom.size);
              // 自杀或劫争着法，改为pass
              if (aiResult === -1) aiMove = null;
              else if (currentRoom.keyBeforeLast && boardKey(aiTestBoard) === currentRoom.keyBeforeLast) aiMove = null;
            }
            if (aiMove) {
              const [aiR, aiC] = aiMove;
              const aiOldKey = boardKey(currentRoom.board);
              currentRoom.moveHistory.push({ type: 'move', r: aiR, c: aiC, color: currentRoom.aiColor, board: currentRoom.board.map(row => [...row]), goCaptures: [...currentRoom.goCaptures], keyBeforeLast: currentRoom.keyBeforeLast });
              currentRoom.board[aiR][aiC] = currentRoom.aiColor;
              goRemoveCaptures(currentRoom.board, aiR, aiC, currentRoom.aiColor, currentRoom.size);
              currentRoom.keyBeforeLast = aiOldKey;
              currentRoom.goCaptures[currentRoom.aiColor - 1] += aiResult;
              currentRoom.lastMove = [aiR, aiC]; currentRoom.moveCount++; currentRoom.passCount = 0;
              currentRoom.turn = currentRoom.aiColor === 1 ? 2 : 1;
              broadcast(currentRoom, { type: 'move', r: aiR, c: aiC, color: currentRoom.aiColor, turn: currentRoom.turn, lastMove: [aiR, aiC], goCaptures: currentRoom.goCaptures, board: currentRoom.board.map(row => [...row]) });
            } else {
              currentRoom.passCount++; currentRoom.moveHistory.push({ type: 'pass', color: currentRoom.aiColor, keyBeforeLast: currentRoom.keyBeforeLast, passCount: currentRoom.passCount });
              currentRoom.turn = currentRoom.aiColor === 1 ? 2 : 1;
              broadcast(currentRoom, { type: 'pass', color: currentRoom.aiColor, turn: currentRoom.turn, board: currentRoom.board.map(row => [...row]) });
              if (currentRoom.passCount >= 2) {
                currentRoom.gameOver = true; stopTimer(currentRoom);
                const territory = goCountTerritory(currentRoom.board, currentRoom.size);
                const black = currentRoom.goCaptures[0] + territory.black, white = currentRoom.goCaptures[1] + territory.white;
                let winner, reason;
                if (black > white) { winner = 1; reason = `黑方 ${black} 目 vs 白方 ${white} 目，黑方胜`; }
                else if (white > black) { winner = 2; reason = `白方 ${white} 目 vs 黑方 ${black} 目，白方胜`; }
                else { winner = 0; reason = `黑方 ${black} 目 vs 白方 ${white} 目，平局`; }
                const wName = winner === 0 ? '平局' : currentRoom.names[winner] || '';
                const lName = winner === 0 ? '' : currentRoom.names[winner === 1 ? 2 : 1] || '';
                broadcast(currentRoom, { type: 'game_over', winner, reason, winnerName: wName, loserName: lName, black, white });
                if (winner !== 0 && wName && lName && wName !== lName) persistGame(currentRoom, wName, lName, currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'go');
                else if (winner === 0) persistDraw(currentRoom, currentRoom.names[1], currentRoom.names[2], currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'go');
                cleanupRoom(currentRoom);
              }
            }
          }, 500);
        }
      } else if (currentRoom.gameType === 'chess') {
        const { fr, fc, tr, tc } = msg;
        if (fr < 0 || fr >= 10 || fc < 0 || fc >= 9 || tr < 0 || tr >= 10 || tc < 0 || tc >= 9) return;
        const piece = currentRoom.board[fr][fc];
        if (!piece) return ws.send(JSON.stringify({ type: 'error', msg: '没有棋子' }));
        const pieceColor = piece === piece.toUpperCase() ? 2 : 1;
        if (pieceColor !== myColor) return ws.send(JSON.stringify({ type: 'error', msg: '不是你的棋子' }));
        const moves = getChessMoves(currentRoom.board, fr, fc);
        if (!moves.some(([mr, mc]) => mr === tr && mc === tc)) return ws.send(JSON.stringify({ type: 'error', msg: '不能这样走' }));
        const saved = currentRoom.board.map(row => [...row]);
        const captured = currentRoom.board[tr][tc];
        currentRoom.board[tr][tc] = piece; currentRoom.board[fr][fc] = '';
        if (chessInCheck(currentRoom.board, myColor)) {
          currentRoom.board[fr][fc] = piece; currentRoom.board[tr][tc] = captured;
          return ws.send(JSON.stringify({ type: 'error', msg: '不能送将' }));
        }
        currentRoom.moveHistory.push({ type: 'move', fr, fc, tr, tc, color: myColor, captured, board: saved });
        currentRoom.lastMove = [tr, tc]; currentRoom.moveCount++;
        const opponent = myColor === 1 ? 2 : 1; currentRoom.turn = opponent;
        broadcast(currentRoom, { type: 'move', fr, fc, tr, tc, color: myColor, turn: currentRoom.turn, captured, lastMove: [tr, tc], board: currentRoom.board });
        if (!chessHasLegalMove(currentRoom.board, opponent)) {
          currentRoom.gameOver = true; stopTimer(currentRoom);
          const wName = currentRoom.names[myColor], lName = currentRoom.names[opponent];
          broadcast(currentRoom, { type: 'game_over', winner: myColor, reason: chessInCheck(currentRoom.board, opponent) ? '将杀' : '困毙', winnerName: wName, loserName: lName });
          if (wName && lName && wName !== lName) persistGame(currentRoom, wName, lName, currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, color: m.color, special: m.special })), 'chess');
          cleanupRoom(currentRoom);
        } else if (currentRoom.mode === 'pve' && currentRoom.turn === currentRoom.aiColor) {
          const gen = currentRoom.ply;
          setTimeout(() => {
            if (currentRoom.gameOver || currentRoom.ply !== gen || currentRoom.turn !== currentRoom.aiColor) return;
            const aiMove = chessAI(currentRoom.board, currentRoom.aiColor, currentRoom.difficulty);
            if (aiMove) {
              const [aiFr, aiFc, aiTr, aiTc] = aiMove;
              const aiPiece = currentRoom.board[aiFr][aiFc]; const aiCaptured = currentRoom.board[aiTr][aiTc];
              const aiSaved = currentRoom.board.map(row => [...row]);
              currentRoom.board[aiTr][aiTc] = aiPiece; currentRoom.board[aiFr][aiFc] = '';
              currentRoom.moveHistory.push({ type: 'move', fr: aiFr, fc: aiFc, tr: aiTr, tc: aiTc, color: currentRoom.aiColor, captured: aiCaptured, board: aiSaved });
              currentRoom.lastMove = [aiTr, aiTc]; currentRoom.moveCount++;
              currentRoom.turn = currentRoom.aiColor === 1 ? 2 : 1;
              broadcast(currentRoom, { type: 'move', fr: aiFr, fc: aiFc, tr: aiTr, tc: aiTc, color: currentRoom.aiColor, turn: currentRoom.turn, captured: aiCaptured, lastMove: [aiTr, aiTc], board: currentRoom.board });
              if (!chessHasLegalMove(currentRoom.board, currentRoom.turn)) {
                currentRoom.gameOver = true; stopTimer(currentRoom);
                const wName = currentRoom.names[currentRoom.aiColor], lName = currentRoom.names[currentRoom.turn];
                broadcast(currentRoom, { type: 'game_over', winner: currentRoom.aiColor, reason: chessInCheck(currentRoom.board, currentRoom.turn) ? '将杀' : '困毙', winnerName: wName, loserName: lName });
                if (wName && lName && wName !== lName) persistGame(currentRoom, wName, lName, currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, color: m.color, special: m.special })), 'chess');
                cleanupRoom(currentRoom);
              }
            }
          }, 500);
        }
      } else if (currentRoom.gameType === 'intl_chess') {
        const { fr, fc, tr, tc, special } = msg;
        if (fr < 0 || fr >= 8 || fc < 0 || fc >= 8 || tr < 0 || tr >= 8 || tc < 0 || tc >= 8) return;
        const piece = currentRoom.board[fr][fc];
        if (!piece) return ws.send(JSON.stringify({ type: 'error', msg: '没有棋子' }));
        const pieceColor = intlPieceColor(piece);
        if (pieceColor !== myColor) return ws.send(JSON.stringify({ type: 'error', msg: '不是你的棋子' }));
        const legalMoves = getIntlChessLegalMoves(currentRoom.board, fr, fc, currentRoom.intlLastMove);
        // 客户端只发坐标、不带 special：按目标格匹配（升变/易位/吃过路兵的走法都带 special），
        // 同一目标格有多个候选（升变四选一）时优先取客户端指定的 special，否则默认后
        const candidates = legalMoves.filter(([mr, mc]) => mr === tr && mc === tc);
        const validMove = candidates.length === 0 ? null
          : candidates.length === 1 ? candidates[0]
          : (candidates.find(([, , sp]) => special != null && special !== '' && String(sp).toLowerCase() === String(special).toLowerCase()) || candidates[0]);
        if (!validMove) return ws.send(JSON.stringify({ type: 'error', msg: '不能这样走' }));
        const saved = currentRoom.board.map(row => [...row]);
        const prevIntl = currentRoom.intlLastMove;
        const { captured, newLastMove } = makeIntlMove(currentRoom.board, fr, fc, tr, tc, validMove[2], currentRoom.intlLastMove);
        currentRoom.intlLastMove = newLastMove;
        currentRoom.lastMove = [tr, tc]; currentRoom.moveCount++;
        const opponent = myColor === 1 ? 2 : 1; currentRoom.turn = opponent;
        // 和棋计数：半回合计数、局面重复、子力不足
        const draw = intlUpdateDrawState(currentRoom, piece, captured, validMove[2]);
        currentRoom.moveHistory.push({ type: 'move', fr, fc, tr, tc, special: validMove[2], color: myColor, captured, board: saved, prevIntl, intlHalfmoveBefore: draw.halfBefore, posKey: draw.posKey });
        broadcast(currentRoom, { type: 'move', fr, fc, tr, tc, special: validMove[2], color: myColor, turn: currentRoom.turn, captured, lastMove: [tr, tc], board: currentRoom.board });
        // 检查将杀/逼和/将军/和棋
        const check = intlCheck(currentRoom.board, opponent);
        const checkmate = intlCheckmate(currentRoom.board, opponent, currentRoom.intlLastMove);
        const stalemate = intlStalemate(currentRoom.board, opponent, currentRoom.intlLastMove);
        if (checkmate || stalemate) {
          currentRoom.gameOver = true; stopTimer(currentRoom);
          const wName = currentRoom.names[myColor], lName = currentRoom.names[opponent];
          const reason = checkmate ? '将杀' : '逼和（平局）';
          const winner = checkmate ? myColor : 0;
          broadcast(currentRoom, { type: 'game_over', winner, reason, winnerName: wName, loserName: lName });
          // 将杀记录胜负；逼和为平局记录和棋
          if (checkmate && wName && lName && wName !== lName) {
            persistGame(currentRoom, wName, lName, currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, color: m.color, special: m.special })), 'intl_chess');
          } else if (!checkmate) {
            persistDraw(currentRoom, currentRoom.names[1], currentRoom.names[2], currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, color: m.color, special: m.special })), 'intl_chess');
          }
          cleanupRoom(currentRoom);
        } else if (draw.drawReason) {
          currentRoom.gameOver = true; stopTimer(currentRoom);
          broadcast(currentRoom, { type: 'game_over', winner: 0, reason: draw.drawReason });
          persistDraw(currentRoom, currentRoom.names[1], currentRoom.names[2], currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, color: m.color, special: m.special })), 'intl_chess');
          cleanupRoom(currentRoom);
        } else {
          if (check) broadcast(currentRoom, { type: 'chat', color: 0, text: '将军！' });
          // AI走棋
          if (currentRoom.mode === 'pve' && currentRoom.turn === currentRoom.aiColor) {
            const gen = currentRoom.ply;
            setTimeout(() => {
              if (currentRoom.gameOver || currentRoom.ply !== gen || currentRoom.turn !== currentRoom.aiColor) return;
              const aiMove = intlGetAIMove(currentRoom.board, currentRoom.aiLevel || currentRoom.difficulty, currentRoom.intlLastMove, currentRoom.aiColor);
              if (aiMove) {
                const { fr: aiFr, fc: aiFc, tr: aiTr, tc: aiTc, special: aiSpecial } = aiMove;
                const aiSaved = currentRoom.board.map(row => [...row]);
                const aiPrevIntl = currentRoom.intlLastMove;
                const aiPiece = currentRoom.board[aiFr][aiFc];
                const { captured: aiCaptured, newLastMove: aiLastMove } = makeIntlMove(currentRoom.board, aiFr, aiFc, aiTr, aiTc, aiSpecial, currentRoom.intlLastMove);
                currentRoom.intlLastMove = aiLastMove;
                currentRoom.lastMove = [aiTr, aiTc]; currentRoom.moveCount++;
                currentRoom.turn = currentRoom.aiColor === 1 ? 2 : 1;
                const aiDraw = intlUpdateDrawState(currentRoom, aiPiece, aiCaptured, aiSpecial);
                currentRoom.moveHistory.push({ type: 'move', fr: aiFr, fc: aiFc, tr: aiTr, tc: aiTc, special: aiSpecial, color: currentRoom.aiColor, captured: aiCaptured, board: aiSaved, prevIntl: aiPrevIntl, intlHalfmoveBefore: aiDraw.halfBefore, posKey: aiDraw.posKey });
                broadcast(currentRoom, { type: 'move', fr: aiFr, fc: aiFc, tr: aiTr, tc: aiTc, special: aiSpecial, color: currentRoom.aiColor, turn: currentRoom.turn, captured: aiCaptured, lastMove: [aiTr, aiTc], board: currentRoom.board });
                const aiCheck = intlCheck(currentRoom.board, currentRoom.turn);
                const aiCheckmate = intlCheckmate(currentRoom.board, currentRoom.turn, currentRoom.intlLastMove);
                const aiStalemate = intlStalemate(currentRoom.board, currentRoom.turn, currentRoom.intlLastMove);
                if (aiCheckmate || aiStalemate) {
                  currentRoom.gameOver = true; stopTimer(currentRoom);
                  const wName = currentRoom.names[currentRoom.aiColor], lName = currentRoom.names[currentRoom.turn];
                  const reason = aiCheckmate ? '将杀' : '逼和（平局）';
                  const winner = aiCheckmate ? currentRoom.aiColor : 0;
                  broadcast(currentRoom, { type: 'game_over', winner, reason, winnerName: wName, loserName: lName });
                  if (aiCheckmate && wName && lName && wName !== lName) persistGame(currentRoom, wName, lName, currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, color: m.color, special: m.special })), 'intl_chess');
                  else if (!aiCheckmate) persistDraw(currentRoom, currentRoom.names[1], currentRoom.names[2], currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, color: m.color, special: m.special })), 'intl_chess');
                  cleanupRoom(currentRoom);
                } else if (aiDraw.drawReason) {
                  currentRoom.gameOver = true; stopTimer(currentRoom);
                  broadcast(currentRoom, { type: 'game_over', winner: 0, reason: aiDraw.drawReason });
                  persistDraw(currentRoom, currentRoom.names[1], currentRoom.names[2], currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, color: m.color, special: m.special })), 'intl_chess');
                  cleanupRoom(currentRoom);
                } else if (aiCheck) {
                  broadcast(currentRoom, { type: 'chat', color: 0, text: '将军！' });
                }
              }
            }, 500);
          }
        }
      }
    }

    // ==================== 围棋Pass ====================
    if (msg.type === 'pass') {
      const currentRoom = findRoomByWs(ws);
      if (!currentRoom || currentRoom.gameOver || currentRoom.gameType !== 'go') return;
      if (!currentRoom.started || currentRoom.choosing) return; // 选先手阶段不计对局
      if (currentRoom.players.some(p => p.grace)) return;
      const myColor = getPlayerColor(currentRoom, ws);
      if (currentRoom.turn !== myColor) return;
      currentRoom.passCount++; currentRoom.moveHistory.push({ type: 'pass', color: myColor, keyBeforeLast: currentRoom.keyBeforeLast, passCount: currentRoom.passCount });
      currentRoom.turn = myColor === 1 ? 2 : 1;
      broadcast(currentRoom, { type: 'pass', color: myColor, turn: currentRoom.turn, board: currentRoom.board.map(row => [...row]) });
      if (currentRoom.passCount >= 2) {
        currentRoom.gameOver = true; stopTimer(currentRoom);
        const territory = goCountTerritory(currentRoom.board, currentRoom.size);
        const black = currentRoom.goCaptures[0] + territory.black, white = currentRoom.goCaptures[1] + territory.white;
        let winner, reason;
        if (black > white) { winner = 1; reason = `黑方 ${black} 目 vs 白方 ${white} 目，黑方胜`; }
        else if (white > black) { winner = 2; reason = `白方 ${white} 目 vs 黑方 ${black} 目，白方胜`; }
        else { winner = 0; reason = `黑方 ${black} 目 vs 白方 ${white} 目，平局`; }
        const wName = winner === 0 ? '平局' : currentRoom.names[winner] || '';
        const lName = winner === 0 ? '' : currentRoom.names[winner === 1 ? 2 : 1] || '';
        broadcast(currentRoom, { type: 'game_over', winner, reason, winnerName: wName, loserName: lName, black, white });
        if (winner !== 0 && wName && lName && wName !== lName) persistGame(currentRoom, wName, lName, currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'go');
        else if (winner === 0) persistDraw(currentRoom, currentRoom.names[1], currentRoom.names[2], currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'go');
        cleanupRoom(currentRoom);
      } else if (currentRoom.mode === 'pve' && currentRoom.turn === currentRoom.aiColor) {
        const gen = currentRoom.ply;
        setTimeout(() => {
          if (currentRoom.gameOver || currentRoom.ply !== gen || currentRoom.turn !== currentRoom.aiColor) return;
          let aiMove = goAI(currentRoom.board, currentRoom.aiColor, currentRoom.difficulty, currentRoom.size);
          let aiResult = 0;
          if (aiMove) {
            const [aiR, aiC] = aiMove;
            const aiTestBoard = currentRoom.board.map(row => [...row]);
            aiTestBoard[aiR][aiC] = currentRoom.aiColor;
            aiResult = goRemoveCaptures(aiTestBoard, aiR, aiC, currentRoom.aiColor, currentRoom.size);
            // 自杀或劫争着法，改为pass
            if (aiResult === -1) aiMove = null;
            else if (currentRoom.keyBeforeLast && boardKey(aiTestBoard) === currentRoom.keyBeforeLast) aiMove = null;
          }
          if (aiMove) {
            const [aiR, aiC] = aiMove;
            const aiOldKey = boardKey(currentRoom.board);
            currentRoom.moveHistory.push({ type: 'move', r: aiR, c: aiC, color: currentRoom.aiColor, board: currentRoom.board.map(row => [...row]), goCaptures: [...currentRoom.goCaptures], keyBeforeLast: currentRoom.keyBeforeLast });
            currentRoom.board[aiR][aiC] = currentRoom.aiColor;
            goRemoveCaptures(currentRoom.board, aiR, aiC, currentRoom.aiColor, currentRoom.size);
            currentRoom.keyBeforeLast = aiOldKey;
            currentRoom.goCaptures[currentRoom.aiColor - 1] += aiResult;
            currentRoom.lastMove = [aiR, aiC]; currentRoom.moveCount++; currentRoom.passCount = 0;
            currentRoom.turn = currentRoom.aiColor === 1 ? 2 : 1;
            broadcast(currentRoom, { type: 'move', r: aiR, c: aiC, color: currentRoom.aiColor, turn: currentRoom.turn, lastMove: [aiR, aiC], goCaptures: currentRoom.goCaptures, board: currentRoom.board.map(row => [...row]) });
          } else {
            currentRoom.passCount++; currentRoom.moveHistory.push({ type: 'pass', color: currentRoom.aiColor, keyBeforeLast: currentRoom.keyBeforeLast, passCount: currentRoom.passCount });
            currentRoom.turn = currentRoom.aiColor === 1 ? 2 : 1;
            broadcast(currentRoom, { type: 'pass', color: currentRoom.aiColor, turn: currentRoom.turn, board: currentRoom.board.map(row => [...row]) });
            if (currentRoom.passCount >= 2) {
              currentRoom.gameOver = true; stopTimer(currentRoom);
              const territory = goCountTerritory(currentRoom.board, currentRoom.size);
              const black = currentRoom.goCaptures[0] + territory.black, white = currentRoom.goCaptures[1] + territory.white;
              let winner, reason;
              if (black > white) { winner = 1; reason = `黑方 ${black} 目 vs 白方 ${white} 目，黑方胜`; }
              else if (white > black) { winner = 2; reason = `白方 ${white} 目 vs 黑方 ${black} 目，白方胜`; }
              else { winner = 0; reason = `黑方 ${black} 目 vs 白方 ${white} 目，平局`; }
              const wName = winner === 0 ? '平局' : currentRoom.names[winner] || '';
              const lName = winner === 0 ? '' : currentRoom.names[winner === 1 ? 2 : 1] || '';
              broadcast(currentRoom, { type: 'game_over', winner, reason, winnerName: wName, loserName: lName, black, white });
              if (winner !== 0 && wName && lName && wName !== lName) persistGame(currentRoom, wName, lName, currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'go');
              else if (winner === 0) persistDraw(currentRoom, currentRoom.names[1], currentRoom.names[2], currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, color: m.color })), 'go');
              cleanupRoom(currentRoom);
            }
          }
        }, 500);
      }
    }

    // ==================== 认输 ====================
    if (msg.type === 'resign') {
      const currentRoom = findRoomByWs(ws);
      if (!currentRoom || currentRoom.gameOver) return;
      if (!currentRoom.started || currentRoom.choosing) return; // 选先手阶段认输不结算
      const myColor = getPlayerColor(currentRoom, ws);
      if (myColor !== 1 && myColor !== 2) return; // 观战者不可认输
      currentRoom.gameOver = true; stopTimer(currentRoom);
      const winner = myColor === 1 ? 2 : 1;
      const wName = currentRoom.names[winner], lName = currentRoom.names[myColor];
      broadcast(currentRoom, { type: 'game_over', winner, reason: '认输', winnerName: wName, loserName: lName });
      if (wName && lName && wName !== lName) persistGame(currentRoom, wName, lName, currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, color: m.color, special: m.special })), currentRoom.gameType);
      cleanupRoom(currentRoom);
    }

    // ==================== 悔棋 ====================
    if (msg.type === 'undo_request') {
      const currentRoom = findRoomByWs(ws);
      if (!currentRoom || currentRoom.gameOver) return;
      const myColor = getPlayerColor(currentRoom, ws);
      if (myColor !== 1 && myColor !== 2) return; // 观战者不可悔棋
      if (currentRoom.undoCount[myColor - 1] >= 3) { ws.send(JSON.stringify({ type: 'error', msg: '每局最多悔棋3次' })); return; }
      // 历史中须有自己走过的棋：否则会把对手（AI）的着法全撤掉并让后手方抢先手
      if (!currentRoom.moveHistory.some(m => m.color === myColor)) { ws.send(JSON.stringify({ type: 'error', msg: '没有可悔棋的步骤' })); return; }
      if (currentRoom.pendingUndo) { ws.send(JSON.stringify({ type: 'error', msg: '已有待处理的悔棋请求' })); return; }
      currentRoom.pendingUndo = { from: myColor };
      // 人机对战：AI自动同意悔棋（撤到玩家自己的上一步为止，避免玩家连走两手）
      if (currentRoom.mode === 'pve') {
        let popped = 0, undoMoves = 0;
        while (currentRoom.moveHistory.length > 0) {
          const last = currentRoom.moveHistory.pop();
          if (last.board) currentRoom.board = last.board.map(row => [...row]);
          if (last.goCaptures) currentRoom.goCaptures = [...last.goCaptures];
          if ('passCount' in last) currentRoom.passCount = last.type === 'pass' ? Math.max(0, last.passCount - 1) : 0;
          if ('keyBeforeLast' in last) currentRoom.keyBeforeLast = last.keyBeforeLast;
          currentRoom.intlLastMove = 'prevIntl' in last ? last.prevIntl : null;
          // 回滚国际象棋和棋计数（撤销本手加入的局面计数与半回合计数）
          if (last.posKey && currentRoom.intlPositions) {
            const n = (currentRoom.intlPositions.get(last.posKey) || 0) - 1;
            if (n > 0) currentRoom.intlPositions.set(last.posKey, n); else currentRoom.intlPositions.delete(last.posKey);
          }
          if ('intlHalfmoveBefore' in last) currentRoom.intlHalfmove = last.intlHalfmoveBefore;
          if (last.type !== 'pass') undoMoves++;
          popped++;
          if (last.color === myColor) break; // 撤销到玩家自己的那步
          if (popped >= 4) break; // 安全阀
        }
        currentRoom.moveCount = Math.max(0, currentRoom.moveCount - undoMoves);
        currentRoom.undoCount[myColor - 1]++;
        currentRoom.turn = myColor;
        currentRoom.lastMove = null;
        currentRoom.pendingUndo = null;
        currentRoom.ply++; // 作废挂起的 AI 回调
        broadcast(currentRoom, { type: 'undo_approved', turn: currentRoom.turn, board: currentRoom.board, moveCount: currentRoom.moveCount });
        return;
      }
      const opponent = myColor === 1 ? 2 : 1;
      const opWs = currentRoom.players.find(p => p.color === opponent);
      if (opWs && opWs.ws) opWs.ws.send(JSON.stringify({ type: 'undo_request', from: myColor, fromName: currentRoom.names[myColor] }));
      ws.send(JSON.stringify({ type: 'undo_sent' }));
    }

    if (msg.type === 'undo_response') {
      const currentRoom = findRoomByWs(ws);
      if (!currentRoom || currentRoom.gameOver || !currentRoom.pendingUndo) return;
      const myColor = getPlayerColor(currentRoom, ws);
      if (myColor !== 1 && myColor !== 2) return; // 观战者不可响应
      if (myColor !== (currentRoom.pendingUndo.from === 1 ? 2 : 1)) return;
      if (msg.approve) {
        const from = currentRoom.pendingUndo.from;
        // 撤到请求方自己的上一步为止，避免请求方连走两手
        let popped = 0, undoMoves = 0;
        while (currentRoom.moveHistory.length > 0) {
          const last = currentRoom.moveHistory.pop();
          if (last.board) currentRoom.board = last.board.map(row => [...row]);
          if (last.goCaptures) currentRoom.goCaptures = [...last.goCaptures];
          if ('passCount' in last) currentRoom.passCount = last.type === 'pass' ? Math.max(0, last.passCount - 1) : 0;
          if ('keyBeforeLast' in last) currentRoom.keyBeforeLast = last.keyBeforeLast;
          currentRoom.intlLastMove = 'prevIntl' in last ? last.prevIntl : null;
          // 回滚国际象棋和棋计数（撤销本手加入的局面计数与半回合计数）
          if (last.posKey && currentRoom.intlPositions) {
            const n = (currentRoom.intlPositions.get(last.posKey) || 0) - 1;
            if (n > 0) currentRoom.intlPositions.set(last.posKey, n); else currentRoom.intlPositions.delete(last.posKey);
          }
          if ('intlHalfmoveBefore' in last) currentRoom.intlHalfmove = last.intlHalfmoveBefore;
          if (last.type !== 'pass') undoMoves++;
          popped++;
          if (last.color === from || popped >= 4) break;
        }
        currentRoom.moveCount = Math.max(0, currentRoom.moveCount - undoMoves);
        currentRoom.undoCount[from - 1]++;
        currentRoom.turn = from;
        currentRoom.lastMove = null;
        currentRoom.ply++; // 作废挂起的 AI 回调
        broadcast(currentRoom, { type: 'undo_approved', turn: currentRoom.turn, board: currentRoom.board, moveCount: currentRoom.moveCount });
      } else {
        broadcast(currentRoom, { type: 'undo_rejected' });
      }
      currentRoom.pendingUndo = null;
    }

    // ==================== 求和 ====================
    if (msg.type === 'draw_request') {
      const currentRoom = findRoomByWs(ws);
      if (!currentRoom || currentRoom.gameOver) return;
      if (!currentRoom.started || currentRoom.choosing) return; // 选先手阶段不可求和
      const myColor = getPlayerColor(currentRoom, ws);
      if (myColor !== 1 && myColor !== 2) return; // 观战者不可求和
      if (currentRoom.drawCount[myColor - 1] >= 3) { ws.send(JSON.stringify({ type: 'error', msg: '每局最多求和3次' })); return; }
      if (currentRoom.pendingDraw) { ws.send(JSON.stringify({ type: 'error', msg: '已有待处理的求和请求' })); return; }
      // 人机对战：AI拒绝求和
      if (currentRoom.mode === 'pve') {
        currentRoom.drawCount[myColor - 1]++;
        ws.send(JSON.stringify({ type: 'draw_rejected' }));
        broadcast(currentRoom, { type: 'chat', color: 0, text: 'AI拒绝了求和请求' });
        return;
      }
      currentRoom.pendingDraw = { from: myColor };
      const opponent = myColor === 1 ? 2 : 1;
      const opWs = currentRoom.players.find(p => p.color === opponent);
      if (opWs && opWs.ws) opWs.ws.send(JSON.stringify({ type: 'draw_request', from: myColor, fromName: currentRoom.names[myColor] }));
      ws.send(JSON.stringify({ type: 'draw_sent' }));
    }

    if (msg.type === 'draw_response') {
      const currentRoom = findRoomByWs(ws);
      if (!currentRoom || currentRoom.gameOver || !currentRoom.pendingDraw) return;
      const myColor = getPlayerColor(currentRoom, ws);
      if (myColor !== 1 && myColor !== 2) return; // 观战者不可响应
      if (myColor !== (currentRoom.pendingDraw.from === 1 ? 2 : 1)) return;
      if (msg.approve) {
        currentRoom.gameOver = true; stopTimer(currentRoom);
        broadcast(currentRoom, { type: 'game_over', winner: 0, reason: '双方同意和棋', winnerName: '平局', loserName: '' });
        persistDraw(currentRoom, currentRoom.names[1], currentRoom.names[2], currentRoom.moveCount, currentRoom.moveHistory.map(m => ({ type: m.type, r: m.r, c: m.c, fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc, color: m.color, special: m.special })), currentRoom.gameType);
        cleanupRoom(currentRoom);
      } else {
        currentRoom.drawCount[currentRoom.pendingDraw.from - 1]++;
        broadcast(currentRoom, { type: 'draw_rejected' });
      }
      currentRoom.pendingDraw = null;
    }

    // ==================== 再来一局 ====================
    if (msg.type === 'restart') {
      const currentRoom = findRoomByWs(ws);
      if (!currentRoom || !currentRoom.gameOver) return;
      if (getPlayerColor(currentRoom, ws) !== 1 && getPlayerColor(currentRoom, ws) !== 2) return; // 观战者不可重开
      let newBoard;
      if (currentRoom.gameType === 'chess') newBoard = createChessBoard();
      else if (currentRoom.gameType === 'intl_chess') newBoard = createIntlChessBoard();
      else if (currentRoom.gameType === 'go') newBoard = createGoBoard(currentRoom.size);
      else newBoard = createGomokuBoard(currentRoom.size);
      currentRoom.board = newBoard;
      seedIntl(currentRoom);
      currentRoom.turn = 1; currentRoom.moveCount = 0; currentRoom.moveHistory = [];
      currentRoom.undoCount = [0, 0]; currentRoom.drawCount = [0, 0];
      currentRoom.pendingUndo = null; currentRoom.pendingDraw = null;
      currentRoom.gameOver = false; currentRoom.passCount = 0; currentRoom.lastMove = null;
      currentRoom.goCaptures = [0, 0]; currentRoom.intlLastMove = null;
      currentRoom.keyBeforeLast = null;
      currentRoom.timeLeft = [currentRoom.timerSeconds || 0, currentRoom.timerSeconds || 0];
      currentRoom.choosing = true;
      currentRoom.ply++; // 作废挂起的 AI 回调
      broadcast(currentRoom, { type: 'restart', board: currentRoom.board });
      if (currentRoom.mode === 'pve' && currentRoom.aiColor === 1) {
        const humanPlayer = currentRoom.players.find(p => !p.isAI);
        if (humanPlayer && humanPlayer.ws) humanPlayer.ws.send(JSON.stringify({ type: 'choose_first' }));
      } else if (currentRoom.mode === 'pve') {
        // PvE：玩家先手，直接开始
        const humanPlayer = currentRoom.players.find(p => !p.isAI);
        if (humanPlayer && humanPlayer.ws) humanPlayer.ws.send(JSON.stringify({ type: 'choose_first' }));
      } else {
        const p1 = currentRoom.players.find(p => p.color === 1);
        const p2 = currentRoom.players.find(p => p.color === 2);
        if (p1 && p1.ws) p1.ws.send(JSON.stringify({ type: 'choose_first' }));
        if (p2 && p2.ws) p2.ws.send(JSON.stringify({ type: 'waiting_choice' }));
        if (currentRoom.spectators) currentRoom.spectators.forEach(s => { if (s.ws && s.ws.readyState === 1) s.ws.send(JSON.stringify({ type: 'waiting_choice' })); });
      }
    }

    // ==================== 聊天 ====================
    if (msg.type === 'chat') {
      const currentRoom = findRoomByWs(ws);
      if (!currentRoom) return;
      const playerColor = getPlayerColor(currentRoom, ws);
      // 观战者也能聊天
      let username, chatColor;
      if (playerColor === 0 && currentRoom.spectators) {
        const spec = currentRoom.spectators.find(s => s.ws === ws);
        if (spec) { username = spec.name; chatColor = 3; } // color=3 表示观战者
        else return;
      } else {
        username = currentRoom.names[playerColor] || '';
        chatColor = playerColor;
      }
      if (isMuted(username)) {
        ws.send(JSON.stringify({ type: 'chat', color: 0, text: '系统：你已被临时禁言，请稍后再试' }));
        return;
      }
  try {
        let text = String(msg.text || '').substring(0, 200);
        const filteredText = filterSensitive(text);
        const filtered = filteredText !== text;
        if (filtered) addViolation(username);
        if (filtered) ws.send(JSON.stringify({ type: 'chat', color: 0, text: '系统：消息包含敏感词，已过滤处理' }));
        if (!currentRoom.guestMode) await ChatLog.create({ id: genId(), roomId: currentRoom.id, username, color: chatColor, text: filteredText, filtered, time: new Date().toISOString() });
        broadcast(currentRoom, { type: 'chat', color: chatColor, text: filteredText, name: username });
      } catch (e) { console.error('聊天消息处理错误:', e.message); }
    }
    } catch (e) { console.error('消息处理错误:', e.message); }
  });

  ws.on('close', () => {
    if (ws._pendingJoin) { ws._pendingJoin = null; }
    dequeueWs(ws); // 离开匹配队列
    // 清理在线登记（重连时新连接已先加入 Set）
    if (ws._onlineUser) {
      const set = onlineUsers.get(ws._onlineUser);
      if (set) {
        set.delete(ws);
        if (set.size === 0) onlineUsers.delete(ws._onlineUser);
      }
      ws._onlineUser = null;
    }
    // 通过 ws 在所有房间中查找
    let room = null;
    for (const [id, r] of rooms) {
      if (r.players.some(p => p.ws === ws) || (r.spectators && r.spectators.some(s => s.ws === ws))) { room = r; break; }
    }
    if (!room) return;

    // 观战者离开：仅从观战列表移除，不影响对局
    if (room.spectators) {
      const wasSpectator = room.spectators.some(s => s.ws === ws);
      room.spectators = room.spectators.filter(s => s.ws !== ws);
      if (wasSpectator) {
        if (room.players.length === 0) { cleanupRoom(room); rooms.delete(room.id); }
        return;
      }
    }
    // 人机对战房间：玩家离开直接删除房间（游客房除外——走下方宽限期，支持票据重连）
    if (room.mode === 'pve' && !room.guestMode) {
      room.gameOver = true;
      cleanupRoom(room);
      rooms.delete(room.id);
      return;
    }
    const myColor = getPlayerColor(room, ws);
    const wasChoosing = room.choosing || !room.started;
    // 对局进行中断线：30秒宽限期（暂停计时），期间重连则恢复，超时才判负结算
    if (!room.gameOver && !wasChoosing && (myColor === 1 || myColor === 2)) {
      const p = room.players.find(pp => pp.ws === ws);
      if (p) { p.ws = null; p.grace = true; }
      stopTimer(room);
      broadcast(room, { type: 'player_left', color: myColor, graceSeconds: 30, reason: '对手断线' });
      if (!room.graceTimer) room.graceTimer = setTimeout(() => finishLeave(room), 30000);
      return;
    }
    // 未开局/选先手阶段/已终局：仅清座位，不记录对局、不结算 Elo
    room.players = room.players.filter(p => p.ws !== ws);
    if (myColor) {
      delete room.names[myColor];
      delete room.tokens[myColor];
    }
    broadcast(room, { type: 'player_left', color: myColor });
    if (!room.players.some(p => !p.isAI)) {
      cleanupRoom(room);
      rooms.delete(room.id); // 无人类玩家（含游客房仅剩AI）即删房
    } else if (room.gameOver || wasChoosing) {
      resetForNewGame(room);
    }
  });
});

// ==================== 心跳检测 ====================
const heartbeatInterval = setInterval(() => {
  wss.clients.forEach(ws => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, WS_PING_INTERVAL);
wss.on('close', () => clearInterval(heartbeatInterval));

// ==================== 管理员API ====================
const ADMIN_KEY = process.env.ADMIN_KEY || require('crypto').randomBytes(16).toString('hex');
function adminAuth(req, res, next) {
  const h = req.headers.authorization || '';
  if (h.replace('Bearer ', '') !== ADMIN_KEY) return res.status(403).json({ error: '无管理员权限' });
  next();
}

// 实时对局列表（供管理端 /admin/api/rooms 与本路由共用）
function listRooms() {
  const list = [];
  for (const [id, room] of rooms) {
    if (room.players.length === 0) continue;
    list.push({ id, gameType: room.gameType, moveCount: room.moveCount, turn: room.turn, started: room.started, gameOver: room.gameOver, size: room.size, names: { 1: room.names[1] || '等待中', 2: room.names[2] || '等待中' }, board: room.board.map(row => [...row]) });
  }
  return list;
}
app.get('/api/admin/rooms', adminAuth, (req, res) => {
  res.json(listRooms());
});

app.get('/api/admin/deleted-users', adminAuth, async (req, res) => {
  const users = await User.find({ deletedAt: { $ne: null } }).select('username wins losses games deletedAt createdAt').lean();
  res.json(users.map(u => ({ username: u.username, wins: u.wins, losses: u.losses, games: u.games, winRate: u.games > 0 ? Math.round(u.wins / u.games * 100) : 0, deletedAt: u.deletedAt, createdAt: u.createdAt })));
});

app.get('/api/admin/game-log', adminAuth, async (req, res) => {
  const days = parseInt(req.query.days) || 7;
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  const recent = await GameLog.find({ time: { $gte: cutoff } }).sort({ time: -1 }).lean();
  res.json({ total: recent.length, days, games: recent });
});

app.get('/api/admin/chat-logs', adminAuth, async (req, res) => {
  const days = parseInt(req.query.days) || 7;
  const roomId = req.query.room || '';
  const username = req.query.username || '';
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  const query = { time: { $gte: cutoff } };
  if (roomId) query.roomId = roomId;
  if (username) query.username = username;
  const logs = await ChatLog.find(query).sort({ time: -1 }).lean();
  res.json({ total: logs.length, days, logs });
});

app.post('/api/admin/force-delete', adminAuth, async (req, res) => {
  const { username } = req.body || {};
  if (!username) return res.status(400).json({ error: '缺少用户名' });
  const user = await User.findOne({ username });
  if (!user) return res.status(400).json({ error: '用户不存在' });
  await User.deleteOne({ username });
  await Token.deleteMany({ username });
  await Report.deleteMany({ $or: [{ reporter: username }, { target: username }] });
  await GameLog.deleteMany({ $or: [{ winner: username }, { loser: username }] });
  await Ban.deleteOne({ username });
  await Appeal.deleteMany({ username });
  await Notification.deleteMany({ username });
  res.json({ ok: true });
});

// 管理员广播核心逻辑（本路由与管理端 /admin/api/broadcast 共用）：校验失败 throw {status,message}
async function sendBroadcast(content, username) {
  if (!content || !String(content).trim()) { const e = new Error('请填写通知内容'); e.status = 400; throw e; }
  const trimmed = String(content).trim();
  if (trimmed.length > 200) { const e = new Error('通知内容不能超过200字'); e.status = 400; throw e; }
  const filtered = filterSensitive(trimmed);
  if (username) {
    const user = await User.findOne({ username, deletedAt: null });
    if (!user) { const e = new Error('用户不存在或已注销'); e.status = 400; throw e; }
    await pushNotif(username, '管理员通知', filtered);
    return { ok: true, count: 1 };
  }
  // 全员：分批写库，避免一次性并发过高
  const users = await User.find({ deletedAt: null }).select('username').lean();
  let count = 0;
  for (let i = 0; i < users.length; i += 50) {
    const batch = users.slice(i, i + 50);
    await Promise.all(batch.map(u => pushNotif(u.username, '管理员通知', filtered)));
    count += batch.length;
  }
  return { ok: true, count };
}

// 管理员广播：定向 username 或全员；写库 + 在线实时推送
app.post('/api/admin/notify', adminAuth, async (req, res) => {
  const { content, username } = req.body || {};
  try {
    res.json(await sendBroadcast(content, username));
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// ==================== 管理后台（/admin 挂载） ====================
// 必须在 SPA 回退之前注册；deps 提供实时对局与广播的进程内直调
require('../管理员系统/server')(app, { listRooms, sendBroadcast });

// ==================== SPA 路由回退 ====================
// /home、/leaderboard、/profile 等前端路由直接访问/刷新时返回 index.html
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/admin')) return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ==================== 统一错误兜底 ====================
// async 路由抛错时返回 5xx，避免请求永久挂起
app.use((err, req, res, next) => {
  console.error('[http] 请求处理失败:', err.message);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: '服务器内部错误' });
});

// ==================== 启动 ====================
const PORT = process.env.GAME_PORT || 3002;
server.listen(PORT, '::', () => {
  const scheme = usingHTTPS ? 'https' : 'http';
  console.log(`五子棋(用户版)运行在 ${scheme}://localhost:${PORT} (IPv6: ${scheme}://[::1]:${PORT})${usingHTTPS ? ' [HTTPS]' : ''}`);
  if (process.env.SITE_URL) console.log(`对外地址: ${process.env.SITE_URL}（域名与 localhost 均可访问）`);
});

// HTTPS 模式下额外提供仅监听回环的明文 HTTP，供管理后台回源
if (usingHTTPS) {
  const localPort = parseInt(process.env.LOCAL_HTTP_PORT, 10) || 3002;
  const localServer = http.createServer(app);
  localServer.on('error', (e) => console.warn(`[http-local] 本地回环 http://localhost:${localPort} 启动失败:`, e.message));
  localServer.listen(localPort, '127.0.0.1', () => {
    console.log(`[http-local] 本地回环 http://localhost:${localPort}（供管理后台回源）`);
  });
}
