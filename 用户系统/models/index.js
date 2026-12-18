const mongoose = require('mongoose');

// 用户模型
const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  // 密码是否为系统随机生成（OAuth 自动注册）：用户改密/找回后置回 false
  pwAuto: { type: Boolean, default: false },
  // 绑定邮箱（sparse unique：无邮箱的文档不进索引；禁止 default:null，null 会撞唯一索引）
  email: { type: String, unique: true, sparse: true },
  // 无密码模式：开启后可用「邮箱+验证码」登录
  passwordless: { type: Boolean, default: false },
  // Passkey（WebAuthn）凭据列表
  passkeys: [{
    credentialId: { type: String, required: true },
    publicKey: { type: Buffer, required: true },
    counter: { type: Number, default: 0 },
    transports: [String],
    label: { type: String, default: 'Passkey' },
    createdAt: { type: String, default: () => new Date().toISOString() },
  }],
  // 两步验证（密码登录后的第二因子，可多选）
  twoFA: {
    totpEnabled: { type: Boolean, default: false },
    totpSecret: { type: String, default: null },
    emailEnabled: { type: Boolean, default: false },
    passkeyEnabled: { type: Boolean, default: false },
  },
  // OAuth 第三方账号绑定（uid 按提供商存）
  oauth: {
    github: { type: String, default: null },
    qq: { type: String, default: null },
  },
  wins: { type: Number, default: 0 },
  losses: { type: Number, default: 0 },
  games: { type: Number, default: 0 },
  draws: { type: Number, default: 0 },
  ratings: {
    type: {
      gomoku: { type: Number, default: 1200 },
      go: { type: Number, default: 1200 },
      chess: { type: Number, default: 1200 },
      intl_chess: { type: Number, default: 1200 },
    },
    default: () => ({ gomoku: 1200, go: 1200, chess: 1200, intl_chess: 1200 }),
  },
  gameCounts: {
    type: {
      gomoku: { type: Number, default: 0 },
      go: { type: Number, default: 0 },
      chess: { type: Number, default: 0 },
      intl_chess: { type: Number, default: 0 },
    },
    default: () => ({ gomoku: 0, go: 0, chess: 0, intl_chess: 0 }),
  },
  deletedAt: { type: String, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'users' });

// 封号模型
const banSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  permanent: { type: Boolean, default: false },
  until: { type: String, default: null },
  reason: { type: String, default: '' },
  offenses: { type: Number, default: 0 },
  bannedAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'banList' });

// 举报模型
const reportSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  reporter: { type: String, required: true },
  target: { type: String, required: true },
  reason: { type: String, default: '' },
  reasonType: { type: String, default: 'other' },
  screenshot: { type: String, default: '' },
  status: { type: String, default: 'pending' },
  time: { type: String, default: () => new Date().toISOString() },
  reviewedAt: { type: String, default: null },
  adminMark: { type: Boolean, default: false },
}, { collection: 'reports' });

// 游戏记录模型
const gameLogSchema = new mongoose.Schema({
  winner: { type: String, required: true },
  loser: { type: String, required: true },
  totalMoves: { type: Number, default: 0 },
  gameType: { type: String, default: 'gomoku' },
  draw: { type: Boolean, default: false },
  moves: { type: [mongoose.Schema.Types.Mixed], default: [] },
  time: { type: String, default: () => new Date().toISOString() },
}, { collection: 'gameRecord' });

// 申诉模型
const appealSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  reportId: { type: String, required: true },
  username: { type: String, required: true },
  reason: { type: String, default: '' },
  status: { type: String, default: 'pending' },
  reviewedAt: { type: String, default: null },
  time: { type: String, default: () => new Date().toISOString() },
}, { collection: 'appeals' });

// 令牌模型
const tokenSchema = new mongoose.Schema({
  token: { type: String, required: true, unique: true },
  username: { type: String, required: true },
}, { collection: 'tokens' });

// 通知模型
const notifSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  username: { type: String, required: true },
  title: { type: String, default: '' },
  content: { type: String, default: '' },
  read: { type: Boolean, default: false },
  time: { type: String, default: () => new Date().toISOString() },
}, { collection: 'notifications' });

// 聊天日志模型
const chatLogSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  roomId: { type: String, required: true },
  username: { type: String, default: '' },
  color: { type: Number, required: true },
  text: { type: String, required: true },
  filtered: { type: Boolean, default: false },
  alert: { type: Boolean, default: false },
  time: { type: String, default: () => new Date().toISOString() },
}, { collection: 'chatLogs' });

// 私信模型
const dmSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  from: { type: String, required: true },
  to: { type: String, required: true },
  content: { type: String, required: true },
  read: { type: Boolean, default: false },
  time: { type: String, default: () => new Date().toISOString() },
}, { collection: 'dms' });

// 导出模型
const User = mongoose.model('User', userSchema);
const Ban = mongoose.model('Ban', banSchema);
const Report = mongoose.model('Report', reportSchema);
const GameLog = mongoose.model('GameLog', gameLogSchema);
const Appeal = mongoose.model('Appeal', appealSchema);
const Token = mongoose.model('Token', tokenSchema);
const Notification = mongoose.model('Notification', notifSchema);
const ChatLog = mongoose.model('ChatLog', chatLogSchema);
const DM = mongoose.model('DM', dmSchema);

// 反馈模型
const feedbackSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  from: { type: String, required: true },
  content: { type: String, required: true },
  status: { type: String, default: 'pending' }, // pending / replied
  reply: { type: String, default: '' },
  repliedAt: { type: String, default: null },
  time: { type: String, default: () => new Date().toISOString() },
}, { collection: 'feedbacks' });
const Feedback = mongoose.model('Feedback', feedbackSchema);

// 管理员模型（原管理员系统/server.js 迁入）
const adminSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  isMain: { type: Boolean, default: false },
  createdAt: { type: String, default: () => new Date().toISOString() }
}, { collection: 'admins' });
const Admin = mongoose.model('Admin', adminSchema);

module.exports = { User, Ban, Report, GameLog, Appeal, Token, Notification, ChatLog, DM, Feedback, Admin };
