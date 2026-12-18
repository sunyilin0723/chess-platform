# 在线棋类对战平台

一个支持多种棋类游戏的在线对战平台，包含用户系统和管理后台。

![许可](https://img.shields.io/badge/license-MIT-green)

## 功能特性

### 四种棋类游戏
- **五子棋** - 15x15棋盘，支持禁手规则（三三/四四/长连禁手）
- **围棋** - 19x19棋盘，支持领地计分、死活判断、气数计算
- **中国象棋** - 标准象棋规则，支持将军/将杀判定
- **国际象棋** - 标准国际象棋规则，支持王车易位、吃过路兵、兵升变（弹窗选择后/车/象/马）、将军/将杀/逼和判定，五十回合、三次重复、子力不足自动判和

### 对战模式
- **人人对战（PvP）** - 房间未满时询问"对局/观战"，已满自动观战
- **人机对战（PvE）** - 个人房间直接进入，不弹选择框
- **观战模式** - 可看棋盘和聊天（紫色"[观战]"前缀），不能走棋/悔棋/求和/认输
- 先手选择：PvP 由黑方选择自己先下或让对方先下
- 断线重连自动恢复玩家/观战者角色（autoMode）

### 人机对战
- 三个难度等级：简单、普通、困难；国际象棋另有「动态」档（动态Elo）——按玩家当前积分**每100分一档**自动设置 AI（深度 1/2/3 按 1000/1400 分段，搜索噪声逐档递减，积分区间 600-1800），AI 名称显示为 `AI (1300)` 形式的动态虚拟分，每开新一局重新评估
- 五子棋AI：棋型评分+极大极小搜索+Alpha-Beta剪枝，禁手模式下主动规避三三/四四/长连
- 围棋AI：死活判断+眼位识别+攻防评估，自杀/劫争着法自动Pass
- 中国象棋AI：位置价值表+走法排序+搜索算法，将杀/困毙评分与胜负判定一致
- 国际象棋AI：位置价值表+走法排序+搜索算法，支持 AI 执黑（不再硬编码白方）

### 免注册试玩（游客模式）
- 登录页「游客试玩」：输入昵称（1-12位中英文/数字/下划线，不得与注册用户重名）直接进大厅，**仅可人机对战**（不支持动态难度档、不可观战/PvP）
- **每次主动进房需 Cloudflare Turnstile 人机验证**；断线30秒宽限期内自动重连凭内存票据免验（票据仅存服务端内存，12小时过期）
- **数据一律不落库**：无账号/Elo/对局记录/聊天记录；昵称与会话仅存本机 sessionStorage，关标签即失效
- 游客房间以 `gpve_` 前缀隔离，服务端强制校验（模式/房间/难度），在线登记与反馈/举报入口对游客隐藏

### 用户系统
- 注册/登录（Argon2密码加密）
- **邮箱体系**（需配置 `.env` 的 `SMTP_*`，留空则邮件功能返回「未配置」）：
  - 邮箱验证码注册（邮箱选填，填了必须验证码）
  - 登录支持用户名或邮箱；**绑定了邮箱即可用「邮箱+验证码」登录**
  - 个人页可绑定/换绑邮箱；忘记密码凭已绑邮箱验证码重置（重置后吊销全部登录态）
  - 无密码模式：**开/关均需邮箱验证码**；开启后禁用密码登录，关闭时必须重新设置密码
  - **Passkey（WebAuthn）**：登录页指纹/面容/Windows Hello 一键登录；个人页可添加/删除（最多10个），依赖 `@simplewebauthn/server`（未安装时服务器可启动，调用接口才报错）
  - **两步验证（2FA）**：密码登录后追加第二因子，可同时开启多种——TOTP 验证器 App（RFC 6238，二维码依赖可选 `qrcode`，未装则手动输密钥）/ 邮箱验证码 / Passkey；设置改动需当前密码确认，5 分钟票据一次性
  - **OAuth 第三方登录**：GitHub / QQ 互联（授权码流程，密钥仅存服务端）；首次登录自动注册（随机密码、昵称清洗去重），个人页可绑定/解绑（解绑需密码，防锁死校验）；未配置的提供商按钮自动隐藏
- **Elo 天梯积分**
  - 四种棋类分开计分（五子棋/围棋/中国象棋/国际象棋各自独立）
  - 初始 1200 分，K=32；平局双方按 S=0.5 结算
  - 人机对战也计分：静态档 AI 按难度有固定虚拟分（简单 800 / 普通 1200 / 困难 1600）——打简单赢少输多，打困难赢多输少；「动态」档虚拟分 = 玩家积分的百位区间下界（如 `AI (1300)`），涨跌随区间平滑变化
  - 排行榜按所选棋类积分排序（只显示该棋类下有对局记录的用户；顶部棋类切换：电脑横排按钮、手机折叠展开列表）
- 个人主页：折叠面板设计
  - 🔒 账户安全：修改用户名、修改密码、绑定/换绑邮箱、无密码登录开关、注销账号
  - 🎮 最近对局记录：查看历史对局，点击可棋盘回放
  - 棋类积分：四种棋类各自分数一屏展示
- 排行榜（排名/用户名/总场/积分）
- 账号软删除（7天保留期）

### 社交功能
- 房间内实时聊天（敏感词过滤）
- 私信系统
- 站内通知
- 用户反馈系统（敏感词过滤，管理员回复后站内通知）

### 反作弊系统
- 敏感词过滤（模糊匹配+全角转半角）
- 举报-审核-封禁机制
- 申诉系统
- 临时禁言（3次违规警告，10分钟封禁）
- **Cloudflare Turnstile 人机验证**（注册、举报、反馈三个入口；未配置密钥时自动跳过）

### 安全特性
- WebSocket Token认证（连接后5秒内验证）
- 心跳检测（30秒ping）
- 断线自动重连（最多5次，指数退避）
- HTML转义防XSS攻击
- 环境变量配置敏感信息（含 `ADMIN_KEY` 管理接口密钥）
- 管理后台API全鉴权保护
- 观战者权限隔离：服务端校验玩家身份（color 1/2），观战者不可走棋/悔棋/求和/认输/重开
- 静态资源禁用缓存（no-cache headers），HTML用 `?v=N` 版本号控缓存

### 管理后台
- 实时对局监控
- 举报/申诉审核
- 对局记录（含棋盘回放：上一步/下一步浏览，支持四种游戏）
- 聊天日志
- 用户查询
- 管理员管理（主管理员/普通管理员权限）
- 反馈管理（仅主管理员，可回复并通知用户）
- 广播通知（仅主管理员：全员或定向指定成员，支持成员搜索；进程内直调游戏服，写库并在线实时推送）

### 界面特性
- **PWA 支持**：`manifest.json` + Service Worker，浏览器可「添加到主屏幕」安装为独立应用（图标 192/512/maskable）；静态资源缓存优先、页面导航网络优先，断网时回退缓存壳（对局与接口仍需联网）
- 深色/浅色主题切换
- 棋类选择滑块：可拖拽、点击自动移动、毛玻璃指示器、平滑动画
- 禁手选项平滑过渡动画
- 独立反馈弹窗（导航栏"💬 反馈"入口）
- 折叠面板展开/收起动画（个人主页、管理后台对局详情）
- 移动端响应式布局（≤768px 自动切换，≤400px 超小屏适配）
- 移动端汉堡菜单：点击展开/收起，子项瀑布式交错淡入，按钮变叉动画
- 四种棋盘都跟随主题变化

---

## 安装与启动

### 环境要求
- Node.js 14+
- MongoDB 4+

### 1. 安装依赖

```bash
# 用户系统
cd 用户系统
npm install

# 管理员系统
cd ../管理员系统
npm install
```

### 2. 配置环境变量

仓库不含 `.env`（已被 `.gitignore` 忽略）。在项目根目录**新建**一个 `.env` 文件，填入以下内容：

```env
# 游戏服务器端口（管理后台已合并进游戏服，走 /admin 路径，无需单独端口）
GAME_PORT=3002

# MongoDB连接地址
MONGO_URI=mongodb://localhost:27017/gomoku

# 主管理员账号（首次启动时创建）
ADMIN_USERNAME=admin
ADMIN_PASSWORD=admin123

# 管理接口密钥（游戏服 /api/admin/* 接口鉴权用；管理后台已进程内直调，不再依赖它）
ADMIN_KEY=your-secret-key

# Cloudflare Turnstile（注册/举报/反馈人机验证）
# 测试密钥见 https://developers.cloudflare.com/turnstile/reference/testing-keys/
# 正式部署到 Cloudflare 控制台创建 Turnstile 站点后替换；留空则跳过验证
TURNSTILE_SITE_KEY=your-site-key
TURNSTILE_SECRET_KEY=your-secret-key

# 站点对外访问地址（可选，不带端口，如 https://chess.example.com，留空则仅 localhost）
# 用户端通过域名或 localhost 均可访问
SITE_URL=

# Cloudflare Origin Certificate（可选）：配置后游戏服务器在 443 直接提供 HTTPS
# 证书在 Cloudflare 控制台 SSL/TLS -> Origin Server 生成，存到项目根目录 certs/ 下（已被 gitignore）
# 留空 = HTTP 启动，本地开发无需配置
SSL_CERT_PATH=certs/origin.pem
SSL_KEY_PATH=certs/origin.key
```

> **注意**：管理后台已合并进游戏服（单进程），随游戏服一起启动即可；`ADMIN_KEY` 仅用于游戏服 `/api/admin/*` 接口的外部鉴权，管理后台不再依赖它。

### 3. 启动服务

管理后台已合并进游戏服，只需启动一个进程：

```bash
cd 用户系统
node server.js
```

### 4. 访问网站

- **配置指南**：双击项目根目录的 `Welcome.html` 查看（环境要求 / .env 字段说明 / 启动命令 / 常见问题）
- 本地开发：游戏平台 http://localhost:3002 ｜ 管理后台 http://localhost:3002/admin
- 公网部署：反向代理转发到游戏端口后，**直接访问域名即可，无需加端口**（如 https://chess.example.com，管理后台为 https://chess.example.com/admin）；WebSocket 连接用 `location.host`，跟随当前域名与端口

### 前端路由

| 路径 | 页面 |
|------|------|
| `/home` | 大厅 |
| `/leaderboard` | 排行榜 |
| `/profile` | 个人主页 |
| `/game` | 对局中（刷新后回大厅，对局需 WS 无法从 URL 还原） |
| `/login` | 登录/注册 |

支持直接访问、刷新、浏览器前进/后退；未登录访问受保护路由会跳转登录页。服务端对非 `/api`、非 `/admin` 的 GET 请求回退返回 `index.html`（反向代理无需额外配置）。

### HTTPS（可选：Cloudflare Origin Certificate）

游戏服务器可直接用 Cloudflare Origin Certificate 在 443 提供 HTTPS，用户通过 `https://域名` 直接访问（**不带端口**）：

1. Cloudflare 控制台 → SSL/TLS → Origin Server → Create Certificate，把 Origin Certificate 全文存为 `certs/origin.pem`、Private Key 全文存为 `certs/origin.key`（项目根目录，与 `.env` 同级）
2. `.env` 填 `SSL_CERT_PATH=certs/origin.pem`、`SSL_KEY_PATH=certs/origin.key`，重启游戏服务器，日志出现 `[ssl] 已加载 Origin 证书` 即生效
3. Cloudflare 后台 SSL/TLS 加密模式选 **Full (strict)**（Origin 证书只用于 Cloudflare ↔ 源站这一段）
4. `SITE_URL` 填 `https://你的域名`（管理后台已进程内直调，该地址仅作对外访问参考）

未配置证书时自动回退 HTTP（本地开发无需配置）。证书与私钥已在 `.gitignore`（`certs/`、`*.pem`、`*.key`），**不要提交进 git**。

---

## 项目结构

```
用户版本/
├── .env                          # 环境变量配置
├── 用户系统/                     # 游戏服务器 (端口3002)
│   ├── server.js                 # 主入口
│   ├── models/
│   │   └── index.js              # 11个数据库模型（含Admin、Feedback）
│   ├── utils/
│   │   ├── index.js              # 密码加密、ID生成
│   │   └── sensitive.js          # 敏感词过滤、禁言
│   ├── game/
│   │   ├── gomoku.js             # 五子棋+禁手检测+AI
│   │   ├── go.js                 # 围棋+AI
│   │   ├── chess.js              # 中国象棋+AI
│   │   └── intl_chess.js         # 国际象棋+AI
│   ├── public/
│   │   ├── index.html            # 页面结构
│   │   ├── style.css             # 样式（深色/浅色主题）
│   │   ├── game.js               # 核心逻辑、认证、主题切换
│   │   ├── game2.js              # WebSocket通信、断线重连
│   │   └── game3.js              # 棋盘渲染、通知/私信、对局记录
│   └── package.json
├── 管理员系统/                   # 管理后台（已合并进游戏服，挂 /admin）
│   ├── server.js                 # 导出 registerAdmin(app, deps)，由游戏服挂载
│   ├── public/
│   │   └── index.html            # 管理界面（登录、监控、审核、棋盘回放）
│   └── package.json
└── README.md
```

---

## 模块说明

### 后端模块

| 模块 | 文件 | 功能 |
|------|------|------|
| 数据库 | `models/index.js` | User, Ban, Report, GameLog, Appeal, Token, Notification, ChatLog, DM, Admin, Feedback |
| 工具 | `utils/index.js` | hashPw, verifyPw, genId, genToken |
| 敏感词 | `utils/sensitive.js` | checkSensitive, filterSensitive, isMuted, addViolation |
| 五子棋 | `game/gomoku.js` | checkGomokuWin, isForbiddenMove, getAIMove |
| 围棋 | `game/go.js` | goRemoveCaptures, goCountTerritory, getAIMove |
| 中国象棋 | `game/chess.js` | getChessMoves, chessInCheck, chessHasLegalMove, getAIMove |
| 国际象棋 | `game/intl_chess.js` | getIntlChessLegalMoves, intlCheckmate, intlGetAIMove(board, difficulty, lastMove, aiColor) |

### 前端文件

| 文件 | 功能 |
|------|------|
| `game.js` | 登录认证、页面切换、主题切换、HTML安全转义、移动端汉堡菜单 |
| `game2.js` | WebSocket连接、消息收发、断线重连、观战/对局选择、观战模式 |
| `game3.js` | 棋盘绘制（4种）、通知/私信、个人主页、对局记录回放、反馈弹窗 |

---

## 管理员系统

> 已合并进游戏服单进程：管理端页面挂 `/admin`（如 `http://localhost:3002/admin`、`https://域名/admin`），API 挂 `/admin/api/*`，由 `管理员系统/server.js` 导出 `registerAdmin(app, deps)` 供游戏服挂载。

### 权限说明

| 操作 | 主管理员 | 普通管理员 |
|------|---------|-----------|
| 查看实时对局 | ✅ | ✅ |
| 审核举报/申诉 | ✅ | ✅ |
| 查看对局记录 | ✅ | ✅ |
| 棋盘回放 | ✅ | ✅ |
| 添加管理员 | ✅ | ❌ |
| 删除管理员 | ✅ | ❌ |
| 注销用户 | ✅ | ❌ |

### 首次登录

1. 使用 `.env` 中配置的 `ADMIN_USERNAME` 和 `ADMIN_PASSWORD` 登录
2. 登录后可在"管理员"页面添加其他管理员
3. 新管理员初始密码为用户名

### 对局回放

在"对局记录"页面，点击"▶"可以展开棋盘回放：
- 支持上一步/下一步浏览
- 显示每步棋的棋谱
- 支持五子棋、围棋、中国象棋、国际象棋

---

## 个人主页

个人主页采用折叠面板设计：

- **🔒 账户安全**（点击展开）
  - 修改用户名（需输入密码确认）
  - 修改密码
  - 注销账号（需输入密码确认）

- **🎮 最近对局记录**（点击展开）
  - 显示每局的胜负、对手、游戏类型、手数、时间
  - 点击可弹出棋盘回放
  - 支持分页浏览

---

## 反馈系统

### 用户端
- 导航栏"💬 反馈"按钮打开**独立反馈弹窗**
- 输入内容提交（敏感词过滤，最长1000字）
- 管理员回复后通过**站内通知**告知用户

### 管理端（仅主管理员）
- 导航栏"反馈"入口（金色高亮，普通管理员隐藏）
- 反馈列表：显示用户、内容、状态、回复、时间
- 待处理反馈可直接输入内容回复
- 回复自动发送站内通知给反馈用户

### 权限控制
- 普通管理员调用反馈API返回403
- 反馈导航对普通管理员隐藏

---

## 界面交互

### 棋类选择滑块
- 四个游戏选项排成一整行，无边框无背景
- 毛玻璃质感的半透明滑块指示器（backdrop-filter blur）
- 支持点击切换（0.3s缓动动画）
- 支持拖拽滑动（实时跟随，松手自动吸附最近选项）
- 拖拽时文字变色，按下时轻微缩小反馈

### 禁手选项
- 选择五子棋时平滑展开
- 选择其他游戏时平滑收起
- 使用 max-height + opacity 过渡动画

### 折叠面板动画
- 个人主页（账户安全、对局记录）：max-height + opacity + padding 过渡（0.4s缓动曲线）
- 箭头旋转动画（0.3s过渡）
- 管理后台对局详情：展开时先加载内容再设置高度，避免高度跳变

### 移动端布局（≤768px 自动启用）
- 导航栏折叠为汉堡菜单（☰），点击展开垂直导航，点击外部/切页自动收起
- 汉堡按钮展开时变叉（三横线旋转/缩放动画）
- 导航子项瀑布式交错淡入（每项延迟0.05s）
- 大厅卡片、弹窗全宽（92vw），按钮加大触摸区域（≥40px）
- 游戏按钮改为4列网格布局，棋盘自适应宽度
- 通知/私信面板全宽固定定位
- `touch-action: manipulation` 防双击缩放，去除点击高亮

---

## 技术栈

| 技术 | 用途 |
|------|------|
| Node.js | 服务器运行环境 |
| Express | HTTP服务器 |
| WebSocket (ws) | 实时通信 |
| MongoDB (Mongoose) | 数据库 |
| Argon2 | 密码加密 |
| Canvas API | 棋盘绘制 |

---

## 数据存储

| 集合 | 用途 | 保留策略 |
|------|------|---------|
| users | 用户账号（含 ratings 分棋类积分、draws） | 软删除保留7天 |
| admins | 管理员账号 | 永久 |
| tokens | 登录凭证 | 登出即删 |
| banList | 封号记录 | 永久/临时 |
| reports | 举报记录 | 永久 |
| appeals | 申诉记录 | 永久 |
| gameRecord | 对局记录（含每步棋、draw平局标记） | 永久 |
| notifications | 站内通知 | 永久 |
| chatLogs | 聊天记录 | 15天自动清理 |
| dms | 私信记录 | 永久 |
| feedbacks | 用户反馈 | 永久 |

---

## API接口

### 用户系统

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | /api/register | 注册（可带 email+code 邮箱验证码） |
| POST | /api/login | 登录（用户名或邮箱；绑邮箱可用 code 验证码登录；无密码模式开启时禁用密码登录） |
| POST | /api/send-code | 发送邮箱验证码（scene: register/bind/reset/login/passwordless） |
| POST | /api/bind-email | 绑定/换绑邮箱（需登录） |
| POST | /api/forgot-password | 忘记密码（邮箱验证码重置，吊销全部 token） |
| POST | /api/toggle-passwordless | 开关无密码模式（开/关均需邮箱验证码；关闭需设置新密码） |
| POST | /api/passkey/register/options | Passkey 注册挑战（需登录） |
| POST | /api/passkey/register/verify | Passkey 注册验证并保存 |
| POST | /api/passkey/login/options | Passkey 登录挑战（按用户名/邮箱） |
| POST | /api/passkey/login/verify | Passkey 登录验证并签发 token |
| POST | /api/passkey/delete | 删除 Passkey（需登录） |
| POST | /api/login/2fa | 两步验证（totp/email + 票据换 token） |
| POST | /api/login/2fa/passkey-options | 两步验证 Passkey 挑战 |
| POST | /api/login/2fa/passkey | 两步验证 Passkey 断言换 token |
| POST | /api/2fa/totp/setup | 生成 TOTP 密钥与二维码（需登录） |
| POST | /api/2fa/totp/verify | 验证并开启 TOTP（需当前密码） |
| POST | /api/2fa/method | 开关邮箱/Passkey 两步验证方式（需当前密码） |
| GET | /api/oauth/providers | 已配置的 OAuth 提供商（github/qq 布尔） |
| GET | /api/oauth/:provider/start | 发起 OAuth 授权（?mode=bind&bt=票据 进入绑定模式） |
| GET | /api/oauth/:provider/callback | OAuth 回调（换 token/绑定，防开放重定向） |
| POST | /api/oauth/bind-ticket | 换取一次性绑定票据（需登录） |
| POST | /api/oauth/unbind | 解绑第三方账号（需当前密码） |
| POST | /api/logout | 登出 |
| GET | /api/me | 当前用户信息 |
| GET | /api/profile/:username | 用户资料（含分棋类积分） |
| GET | /api/leaderboard?game=xxx | 排行榜（按棋类积分排序，game 默认 gomoku） |
| GET | /api/my-games | 我的对局记录（需登录） |
| POST | /api/change-username | 修改用户名 |
| POST | /api/change-password | 修改密码 |
| POST | /api/delete-account | 注销账号 |
| POST | /api/report | 举报 |
| POST | /api/appeal | 申诉 |
| GET | /api/notifs | 通知列表 |
| GET | /api/dm/* | 私信相关 |
| POST | /api/feedback | 提交反馈 |
| GET | /api/feedback/mine | 我的反馈（含回复） |
| GET | /api/debug/games | 调试：查看对局记录 |

---

## 注意事项

1. 首次启动会自动创建主管理员（从`.env`读取）；已存在时同步密码（不会清空其他管理员）
2. 管理后台已合并进游戏服（单进程，`/admin` 路径）；`ADMIN_KEY` 仅用于游戏服 `/api/admin/*` 接口的外部鉴权
3. 聊天记录默认保留15天
4. 五子棋禁手只对黑棋（先手）生效，AI在禁手模式下会主动规避禁手点，AI触发禁手也会判负
5. 人机对战退出后房间会自动删除
6. 国际象棋AI使用Unicode棋子符号显示，AI可执黑（aiColor参数）
7. 棋盘回放支持四种游戏的完整棋谱浏览
8. 静态资源已禁用缓存，HTML用 `?v=N` 版本号，改前端后需 `Ctrl+F5` 强制刷新
9. PvP模式悔棋/求和需要对手同意；PvE模式AI自动同意悔棋（撤到玩家自己的上一步）、拒绝求和
10. 国际象棋逼和、五十回合（100半回合无吃子且无兵步）、三次重复局面、子力不足均为平局，不记录胜负；中国象棋将杀/困毙均判负
11. 反馈系统仅主管理员可见，回复后自动发送站内通知
12. filterSensitive函数返回过滤后的字符串（非对象），注意调用方式
13. **观战功能**：PvP房间未满弹窗询问对局/观战，已满自动观战；PvE直接进入对局
14. 观战者只能看棋和聊天，不能走棋/悔棋/求和/认输/重开（服务端+前端双重校验）
15. 玩家退出房间会清理其名字，剩余玩家自动重置等待新对手；死连接在加入时自动清理
16. 围棋已实现简单劫（禁止立即提回上一手被提的棋）
17. Turnstile 验证码是一次性的：每次提交失败后前端自动重置控件；未配置 `TURNSTILE_SECRET_KEY` 时服务端跳过验证
18. 排行榜"总场"为所选棋类的场次（`gameCounts`），非全品类总场
19. 游客（免注册）对局全程不落库；断线重连免验仅限30秒宽限期内回到原座位，再次主动进房仍需人机验证；未配置 `TURNSTILE_SECRET_KEY` 时验证恒过（本地开发）

## 已修复的关键Bug

### 高危（观战权限 / AI正确性）
- 观战者可认输终结对局（resign 无身份校验）
- 观战者可发起悔棋/求和导致棋局永久卡死（turn=0）
- 观战者点击棋盘可发出 move 消息（turn===0 时 myColor===turn）
- 五子棋AI禁手模式主动走出三三/四四致负（搜索不规避禁手）
- 中国象棋AI识别不出杀棋（将杀检测用错攻击方颜色）

### 中危（对局完整性）
- 退出判负记录 loser 全是"对手"（先删 names 再 recordGame）
- PvE悔棋只撤一手导致玩家连走两手（现撤到玩家自己的上一步）
- 重复 join 一人控制双方；AI条目被误删后重新 push
- 退大厅时先手选择/悔棋/求和弹窗残留盖住界面
- 登出不清理重连定时器（用空 token 无效重连5次）
- 五子棋长连禁手失效（checkGomokuWin 先命中）；跳四/跳三漏检
- 国际象棋 AI 和选手同方（intlGetAIMove 硬编码白方）

### 低危（稳定性 / 死代码）
- 服务端 addChat 未定义（AI拒绝求和消息丢失）
- 模块级隐式全局 currentRoom 导致兜底逻辑失效
- 围棋无劫争可无限互提（已实现简单劫）
- 中国象棋困毙评分当和棋、服务端判负（minimax 与判定不一致）
- intlMinimax 死代码残留
- game3.js 中 switchNewMsgTab / submitAppeal 引用不存在元素
- .env 缺 ADMIN_KEY 导致管理后台看不到实时对局
- waiting_choice 发给正在选择先手的玩家自己
- PvE 弹出"对局/观战"选择框（应直接进入）
- 双方退出后重进看到上次棋盘（加入时未重置房间）

### 游戏逻辑（早期）
- 围棋气数重复计算（空点未去重）
- 围棋AI眼位参数顺序颠倒
- 围棋真眼判断缺少对角线检查
- 围棋AI自杀着法导致游戏卡死（现改为pass）
- 国际象棋吃过路兵永远无法触发
- 国际象棋王车易位权利永不丧失
- 国际象棋易位未检查王是否被将军
- 国际象棋minimax撤销走子崩溃（升变/易位状态损坏）
- 五子棋AI触发禁手未记录对局

### 服务器（早期）
- restart不支持国际象棋（变五子棋盘）
- 走棋未校验游戏是否开始
- PvE模式悔棋/求和永久挂起
- 国际象棋逼和被错误记录为胜负
- 国际象棋/围棋缺少AI先手逻辑
- 修改用户名未同步GameLog/Ban记录
- filterSensitive返回值按对象解构导致undefined（反馈/私信/聊天）
- 消息处理器依赖 per-connection currentRoom（改为 findRoomByWs 查找）

### 前端（早期）
- 国际象棋move消息处理崩溃
- 断线重连丢失禁手参数
- 主题切换后棋盘不重绘
- 滑块选择器被.card button样式覆盖
- 反馈按钮点击无效（openFeedbackDialog 未定义）
- 禁手规则选择区显示不完整（max-height 裁剪）

### 管理员系统
- initMainAdmin每次重启清空所有管理员
- 大部分API无鉴权保护
- 对局回放索引错位
- 对局记录winner显示错误

