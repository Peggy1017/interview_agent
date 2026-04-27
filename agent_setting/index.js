// 1. 引入我们安装的包
const express = require('express');
const mongoose = require('mongoose');
const http = require('http');
const { Server } = require('socket.io');
require('dotenv').config(); // 读取 .env 文件中的环境变量
const path = require('path');
const fs = require('fs');

// 2. 创建一个 Express 应用
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});
const port = process.env.PORT || 3000; // 服务器端口，默认为3000

// 存储在线用户的 socket 映射
const onlineUsers = new Map(); // username -> socket.id

// 3. 连接 MongoDB 数据库
// 确保连接到 test 数据库
const mongoUri = process.env.MONGODB_URI;
const dbName = 'test';
// 如果 URI 中没有指定数据库，添加数据库名称
const finalUri = mongoUri.includes('/?')
  ? mongoUri.replace('/?', `/${dbName}?`)
  : mongoUri.includes('?')
    ? mongoUri.replace('?', `/${dbName}?`)
    : `${mongoUri}/${dbName}`;

mongoose.connect(finalUri)
  .then(() => {
    console.log(`Successfully connected to MongoDB database: ${dbName}!`);
    // 初始化测试用户
    initializeTestUsers();
    // 初始化内置面试官/岗位目录
    ensureBuiltinRoleCatalog().catch((e) => console.error('[roles.catalog.init]', e));
  })
  .catch(err => console.error('Connection failed:', err));

// 初始化测试用户函数
async function initializeTestUsers() {
  try {
    const testUsers = [
      { username: 'UserA', email: 'usera@test.com', password: 'password123' },
      { username: 'UserB', email: 'userb@test.com', password: 'password123' },
      { username: 'UserC', email: 'userc@test.com', password: 'password123' }
    ];

    for (const userData of testUsers) {
      const existingUser = await User.findOne({ username: userData.username });
      if (!existingUser) {
        const newUser = new User(userData);
        await newUser.save();
        console.log(`Test user created: ${userData.username}`);
      } else {
        console.log(`Test user already exists: ${userData.username}`);
      }
    }
    console.log('Test users initialization completed!');
  } catch (err) {
    console.error('Error initializing test users:', err);
  }
}

// 4. 启用 CORS 以允许移动应用访问
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header(
    'Access-Control-Allow-Headers',
    'Origin, X-Requested-With, Content-Type, Accept, Authorization',
  );
  if (req.method === 'OPTIONS') {
    res.sendStatus(200);
  } else {
    next();
  }
});

// 5. 让我们的服务器可以解析 JSON 格式的请求体（比如POST请求发来的数据）
// 增加请求体大小限制以支持图片上传（10MB）
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
/** 语音识别 file_url 公网访问（配合 PUBLIC_BASE_URL + qwen3-asr-flash-filetrans） */
const ASR_PUBLIC_DIR = path.join(__dirname, 'public', 'asr-temp');
if (!fs.existsSync(ASR_PUBLIC_DIR)) {
  fs.mkdirSync(ASR_PUBLIC_DIR, { recursive: true });
}
app.use('/asr-temp', express.static(ASR_PUBLIC_DIR));
// 6. 定义 User 模型（用户数据格式）
const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true
  },
  password: {
    type: String,
    required: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  currentTheme: {
    type: String,
    default: 'default_light'
  },
  lastLoginDate: {
    type: String,
    default: null
  },
  loginStreak: {
    type: Number,
    default: 0
  },
  avatar: {
    type: String,
    default: null // 用户头像 URL 或 base64
  },
  motto: {
    type: String,
    default: null // 用户座右铭
  },
  /** 模拟面试目标岗位（与前端 RoleId 对齐） */
  targetRoleId: {
    type: String,
    default: 'java_backend',
  },
  /** 面试偏好（与前端 InterviewPrefs 对齐） */
  interviewPrefs: {
    interviewRounds: { type: Number, default: 10, min: 5, max: 15 },
    interviewLanguage: { type: String, enum: ['zh', 'en'], default: 'zh' },
    feedbackMode: { type: String, enum: ['per_turn', 'summary'], default: 'per_turn' },
  },
  /** 个性化面试官偏好：主/副 aiId（对应 prompts 文件名，不含 .md） */
  interviewAgentPrefs: {
    primaryAiId: { type: String, default: null },
    secondaryAiId: { type: String, default: null },
  },
  /** 个性化面试官偏好：主/副 RoleId（动态岗位）；aiId 目前统一为 interview-coach */
  interviewRolePrefs: {
    primaryRoleId: { type: String, default: null },
    secondaryRoleId: { type: String, default: null },
  },
  /** 能力成长曲线：各岗位最近一次大模型分析（非 refresh 时复用） */
  growthInsightLlmByRole: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
});

// 创建 User 模型
const User = mongoose.model('User', userSchema);

// 7. 定义 Message 模型（数据格式）
const messageSchema = new mongoose.Schema({
  fromUser: {
    type: String,
    required: true
  },
  toUser: {
    type: String,
    required: true
  },
  text: {
    type: String,
    required: true
  },
  timestamp: {
    type: Date,
    default: Date.now
  }
});

// 创建一个名为 'Message' 的模型，它对应数据库中的 'messages' 集合
const Message = mongoose.model('Message', messageSchema);

// 定义 Todo 模型（任务数据格式）
const todoSchema = new mongoose.Schema({
  userId: {
    type: String,
    required: true
  },
  text: {
    type: String,
    required: true
  },
  completed: {
    type: Boolean,
    default: false
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  completedAt: {
    type: Date
  },
  startedAt: {
    type: Date
  },
  tag: {
    id: String,
    name: String,
    color: String
  },
  duration: Number, // 实际时长（分钟）- 从计时器记录
  priority: Number, // 紧急性（数字越小越紧急）
  notes: String // 备注
});

const Todo = mongoose.model('Todo', todoSchema);

// AI 模拟面试会话（与私信 Message 区分）
const interviewConversationSchema = new mongoose.Schema({
  userId: { type: String, required: true, index: true },
  /** 提示词 / AI 配置标识，对应 prompts 下文件名（不含 .md） */
  aiId: { type: String, default: 'interview-coach', index: true },
  /** 岗位/角色 id，前端传入 */
  roleId: { type: String, default: 'java_backend' },
  title: { type: String, default: '模拟面试' },
  /** 是否已完成整场面试（如 10 轮技术问答结束进入收尾） */
  completed: { type: Boolean, default: false },
  completedAt: { type: Date, default: null },
  /** 综合分 0–100，可选；由业务在结束时写入 */
  score: { type: Number, default: null },
  /** 薄弱项简述，可选 */
  weaknesses: { type: String, default: '' },
  /** 多维度评分报告缓存：LLM 生成的 overallScore、dimensions、suggestions 等 */
  interviewReport: { type: mongoose.Schema.Types.Mixed, default: null },
  /** 会话级候选人资料（如简历/PDF/Word 提取正文）；不受滑动窗口影响，供 Java system 持续参考 */
  candidateProfileContext: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});
const InterviewConversation = mongoose.model('InterviewConversation', interviewConversationSchema);

const interviewTurnSchema = new mongoose.Schema({
  conversationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'InterviewConversation',
    required: true,
    index: true,
  },
  userId: { type: String, required: true },
  role: { type: String, enum: ['user', 'assistant'], required: true },
  content: { type: String, required: true },
  /** 当前这句消息所处的面试阶段；供 Java 面试链路做真实阶段续聊与转场判断 */
  interviewPhase: { type: String, default: '' },
  /** 流式推理/思考过程（仅部分推理模型会在 SSE 中返回；非推理模型通常为空） */
  thinking: { type: String },
  createdAt: { type: Date, default: Date.now },
});
interviewTurnSchema.index({ conversationId: 1, createdAt: 1 });
const InterviewTurn = mongoose.model('InterviewTurn', interviewTurnSchema);
const JAVA_INTERVIEW_HISTORY_ROUNDS = 6;

// ==================== Interviewer Role Catalog (dynamic roles) ====================
const interviewerRoleSchema = new mongoose.Schema({
  roleId: { type: String, required: true, unique: true, index: true },
  displayName: { type: String, required: true },
  /** java | web | python | custom */
  group: { type: String, default: 'custom' },
  /** prompt/aiId：当前统一使用 interview-coach */
  aiId: { type: String, default: 'interview-coach' },
  /** 对应 agent_setting/knowledges 下的目录 key（如 03_Python_Algorithm） */
  knowledgeRootKey: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});
const InterviewerRole = mongoose.model('InterviewerRole', interviewerRoleSchema);

async function ensureBuiltinRoleCatalog() {
  const builtins = [
    { roleId: 'java_backend', displayName: 'Java', group: 'java', aiId: 'interview-coach', knowledgeRootKey: 'java_backend' },
    { roleId: 'web_frontend', displayName: 'Web', group: 'web', aiId: 'interview-coach', knowledgeRootKey: 'web_frontend' },
    { roleId: 'python_algorithm', displayName: 'Python', group: 'python', aiId: 'interview-coach', knowledgeRootKey: '03_Python_Algorithm' },
  ];
  for (const r of builtins) {
    await InterviewerRole.updateOne({ roleId: r.roleId }, { $setOnInsert: r }, { upsert: true });
  }
}

function slugifyRoleIdPart(s) {
  const raw = String(s || '').trim().toLowerCase();
  const out = raw
    .replace(/[\s/\\]+/g, '_')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return out || 'role';
}

function buildCustomRoleId(displayName) {
  const base = slugifyRoleIdPart(displayName).slice(0, 32);
  const tail = Date.now().toString(36).slice(-4);
  return `custom_${base}_${tail}`;
}

async function ensureKnowledgeDirs(knowledgeRootKey) {
  const rootAbs = path.join(__dirname, 'knowledges', knowledgeRootKey);
  await fs.promises.mkdir(path.join(rootAbs, 'Basic_Knowledge'), { recursive: true });
  await fs.promises.mkdir(path.join(rootAbs, 'Practical'), { recursive: true });
  return rootAbs;
}

/** GET /api/roles/catalog — 返回可选面试官/岗位（分组） */
app.get('/api/roles/catalog', async (req, res) => {
  try {
    const rows = await InterviewerRole.find({}).sort({ createdAt: 1 }).lean();
    res.json({
      roles: rows.map((r) => ({
        roleId: String(r.roleId),
        displayName: String(r.displayName),
        group: String(r.group || 'custom'),
        aiId: String(r.aiId || 'interview-coach'),
        knowledgeRootKey: String(r.knowledgeRootKey || ''),
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to load roles catalog' });
  }
});

/**
 * POST /api/roles/custom
 * body: { displayName }
 * 创建新 RoleId + 对应 knowledges 目录（Basic_Knowledge/Practical）
 */
app.post('/api/roles/custom', async (req, res) => {
  try {
    const displayName = String(req.body?.displayName || '').trim();
    if (!displayName) return res.status(400).json({ error: 'displayName is required' });
    const roleId = buildCustomRoleId(displayName);
    const knowledgeRootKey = roleId; // 自定义角色默认与 roleId 同名目录

    await ensureKnowledgeDirs(knowledgeRootKey);
    await ensureRolePrompts(roleId, displayName);
    const doc = await InterviewerRole.create({
      roleId,
      displayName,
      group: 'custom',
      aiId: 'interview-coach',
      knowledgeRootKey,
      createdAt: new Date(),
    });
    res.json({
      ok: true,
      role: {
        roleId: String(doc.roleId),
        displayName: String(doc.displayName),
        group: String(doc.group),
        aiId: String(doc.aiId),
        knowledgeRootKey: String(doc.knowledgeRootKey),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to create role' });
  }
});

function mapInterviewTurnsForJava(turns, maxRounds = JAVA_INTERVIEW_HISTORY_ROUNDS) {
  const list = Array.isArray(turns) ? turns : [];
  const maxTurns = Math.max(1, maxRounds) * 2;
  return list.slice(-maxTurns).map((t) => ({
    role: t.role,
    content: t.content,
    interviewPhase: typeof t.interviewPhase === 'string' && t.interviewPhase.trim() ? t.interviewPhase.trim() : undefined,
  }));
}

/** 个性化提升 · 岗位练习：仅完整完成 10 题并生成总评后落库 */
const learnPracticeSessionSchema = new mongoose.Schema({
  userId: { type: String, required: true, index: true },
  roleId: { type: String, required: true },
  overallScore: { type: Number, required: true },
  overallFeedback: { type: String, default: '' },
  /** 总评三段式（与模型 JSON 对齐）；旧文档可能为空，客户端回退 overallFeedback */
  overallSummary: { type: String, default: '' },
  overallTechnical: { type: String, default: '' },
  overallNonTechnical: { type: String, default: '' },
  rounds: { type: [mongoose.Schema.Types.Mixed], default: [] },
  completedAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
});
learnPracticeSessionSchema.index({ userId: 1, completedAt: -1 });
const LearnPracticeSession = mongoose.model('LearnPracticeSession', learnPracticeSessionSchema);

/** 个性化提升（须晚于 InterviewConversation 模型注册） */
const learnPlanLib = require('./lib/learn-plan');
const learnPracticeLib = require('./lib/learn-practice');

function clampInt(v, min, max, fallback) {
  const n = typeof v === 'number' ? v : parseInt(String(v), 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function serializeInterviewPrefs(userDoc) {
  const p = userDoc.interviewPrefs;
  return {
    interviewRounds: clampInt(p?.interviewRounds, 5, 15, 10),
    interviewLanguage: p?.interviewLanguage === 'en' ? 'en' : 'zh',
    feedbackMode: p?.feedbackMode === 'summary' ? 'summary' : 'per_turn',
  };
}

function normalizeInterviewPrefsPatch(body) {
  if (!body || typeof body !== 'object') return {};
  const out = {};
  if (body.interviewRounds != null) out.interviewRounds = clampInt(body.interviewRounds, 5, 15, 10);
  if (body.interviewLanguage === 'en' || body.interviewLanguage === 'zh') out.interviewLanguage = body.interviewLanguage;
  if (body.feedbackMode === 'summary' || body.feedbackMode === 'per_turn') out.feedbackMode = body.feedbackMode;
  return out;
}

function defaultInterviewPrefsObject() {
  return { interviewRounds: 10, interviewLanguage: 'zh', feedbackMode: 'per_turn' };
}

/** 主题目录（供 currentTheme 校验与 /api/themes；须早于 profilePayloadFromUser） */
const AVAILABLE_THEMES = [
  { id: 'default_light', name: 'Classic Light', nameZh: '经典浅色', price: 0, type: 'solid', colors: ['#F5F5F5'], isDefault: true },
  { id: 'default_dark', name: 'Classic Dark', nameZh: '经典深色', price: 0, type: 'solid', colors: ['#303030'], isDefault: true },
  { id: 'sunset_glow', name: 'Sunset Glow', nameZh: '日落余晖', price: 50, type: 'gradient', colors: ['#FF6B6B', '#FFA07A', '#FFD700'] },
  { id: 'ocean_breeze', name: 'Ocean Breeze', nameZh: '海洋微风', price: 50, type: 'gradient', colors: ['#667eea', '#764ba2'] },
  { id: 'aurora_night', name: 'Aurora Night', nameZh: '极光之夜', price: 80, type: 'gradient', colors: ['#0F2027', '#203A43', '#2C5364'] },
  { id: 'cherry_blossom', name: 'Cherry Blossom', nameZh: '樱花粉', price: 60, type: 'gradient', colors: ['#ffecd2', '#fcb69f'] },
  { id: 'mint_fresh', name: 'Mint Fresh', nameZh: '薄荷清新', price: 50, type: 'gradient', colors: ['#a8edea', '#fed6e3'] },
  { id: 'cosmic_purple', name: 'Cosmic Purple', nameZh: '宇宙紫', price: 100, type: 'gradient', colors: ['#4a00e0', '#8e2de2'] },
  { id: 'golden_hour', name: 'Golden Hour', nameZh: '黄金时刻', price: 70, type: 'gradient', colors: ['#f7971e', '#ffd200'] },
  { id: 'forest_dawn', name: 'Forest Dawn', nameZh: '森林黎明', price: 60, type: 'gradient', colors: ['#134e5e', '#71b280'] },
  { id: 'midnight_city', name: 'Midnight City', nameZh: '午夜都市', price: 120, type: 'gradient', colors: ['#232526', '#414345'] },
  { id: 'candy_dream', name: 'Candy Dream', nameZh: '糖果梦境', price: 80, type: 'gradient', colors: ['#f093fb', '#f5576c'] },
];

function isKnownThemeId(themeId) {
  const id = typeof themeId === 'string' ? themeId.trim() : '';
  if (!id) return false;
  return AVAILABLE_THEMES.some((t) => t.id === id);
}

/** 与 MongoDB User 文档字段对齐，供 profile / 登录返回（不含主色调、金币、已拥有主题） */
function profilePayloadFromUser(userDoc) {
  return {
    username: userDoc.username,
    email: userDoc.email,
    avatar: userDoc.avatar || null,
    targetRoleId: userDoc.targetRoleId || 'java_backend',
    interviewPrefs: serializeInterviewPrefs(userDoc),
    interviewAgentPrefs: {
      primaryAiId: userDoc.interviewAgentPrefs?.primaryAiId || null,
      secondaryAiId: userDoc.interviewAgentPrefs?.secondaryAiId || null,
    },
    interviewRolePrefs: {
      primaryRoleId: userDoc.interviewRolePrefs?.primaryRoleId || null,
      secondaryRoleId: userDoc.interviewRolePrefs?.secondaryRoleId || null,
    },
    motto: userDoc.motto || null,
    currentTheme: userDoc.currentTheme || 'default_light',
  };
}

// 8. 实现 API 端点

// 测试端点：GET / - 检查服务器是否运行
app.get('/', (req, res) => {
  res.json({ message: 'Server is running!', status: 'ok' });
});

/**
 * GET /api/interviews/learn-plan?userId=
 * 个性化提升（大模型根据已完成面试生成薄弱项 + 练习题）；放在文件前部确保进程加载时即注册
 */
async function handleLearnPlan(req, res) {
  try {
    const userId = String(req.query.userId || '').trim();
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    const data = await learnPlanLib.getLearnPlan(userId);
    res.json(data);
  } catch (err) {
    console.error('[learn-plan]', err);
    res.status(500).json({ error: err.message || '个性化提升生成失败' });
  }
}
app.get('/api/interviews/learn-plan', handleLearnPlan);
app.get('/api/interviews/learn-plan/', handleLearnPlan);

/**
 * POST /api/interviews/learn-practice/questions（含常见误写别名 interview 单数、learn-practive）
 */
async function handleLearnPracticeQuestions(req, res) {
  try {
    const userId = String(req.body.userId || '').trim();
    const roleId = String(req.body.roleId || 'java_backend').trim();
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    const data = await learnPracticeLib.generateQuestions({ userId, roleId });
    res.json(data);
  } catch (err) {
    console.error('[learn-practice/questions]', err);
    res.status(500).json({ error: err.message || '生成题目失败' });
  }
}
[
  '/api/interviews/learn-practice/questions',
  '/api/interview/learn-practice/questions',
  '/api/interviews/learn-practive/questions',
  '/api/interview/learn-practive/questions',
].forEach((p) => app.post(p, handleLearnPracticeQuestions));

async function handleLearnPracticeGrade(req, res) {
  try {
    const userId = String(req.body.userId || '').trim();
    const roleId = String(req.body.roleId || 'java_backend').trim();
    const questionIndex = Number(req.body.questionIndex);
    const question = String(req.body.question || '');
    const answer = String(req.body.answer || '');
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    if (!question.trim() || !answer.trim()) {
      return res.status(400).json({ error: 'question and answer are required' });
    }
    const data = await learnPracticeLib.gradeAnswer({
      userId,
      roleId,
      questionIndex,
      question,
      answer,
    });
    res.json(data);
  } catch (err) {
    console.error('[learn-practice/grade]', err);
    res.status(500).json({ error: err.message || '评分失败' });
  }
}
[
  '/api/interviews/learn-practice/grade',
  '/api/interview/learn-practice/grade',
  '/api/interviews/learn-practive/grade',
  '/api/interview/learn-practive/grade',
].forEach((p) => app.post(p, handleLearnPracticeGrade));

async function handleLearnPracticeSummary(req, res) {
  try {
    const userId = String(req.body.userId || '').trim();
    const roleId = String(req.body.roleId || 'java_backend').trim();
    const rounds = req.body.rounds;
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    const data = await learnPracticeLib.summarizePractice({ userId, roleId, rounds });
    const doc = await LearnPracticeSession.create({
      userId,
      roleId: roleId === 'web_frontend' ? 'web_frontend' : roleId === 'python_algorithm' ? 'python_algorithm' : 'java_backend',
      overallScore: data.overallScore,
      overallFeedback: data.overallFeedback,
      overallSummary: data.overallSummary ?? '',
      overallTechnical: data.overallTechnical ?? '',
      overallNonTechnical: data.overallNonTechnical ?? '',
      rounds: Array.isArray(rounds) ? rounds : [],
      completedAt: new Date(),
    });
    res.json({ ...data, sessionId: String(doc._id) });
  } catch (err) {
    console.error('[learn-practice/summary]', err);
    res.status(500).json({ error: err.message || '总评失败' });
  }
}
[
  '/api/interviews/learn-practice/summary',
  '/api/interview/learn-practice/summary',
  '/api/interviews/learn-practive/summary',
  '/api/interview/learn-practive/summary',
].forEach((p) => app.post(p, handleLearnPracticeSummary));

async function handleLearnPracticeHistory(req, res) {
  try {
    const userId = String(req.query.userId || '').trim();
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(20, Math.max(1, parseInt(String(req.query.pageSize || '3'), 10) || 3));
    const out = await learnPracticeLib.listHistory({ userId, page, pageSize });
    res.json(out);
  } catch (err) {
    console.error('[learn-practice/history]', err);
    res.status(500).json({ error: err.message || '加载历史失败' });
  }
}
[
  '/api/interviews/learn-practice/history',
  '/api/interview/learn-practice/history',
  '/api/interviews/learn-practive/history',
  '/api/interview/learn-practive/history',
].forEach((p) => app.get(p, handleLearnPracticeHistory));

async function handleLearnPracticeSession(req, res) {
  try {
    const userId = String(req.query.userId || '').trim();
    const id = String(req.params.id || '').trim();
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    if (!id) return res.status(400).json({ error: 'id is required' });
    const data = await learnPracticeLib.getSession({ userId, sessionId: id });
    res.json(data);
  } catch (err) {
    console.error('[learn-practice/session]', err);
    const status = err.message === 'Not found' ? 404 : 500;
    res.status(status).json({ error: err.message || '加载失败' });
  }
}
[
  '/api/interviews/learn-practice/session/:id',
  '/api/interview/learn-practice/session/:id',
  '/api/interviews/learn-practive/session/:id',
  '/api/interview/learn-practive/session/:id',
].forEach((p) => app.get(p, handleLearnPracticeSession));

async function handleLearnPracticeSessionRefreshFeedback(req, res) {
  try {
    const userId = String(req.body.userId || '').trim();
    const id = String(req.params.id || '').trim();
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    if (!id) return res.status(400).json({ error: 'id is required' });
    const data = await learnPracticeLib.refreshSessionFeedback({ userId, sessionId: id });
    res.json(data);
  } catch (err) {
    console.error('[learn-practice/session/refresh-feedback]', err);
    const msg = err.message || '刷新失败';
    const status =
      msg === 'Not found' ? 404 : msg.includes('须为 10') || msg.includes('必须提交 10') ? 400 : 500;
    res.status(status).json({ error: msg });
  }
}
[
  '/api/interviews/learn-practice/session/:id/refresh-feedback',
  '/api/interview/learn-practice/session/:id/refresh-feedback',
  '/api/interviews/learn-practive/session/:id/refresh-feedback',
  '/api/interview/learn-practive/session/:id/refresh-feedback',
].forEach((p) => app.post(p, handleLearnPracticeSessionRefreshFeedback));

/** 扁平路径：body JSON { userId, sessionId }，供部分网关不好转发「深层路径」时使用 */
async function handleLearnPracticeRefreshFeedbackFlat(req, res) {
  try {
    const userId = String(req.body.userId || '').trim();
    const sessionId = String(req.body.sessionId || '').trim();
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    if (!sessionId) return res.status(400).json({ error: 'sessionId is required' });
    const data = await learnPracticeLib.refreshSessionFeedback({ userId, sessionId });
    res.json(data);
  } catch (err) {
    console.error('[learn-practice/refresh-feedback]', err);
    const msg = err.message || '刷新失败';
    const status =
      msg === 'Not found' ? 404 : msg.includes('须为 10') || msg.includes('必须提交 10') ? 400 : 500;
    res.status(status).json({ error: msg });
  }
}
[
  '/api/interviews/learn-practice/refresh-feedback',
  '/api/interview/learn-practice/refresh-feedback',
  '/api/interviews/learn-practive/refresh-feedback',
  '/api/interview/learn-practive/refresh-feedback',
].forEach((p) => app.post(p, handleLearnPracticeRefreshFeedbackFlat));

// 初始化端点：POST /init-users - 手动初始化测试用户
app.post('/init-users', async (req, res) => {
  try {
    await initializeTestUsers();
    res.json({ message: 'Test users initialization completed!' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to initialize users: ' + err.message });
  }
});

// 认证端点：POST /auth/register - 用户注册
app.post('/auth/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({ error: 'All fields are required' });
    }

    // 检查用户名是否已存在
    const existingUser = await User.findOne({ $or: [{ username }, { email }] });
    if (existingUser) {
      return res.status(400).json({ error: 'Username or email already exists' });
    }

    // 创建新用户（实际应用中应该对密码进行哈希处理）
    /** 目标岗位 + 面试偏好：写入 MongoDB，与个人中心 / PATCH profile 一致 */
    const { targetRoleId, interviewPrefs } = req.body;
    const roleOk =
      typeof targetRoleId === 'string' &&
      (targetRoleId === 'java_backend' || targetRoleId === 'web_frontend' || targetRoleId === 'python_algorithm');
    const newUser = new User({
      username,
      email,
      password, // 注意：实际应用中应该使用 bcrypt 等库对密码进行哈希
      targetRoleId: roleOk ? targetRoleId : 'java_backend',
    });
    if (interviewPrefs && typeof interviewPrefs === 'object') {
      newUser.interviewPrefs = {
        ...defaultInterviewPrefsObject(),
        ...normalizeInterviewPrefsPatch(interviewPrefs),
      };
    } else {
      newUser.interviewPrefs = defaultInterviewPrefsObject();
    }

    await newUser.save();
    res.status(201).json({
      message: 'User registered successfully',
      ...profilePayloadFromUser(newUser),
    });
  } catch (err) {
    res.status(400).json({ error: 'Registration failed: ' + err.message });
  }
});

// 认证端点：POST /auth/login - 用户登录
app.post('/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    // 查找用户
    const user = await User.findOne({ username });
    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    // 验证密码（实际应用中应该使用 bcrypt 比较哈希后的密码）
    if (user.password !== password) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    res.json({
      message: 'Login successful',
      ...profilePayloadFromUser(user),
    });
  } catch (err) {
    res.status(500).json({ error: 'Login failed: ' + err.message });
  }
});

// 端点：GET /users - 获取所有用户
app.get('/users', async (req, res) => {
  try {
    const users = await User.find().select('username email'); // 不返回密码
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch users: ' + err.message });
  }
});

// 端点：GET /users/:username/settings - 获取当前主题
app.get('/users/:username/settings', async (req, res) => {
  try {
    const { username } = req.params;
    const user = await User.findOne({ username }).select('currentTheme');
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json({ currentTheme: user.currentTheme || 'default_light' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch user settings: ' + err.message });
  }
});

// 端点：PUT /users/:username/settings - 更新当前主题
app.put('/users/:username/settings', async (req, res) => {
  try {
    const { username } = req.params;
    const { currentTheme } = req.body;

    if (!currentTheme || !isKnownThemeId(currentTheme)) {
      return res.status(400).json({ error: 'Valid currentTheme is required' });
    }

    const user = await User.findOne({ username });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    user.currentTheme = String(currentTheme).trim();
    await user.save();

    res.json({ message: 'Settings updated successfully', currentTheme: user.currentTheme });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update user settings: ' + err.message });
  }
});

// 端点：PUT /users/:username - 更新用户信息（用户名、密码、头像、座右铭）
app.put('/users/:username', async (req, res) => {
  try {
    const { username } = req.params;
    const { newUsername, password, avatar, motto } = req.body;
    
    const user = await User.findOne({ username });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // 更新用户名（如果提供且不同）
    if (newUsername && newUsername !== username) {
      // 检查新用户名是否已存在
      const existingUser = await User.findOne({ username: newUsername });
      if (existingUser) {
        return res.status(400).json({ error: 'Username already exists' });
      }
      user.username = newUsername;
    }
    
    // 更新密码（如果提供）
    if (password) {
      user.password = password; // 注意：实际应用中应该使用 bcrypt 哈希
    }
    
    // 更新头像（如果提供）
    if (avatar !== undefined) {
      user.avatar = avatar;
    }
    
    // 更新座右铭（如果提供）
    if (motto !== undefined) {
      // 和用户名类似：空字符串或只有空格时设为 null，否则保留原始值（包括空格）
      user.motto = (motto && motto.trim()) ? motto : null;
      console.log('Updating motto:', { received: motto, saved: user.motto });
    }
    
    await user.save();
    
    // 重新查询用户以确保获取最新数据
    const updatedUser = await User.findOne({ username: user.username }).select('username avatar motto');
    
    // 确保 motto 字段始终返回（即使是 null）
    const responseData = { 
      message: 'User updated successfully', 
      username: updatedUser.username,
      avatar: updatedUser.avatar || null,
      motto: updatedUser.motto || null  // 确保始终返回 motto，即使是 null
    };
    
    console.log('User update response:', responseData);
    res.json(responseData);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update user: ' + err.message });
  }
});

// 端点：GET /users/:username - 获取用户信息
app.get('/users/:username', async (req, res) => {
  try {
    const { username } = req.params;
    const user = await User.findOne({ username }).select('username email avatar motto currentTheme');
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    // 确保 motto 字段始终返回（即使是 null）
    const responseData = {
      username: user.username,
      email: user.email,
      avatar: user.avatar || null,
      motto: user.motto || null, // 确保始终返回 motto，即使是 null
      currentTheme: user.currentTheme || 'default_light',
    };
    console.log('GET user response:', responseData);
    res.json(responseData);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch user: ' + err.message });
  }
});

/** GET /api/users/:username/profile — 个人中心（与 User 模型字段对齐，供 App 同步） */
app.get('/api/users/:username/profile', async (req, res) => {
  try {
    const { username } = req.params;
    const user = await User.findOne({ username }).select(
      'username email avatar targetRoleId interviewPrefs interviewAgentPrefs interviewRolePrefs motto currentTheme',
    );
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(profilePayloadFromUser(user));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch profile: ' + err.message });
  }
});

const MAX_AVATAR_CHARS = 4_500_000; // data URL base64 上限（约 10MB JSON 内安全）

function normalizeAvatarInput(avatar) {
  if (avatar === null || avatar === '') return { ok: true, value: null };
  if (typeof avatar !== 'string') return { ok: false, error: 'avatar must be string, null, or empty' };
  const s = avatar.trim();
  if (s.length > MAX_AVATAR_CHARS) return { ok: false, error: 'Avatar payload too large' };
  if (s.startsWith('data:image/')) return { ok: true, value: s };
  if (s.startsWith('http://') || s.startsWith('https://')) return { ok: true, value: s };
  return { ok: false, error: 'Avatar must be a data:image/... URL or http(s) URL' };
}

/** PATCH /api/users/:username/profile — 更新目标岗位、面试偏好、头像、邮箱等 */
app.patch('/api/users/:username/profile', async (req, res) => {
  try {
    const { username } = req.params;
    const { targetRoleId, interviewPrefs, interviewAgentPrefs, interviewRolePrefs, email, motto, currentTheme, avatar } = req.body;
    const user = await User.findOne({ username });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (typeof targetRoleId === 'string' && targetRoleId.trim()) {
      user.targetRoleId = targetRoleId.trim();
    }
    if (interviewPrefs && typeof interviewPrefs === 'object') {
      user.set('interviewPrefs', {
        ...serializeInterviewPrefs(user),
        ...normalizeInterviewPrefsPatch(interviewPrefs),
      });
    }
    if (interviewAgentPrefs !== undefined) {
      if (interviewAgentPrefs === null) {
        user.set('interviewAgentPrefs', { primaryAiId: null, secondaryAiId: null });
      } else if (interviewAgentPrefs && typeof interviewAgentPrefs === 'object') {
        const pick = (v) => {
          const s = typeof v === 'string' ? v.trim() : '';
          if (!s) return null;
          if (!/^[a-zA-Z0-9][a-zA-Z0-9_\-.]{0,80}$/.test(s)) return null;
          return s;
        };
        const next = {
          primaryAiId: pick(interviewAgentPrefs.primaryAiId),
          secondaryAiId: pick(interviewAgentPrefs.secondaryAiId),
        };
        user.set('interviewAgentPrefs', next);
      } else {
        return res.status(400).json({ error: 'interviewAgentPrefs must be object or null' });
      }
    }
    if (interviewRolePrefs !== undefined) {
      if (interviewRolePrefs === null) {
        user.set('interviewRolePrefs', { primaryRoleId: null, secondaryRoleId: null });
      } else if (interviewRolePrefs && typeof interviewRolePrefs === 'object') {
        const pickRole = (v) => {
          const s = typeof v === 'string' ? v.trim() : '';
          if (!s) return null;
          if (!/^[a-zA-Z0-9][a-zA-Z0-9_\-]{0,80}$/.test(s)) return null;
          return s;
        };
        user.set('interviewRolePrefs', {
          primaryRoleId: pickRole(interviewRolePrefs.primaryRoleId),
          secondaryRoleId: pickRole(interviewRolePrefs.secondaryRoleId),
        });
      } else {
        return res.status(400).json({ error: 'interviewRolePrefs must be object or null' });
      }
    }
    if (avatar !== undefined) {
      const av = normalizeAvatarInput(avatar);
      if (!av.ok) {
        return res.status(400).json({ error: av.error });
      }
      user.avatar = av.value;
    }
    if (typeof email === 'string' && email.trim()) {
      const lower = email.trim().toLowerCase();
      const dup = await User.findOne({ email: lower, username: { $ne: username } });
      if (dup) {
        return res.status(400).json({ error: 'Email already in use' });
      }
      user.email = lower;
    }
    if (motto !== undefined) {
      user.motto = motto && String(motto).trim() ? String(motto).trim() : null;
    }
    if (typeof currentTheme === 'string' && isKnownThemeId(currentTheme)) {
      user.currentTheme = currentTheme.trim();
    }
    await user.save();
    res.json(profilePayloadFromUser(user));
  } catch (err) {
    res.status(500).json({ error: 'Failed to update profile: ' + err.message });
  }
});

/** POST /auth/change-password — 修改密码（明文比对，生产环境请换 bcrypt） */
app.post('/auth/change-password', async (req, res) => {
  try {
    const { username, currentPassword, newPassword } = req.body;
    if (!username || !currentPassword || !newPassword) {
      return res.status(400).json({ error: 'username, currentPassword and newPassword are required' });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }
    const user = await User.findOne({ username });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (user.password !== currentPassword) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
    user.password = newPassword;
    await user.save();
    res.json({ message: 'Password updated successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to change password: ' + err.message });
  }
});

// 端点1：GET /messages - 获取消息（支持查询参数过滤）
app.get('/messages', async (req, res) => {
  try {
    const { fromUser, toUser } = req.query;

    let query = {};
    // 如果提供了 fromUser 和 toUser，返回他们之间的所有消息
    if (fromUser && toUser) {
      query = {
        $or: [
          { fromUser: fromUser, toUser: toUser },
          { fromUser: toUser, toUser: fromUser }
        ]
      };
    }

    const messages = await Message.find(query).sort({ timestamp: 1 }); // 按时间升序排列
    res.json(messages); // 将消息列表以JSON格式返回
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch messages: ' + err.message });
  }
});

// 端点2：POST /messages - 保存一条新消息
app.post('/messages', async (req, res) => {
  try {
    // 从请求体中获取数据
    const { fromUser, toUser, text } = req.body;

    // 验证必需字段
    if (!fromUser || !toUser || !text) {
      return res.status(400).json({ error: 'fromUser, toUser, and text are required' });
    }

    // 在数据库中创建一条新消息
    const newMessage = new Message({
      fromUser,
      toUser,
      text
      // timestamp 会自动生成
    });
    const savedMessage = await newMessage.save();

    // 返回保存成功的消息
    res.status(201).json(savedMessage);
  } catch (err) {
    res.status(400).json({ error: 'Failed to save message: ' + err.message });
  }
});

// Todo API 端点

// GET /api/todos - 获取用户的所有任务
app.get('/api/todos', async (req, res) => {
  try {
    const { userId } = req.query;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }
    const todos = await Todo.find({ userId }).sort({ createdAt: -1 });
    
    // 调试日志：显示返回的任务日期
    console.log('=== GET /api/todos - Fetching tasks ===');
    console.log('Total tasks found:', todos.length);
    todos.forEach((todo, index) => {
      console.log(`Task ${index + 1}:`, {
        text: todo.text,
        createdAt: todo.createdAt,
        createdAtISO: todo.createdAt.toISOString(),
        createdAtUTCYear: todo.createdAt.getUTCFullYear(),
        createdAtUTCMonth: todo.createdAt.getUTCMonth() + 1,
        createdAtUTCDay: todo.createdAt.getUTCDate(),
      });
    });
    console.log('=== End GET /api/todos ===\n');
    
    res.json(todos);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch todos: ' + err.message });
  }
});

// POST /api/todos - 创建新任务
app.post('/api/todos', async (req, res) => {
  try {
    const { userId, text, tag, duration, priority, notes, createdAt } = req.body;
    if (!userId || !text) {
      return res.status(400).json({ error: 'userId and text are required' });
    }
    
    // 处理日期：如果提供了 createdAt（格式为 YYYY-MM-DD），则使用它
    // 否则使用当前日期（时间设为 00:00:00）
    let taskCreatedAt;
    if (createdAt) {
      // 如果格式为 YYYY-MM-DD，解析为日期并设置时间为 00:00:00（UTC）
      const dateParts = createdAt.split('-');
      if (dateParts.length === 3) {
        const year = parseInt(dateParts[0], 10);
        const month = parseInt(dateParts[1], 10) - 1; // 月份从 0 开始
        const day = parseInt(dateParts[2], 10);
        // 使用 UTC 时间创建日期，避免时区问题
        taskCreatedAt = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
      } else {
        // 如果不是 YYYY-MM-DD 格式，尝试直接解析
        taskCreatedAt = new Date(createdAt);
      }
    } else {
      // 如果没有提供，使用当前日期（时间设为 00:00:00 UTC）
      const now = new Date();
      taskCreatedAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
    }
    
    console.log('=== POST /api/todos - Creating new task ===');
    console.log('Received createdAt (string):', createdAt);
    console.log('Parsed taskCreatedAt (Date object):', taskCreatedAt);
    console.log('taskCreatedAt ISO:', taskCreatedAt.toISOString());
    console.log('taskCreatedAt UTC Year:', taskCreatedAt.getUTCFullYear());
    console.log('taskCreatedAt UTC Month:', taskCreatedAt.getUTCMonth() + 1);
    console.log('taskCreatedAt UTC Day:', taskCreatedAt.getUTCDate());
    
    const newTodo = new Todo({
      userId,
      text,
      tag,
      duration,
      priority,
      notes,
      completed: false,
      createdAt: taskCreatedAt
    });
    const savedTodo = await newTodo.save();
    
    console.log('Saved createdAt (from DB):', savedTodo.createdAt);
    console.log('Saved createdAt ISO:', savedTodo.createdAt.toISOString());
    console.log('Saved createdAt UTC Year:', savedTodo.createdAt.getUTCFullYear());
    console.log('Saved createdAt UTC Month:', savedTodo.createdAt.getUTCMonth() + 1);
    console.log('Saved createdAt UTC Day:', savedTodo.createdAt.getUTCDate());
    console.log('=== End POST /api/todos ===\n');
    
    res.status(201).json(savedTodo);
  } catch (err) {
    console.error('POST /api/todos - Error:', err);
    res.status(400).json({ error: 'Failed to create todo: ' + err.message });
  }
});

// PUT /api/todos/:id - 更新任务（完成/取消完成或更新时长）
app.put('/api/todos/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { completed, userId, duration, startedAt, completedAt, text, tag, priority, notes } = req.body;

    // 验证用户ID
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    // 查找任务并验证所有权
    const todo = await Todo.findById(id);
    if (!todo) {
      return res.status(404).json({ error: 'Todo not found' });
    }

    // 验证任务是否属于该用户
    if (todo.userId !== userId) {
      return res.status(403).json({ error: 'You do not have permission to update this todo' });
    }

    const updateData = {};
    if (text !== undefined) updateData.text = text;
    
    // 优先处理 completedAt：如果明确提供了 completedAt，使用它
    if (completedAt !== undefined && completedAt !== null) {
      updateData.completedAt = new Date(completedAt);
      // 如果有 completedAt，确保任务标记为已完成
      if (completed === undefined) {
        updateData.completed = true;
      }
    }
    
    // 处理 completed 状态
    if (completed !== undefined) {
      updateData.completed = completed;
      // 如果 completedAt 没有被设置，根据 completed 状态设置
      if (updateData.completedAt === undefined) {
        if (completed) {
          updateData.completedAt = completedAt ? new Date(completedAt) : new Date();
        } else {
          updateData.completedAt = null;
        }
      }
    }
    
    if (startedAt !== undefined) {
      updateData.startedAt = startedAt ? new Date(startedAt) : null;
    }
    if (duration !== undefined) updateData.duration = duration;
    if (tag !== undefined) updateData.tag = tag;
    if (priority !== undefined) updateData.priority = priority;
    if (notes !== undefined) updateData.notes = notes;

    const updatedTodo = await Todo.findByIdAndUpdate(id, updateData, { new: true });
    res.json(updatedTodo);
  } catch (err) {
    res.status(400).json({ error: 'Failed to update todo: ' + err.message });
  }
});

// DELETE /api/todos/:id - 删除任务
app.delete('/api/todos/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId } = req.query;

    // 验证用户ID
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    // 查找任务并验证所有权
    const todo = await Todo.findById(id);
    if (!todo) {
      return res.status(404).json({ error: 'Todo not found' });
    }

    // 验证任务是否属于该用户
    if (todo.userId !== userId) {
      return res.status(403).json({ error: 'You do not have permission to delete this todo' });
    }

    await Todo.findByIdAndDelete(id);
    res.json({ message: 'Todo deleted successfully' });
  } catch (err) {
    res.status(400).json({ error: 'Failed to delete todo: ' + err.message });
  }
});

// GET /api/todos/stats - 获取统计数据
app.get('/api/todos/stats', async (req, res) => {
  try {
    const { userId, period } = req.query; // period: 'day', 'week', 'month'
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const now = new Date();
    let startDate = new Date();

    if (period === 'day') {
      startDate.setHours(0, 0, 0, 0);
    } else if (period === 'week') {
      startDate.setDate(now.getDate() - 7);
    } else if (period === 'month') {
      startDate.setMonth(now.getMonth() - 1);
    }

    const todos = await Todo.find({
      userId,
      createdAt: { $gte: startDate }
    });

    const total = todos.length;
    const completed = todos.filter(t => t.completed).length;
    const pending = total - completed;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

    // 按标签统计（包含时长）
    const tagStats = {};
    todos.forEach(todo => {
      const tagId = todo.tag?.id || 'no-tag';
      if (!tagStats[tagId]) {
        tagStats[tagId] = {
          tag: todo.tag || { id: 'no-tag', name: '无标签', color: '#999' },
          total: 0,
          completed: 0,
          totalDuration: 0, // 总时长（分钟）
        };
      }
      tagStats[tagId].total++;

      // Calculate duration from start and end time if available
      let taskDuration = todo.duration;
      if (!taskDuration && todo.startedAt && todo.completedAt) {
        const durationMs = new Date(todo.completedAt).getTime() - new Date(todo.startedAt).getTime();
        const durationSeconds = Math.floor(durationMs / 1000);
        taskDuration = durationSeconds < 60 ? durationSeconds / 60 : Math.floor(durationSeconds / 60);
      }

      if (todo.completed) {
        tagStats[tagId].completed++;
      }

      // 累加所有任务的时长（包括已完成和未完成的，从计时器记录）
      if (taskDuration) {
        tagStats[tagId].totalDuration += taskDuration;
      }
    });

    // 按日期分组
    const dailyData = {};
    todos.forEach(todo => {
      const dateKey = new Date(todo.createdAt).toDateString();
      if (!dailyData[dateKey]) {
        dailyData[dateKey] = { total: 0, completed: 0 };
      }
      dailyData[dateKey].total++;
      if (todo.completed) {
        dailyData[dateKey].completed++;
      }
    });

    res.json({
      total,
      completed,
      pending,
      rate,
      tagStats: Object.values(tagStats),
      dailyData
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch stats: ' + err.message });
  }
});

// ==================== 主题与兼容接口（已移除金币 / 主色调 / 已拥有主题） ====================

// 货币奖励配置（保留常量，供旧客户端调用时不再写入余额）
const COIN_REWARDS = {
  TASK_COMPLETE: 5,
  FOCUS_SESSION: 10,
  DAILY_LOGIN: 3,
  STREAK_BONUS: 2,
  FIRST_TASK_OF_DAY: 5,
};

// GET /api/coins/:username — 兼容旧路径：不再返回金币与已拥有主题
app.get('/api/coins/:username', async (req, res) => {
  try {
    const { username } = req.params;
    const user = await User.findOne({ username });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({
      currentTheme: user.currentTheme || 'default_light',
      loginStreak: user.loginStreak || 0,
      message: '金币与主题购买已移除，主题可直接切换',
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch profile extras: ' + err.message });
  }
});

// GET /api/themes - 获取所有可用主题
app.get('/api/themes', (req, res) => {
  res.json(AVAILABLE_THEMES);
});

// POST /api/themes/buy — 已改为免费：仅校验主题存在
app.post('/api/themes/buy', async (req, res) => {
  try {
    const { username, themeId } = req.body;

    if (!username || !themeId) {
      return res.status(400).json({ error: 'Username and themeId are required' });
    }

    const user = await User.findOne({ username });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const theme = AVAILABLE_THEMES.find((t) => t.id === themeId);
    if (!theme) {
      return res.status(404).json({ error: 'Theme not found' });
    }

    res.json({
      success: true,
      message: `主题「${theme.nameZh || theme.name}」已开放使用（无需金币）`,
      themeId,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to buy theme: ' + err.message });
  }
});

// POST /api/themes/apply - 应用主题
app.post('/api/themes/apply', async (req, res) => {
  try {
    const { username, themeId } = req.body;

    if (!username || !themeId) {
      return res.status(400).json({ error: 'Username and themeId are required' });
    }

    const user = await User.findOne({ username });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (!isKnownThemeId(themeId)) {
      return res.status(400).json({ error: 'Unknown theme' });
    }

    await User.findOneAndUpdate({ username }, { currentTheme: themeId });

    res.json({
      success: true,
      message: 'Theme applied successfully',
      currentTheme: themeId
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to apply theme: ' + err.message });
  }
});

// POST /api/coins/reward — 兼容：不再写入金币
app.post('/api/coins/reward', async (req, res) => {
  try {
    const { username, rewardType } = req.body;

    if (!username || !rewardType) {
      return res.status(400).json({ error: 'Username and rewardType are required' });
    }

    const user = await User.findOne({ username });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({
      success: true,
      rewardType,
      message: '金币系统已移除',
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to reward: ' + err.message });
  }
});

// POST /api/coins/daily-login - 每日登录奖励
app.post('/api/coins/daily-login', async (req, res) => {
  try {
    const { username } = req.body;

    if (!username) {
      return res.status(400).json({ error: 'Username is required' });
    }

    const user = await User.findOne({ username });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const today = new Date().toDateString();
    const lastLogin = user.lastLoginDate;

    // 检查是否今天已经领取
    if (lastLogin === today) {
      return res.json({
        success: false,
        message: 'Already claimed today',
        loginStreak: user.loginStreak,
      });
    }

    // 计算连续登录
    let newStreak = 1;
    if (lastLogin) {
      const lastDate = new Date(lastLogin);
      const todayDate = new Date(today);
      const diffDays = Math.floor((todayDate - lastDate) / (1000 * 60 * 60 * 24));

      if (diffDays === 1) {
        newStreak = (user.loginStreak || 0) + 1;
      }
    }

    // 计算奖励：基础奖励 + 连续登录奖励
    await User.findOneAndUpdate(
      { username },
      {
        lastLoginDate: today,
        loginStreak: newStreak,
      }
    );

    res.json({
      success: true,
      message: 'Daily login streak updated (coins removed)',
      loginStreak: newStreak,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to claim daily login: ' + err.message });
  }
});

// ==================== 结束虚拟货币系统 API ====================

// ==================== AI / 知识库 / 提示词（对齐 AI_Interviewer 时可走 Java） ====================
// RAG：lib/knowledge.js（配置 AI_INTERVIEWER_BASE_URL → Java /interview-message/chat，否则本地 knowledges）。
// 面试流：INTERVIEW_USE_JAVA=true 且已配基址时 → Java /interview-message/chat；否则 Node llm + prompts。
const knowledge = require('./lib/knowledge');
const promptLoader = require('./lib/prompts');
const aiContext = require('./lib/aiContext');
const llm = require('./lib/llm');
const asr = require('./lib/asr');
const interviewReportLib = require('./lib/interview-report');
const growthInsightLib = require('./lib/growth-insight');
const interviewMeta = require('./lib/interview-meta');
const interviewDocumentLib = require('./lib/interview-document');
const aiInterviewerClient = require('./lib/ai-interviewer-client');
const interviewJavaBridge = require('./lib/interview-java-bridge');
const { buildZipSingleFile } = require('./lib/zip');
const multer = require('multer');
const uploadInterviewVoice = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 32 * 1024 * 1024 },
});
/** 面试聊天：PDF / Word 正文提取，multipart 字段名 document */
const uploadInterviewDocument = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const n = String(file.originalname || '').toLowerCase();
    if (/\.(pdf|docx|doc)$/i.test(n)) return cb(null, true);
    cb(new Error('仅支持 .pdf、.doc、.docx 文件'));
  },
});

/** 知识库 ZIP → 转发 AI_Interviewer /knowledge-document/upload-batch（字段名 file） */
const uploadKnowledgeZipMw = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const n = String(file.originalname || '').toLowerCase();
    if (n.endsWith('.zip')) return cb(null, true);
    cb(new Error('仅支持 .zip'));
  },
});

/** 知识库单文件上传：Markdown（.md） */
const uploadKnowledgeMdMw = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const n = String(file.originalname || '').toLowerCase();
    if (n.endsWith('.md')) return cb(null, true);
    cb(new Error('仅支持 .md'));
  },
});

async function ensureRolePrompts(roleId, displayName) {
  const rid = String(roleId || '').trim();
  if (!rid) return;
  const safe = rid.replace(/[^a-zA-Z0-9_\-]/g, '');
  if (!safe) return;
  const baseDir = path.join(__dirname, 'prompts', 'roles', safe);
  await fs.promises.mkdir(baseDir, { recursive: true });

  const writeIfMissing = async (rel, content) => {
    const full = path.join(baseDir, rel);
    try {
      await fs.promises.access(full);
      return;
    } catch {
      /* create */
    }
    await fs.promises.writeFile(full, content, 'utf8');
  };

  const titleName = String(displayName || safe).trim() || safe;
  await writeIfMissing(
    'interview-coach.md',
    `# ${titleName} · 模拟面试\n\n你是该岗位的面试官：态度严肃、严谨，专业克制。请结合知识库片段提问与追问，避免套话与跑题。\n`,
  );
  await writeIfMissing(
    'feedback.md',
    `# 面试打分 · ${titleName}（备用）\n\n> 正常情况由服务端先并入 **feedback.md** 再追加岗位句。若你只看到本文件，说明未加载到 feedback.md，请仍按下列执行。\n\n**岗位**：技术评语须贴合 **${titleName}**；避免把其它岗位主线当作本岗主线。\n`,
  );
  await writeIfMissing(
    'learn-practice-questions.md',
    `# 个性化提升 · 练习出题（${titleName}）\n\n**岗位边界（极其重要）**：\n\n- 当前为 **${titleName}** 练习；10 道题必须全部属于本岗位核心考点。\n\n**本岗题目覆盖侧重**：请围绕本岗位核心知识点覆盖基础到综合。\n`,
  );
  await writeIfMissing(
    'learn-practice-grade.md',
    `# 个性化提升 · 单题点评（${titleName}）\n\n你是资深 **${titleName}** 面试官：严肃、严谨，评语专业克制；保持面试官口吻。\n\n用户消息可能含知识库片段，可参考；仍以题目与作答为主。\n`,
  );

  try {
    await promptLoader.buildIndex();
  } catch {
    /* ignore */
  }
}

function safeKnowledgeCategory(v) {
  const t = String(v || '').trim();
  if (t === 'Basic_Knowledge' || t === 'Practical') return t;
  return null;
}

function safeKnowledgeRootKey(v) {
  const raw = String(v || '').trim();
  const key = raw || '03_Python_Algorithm';
  // allow digits/letters/_- and keep existing repo naming convention
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_\-\.]{0,64}$/.test(key)) return '03_Python_Algorithm';
  return key;
}

function safeFileStemFromName(name) {
  const n = String(name || '').trim();
  const base = path.basename(n);
  const lower = base.toLowerCase();
  if (!lower.endsWith('.md')) return null;
  const stem = base.replace(/\.md$/i, '');
  const cleaned = stem
    .replace(/[^\w\u4e00-\u9fa5\-. ]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'knowledge';
}

/** GET /api/knowledge/stats — 知识库索引配置与当前文件数 */
app.get('/api/knowledge/stats', async (req, res) => {
  try {
    const cfg = knowledge.getStatsSync();
    const files = await knowledge.getIndexedFiles();
    res.json({
      ...cfg,
      indexedFileCount: files.length,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/knowledge/search — body: { query, limit } */
app.post('/api/knowledge/search', async (req, res) => {
  try {
    const { query, limit } = req.body || {};
    const result = await knowledge.searchKnowledge(String(query || ''), {
      limit: limit != null ? Number(limit) : 15,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/knowledge/upload-md
 * multipart/form-data:
 * - file: .md
 * - category: Basic_Knowledge | Practical
 * - knowledgeRootKey: default 03_Python_Algorithm
 *
 * 行为：
 * - 永远先落盘到 agent_setting/knowledges/<knowledgeRootKey>/<category>/
 * - invalidateCache 让本地兜底检索立即可用
 * - 若配置 AI_INTERVIEWER_BASE_URL，则将同一文件打包 zip 发送到 Java /knowledge-document/upload-batch
 */
app.post('/api/knowledge/upload-md', uploadKnowledgeMdMw.single('file'), async (req, res) => {
  try {
    if (!req.file?.buffer) {
      return res.status(400).json({ error: '缺少 multipart 字段 file（.md）' });
    }
    const category = safeKnowledgeCategory(req.body?.category);
    if (!category) {
      return res.status(400).json({ error: 'category 必须为 Basic_Knowledge 或 Practical' });
    }
    const knowledgeRootKey = safeKnowledgeRootKey(req.body?.knowledgeRootKey);
    const stem = safeFileStemFromName(req.file.originalname) || 'knowledge';
    const safeName = `${stem}.md`;

    const knowledgeRootAbs = path.join(__dirname, 'knowledges', knowledgeRootKey);
    const targetDir = path.join(knowledgeRootAbs, category);
    await fs.promises.mkdir(targetDir, { recursive: true });
    const absPath = path.join(targetDir, safeName);
    await fs.promises.writeFile(absPath, req.file.buffer);

    try {
      knowledge.invalidateCache();
    } catch (_) {
      /* ignore */
    }

    let java = null;
    if (aiInterviewerClient.isConfigured()) {
      try {
        const zipPathInZip = `${knowledgeRootKey}/${category}/${safeName}`.replace(/\\/g, '/');
        const zipBuf = buildZipSingleFile({ pathInZip: zipPathInZip, data: req.file.buffer, mtime: new Date() });
        const message = await aiInterviewerClient.uploadKnowledgeZip(zipBuf, `knowledge-${knowledgeRootKey}.zip`);
        java = { ok: true, message };
      } catch (e) {
        java = { ok: false, error: e?.message ? String(e.message) : String(e) };
      }
    } else {
      java = { ok: false, error: '未配置 AI_INTERVIEWER_BASE_URL（仅本地兜底可用）' };
    }

    return res.json({
      ok: true,
      saved: {
        knowledgeRootKey,
        category,
        fileName: safeName,
        absPath,
      },
      java,
    });
  } catch (err) {
    const msg = err && err.message ? String(err.message) : '上传失败';
    return res.status(500).json({ error: msg });
  }
});

/** POST /api/knowledge/upload-zip — multipart 字段 file，转发 Java 建库（需 AI_INTERVIEWER_BASE_URL） */
app.post('/api/knowledge/upload-zip', uploadKnowledgeZipMw.single('file'), async (req, res) => {
  try {
    if (!aiInterviewerClient.isConfigured()) {
      return res.status(400).json({ error: '未配置 AI_INTERVIEWER_BASE_URL' });
    }
    if (!req.file?.buffer) {
      return res.status(400).json({ error: '缺少 multipart 字段 file（.zip）' });
    }
    const message = await aiInterviewerClient.uploadKnowledgeZip(req.file.buffer, req.file.originalname);
    res.json({ ok: true, message });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/ai/prompts — 列出 prompts/*.md */
app.get('/api/ai/prompts', async (req, res) => {
  try {
    const prompts = await promptLoader.listPromptNames();
    res.json({ prompts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/ai/prompts/:name — 读取单个提示词原文 */
app.get('/api/ai/prompts/:name', async (req, res) => {
  try {
    const text = await promptLoader.getPromptText(req.params.name);
    res.type('text/markdown; charset=utf-8').send(text);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

function slugifyAiIdPart(s) {
  const raw = String(s || '').trim().toLowerCase();
  const out = raw
    .replace(/[\s/\\]+/g, '-')
    .replace(/[^a-z0-9\-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return out || 'agent';
}

async function fileExists(p) {
  try {
    await fs.promises.stat(p);
    return true;
  } catch {
    return false;
  }
}

async function readKnowledgeSamples(knowledgeRootKey, maxFiles = 6, maxCharsPerFile = 900) {
  const root = path.join(__dirname, 'knowledges', knowledgeRootKey);
  const buckets = ['Basic_Knowledge', 'Practical'];
  const out = [];
  for (const b of buckets) {
    const dir = path.join(root, b);
    let entries = [];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (out.length >= maxFiles) break;
      if (!ent.isFile()) continue;
      const name = ent.name;
      if (!name.toLowerCase().endsWith('.md')) continue;
      const full = path.join(dir, name);
      let text = '';
      try {
        text = await fs.promises.readFile(full, 'utf8');
      } catch {
        continue;
      }
      const trimmed = String(text || '').trim();
      if (!trimmed) continue;
      out.push({
        category: b,
        file: `${knowledgeRootKey}/${b}/${name}`.replace(/\\/g, '/'),
        excerpt: trimmed.length > maxCharsPerFile ? `${trimmed.slice(0, maxCharsPerFile)}…` : trimmed,
      });
    }
  }
  return out;
}

/**
 * POST /api/ai/agents/generate
 * body JSON:
 * - agentDisplayName: string
 * - basePrompt: string (default interview-coach)
 * - knowledgeRootKey: string (default 03_Python_Algorithm)
 * - interviewLanguage?: zh|en (optional; affects wording only)
 *
 * 返回：{ aiId, promptFile, promptText }
 */
app.post('/api/ai/agents/generate', async (req, res) => {
  try {
    const body = req.body || {};
    const agentDisplayName = String(body.agentDisplayName || '').trim();
    if (!agentDisplayName) {
      return res.status(400).json({ error: 'agentDisplayName is required' });
    }
    const basePrompt = String(body.basePrompt || 'interview-coach').trim() || 'interview-coach';
    const knowledgeRootKey = safeKnowledgeRootKey(body.knowledgeRootKey);
    const interviewLanguage = body.interviewLanguage === 'en' ? 'en' : 'zh';

    let basePromptText = '';
    try {
      basePromptText = await promptLoader.getPromptText(basePrompt);
    } catch {
      basePromptText = await promptLoader.getPromptText('interview-coach').catch(() => '');
    }

    const samples = await readKnowledgeSamples(knowledgeRootKey, 6, 900);
    const samplesText =
      samples.length > 0
        ? samples
            .map((s, i) => `【样例 ${i + 1}】(${s.category}) ${s.file}\n${s.excerpt}`)
            .join('\n\n')
        : '（未在本地找到样例知识文件；仍需生成一个可用的面试官提示词。）';

    const idBase = slugifyAiIdPart(`${knowledgeRootKey}-${agentDisplayName}`.slice(0, 60));
    let aiId = `custom-${idBase}`;
    // avoid collisions
    const promptsDir = promptLoader.PROMPTS_DIR;
    let promptFile = `${aiId}.md`;
    for (let i = 0; i < 20; i++) {
      const full = path.join(promptsDir, promptFile);
      if (!(await fileExists(full))) break;
      aiId = `custom-${idBase}-${Date.now().toString(36).slice(-4)}${i ? `-${i}` : ''}`;
      promptFile = `${aiId}.md`;
    }

    const system =
      interviewLanguage === 'en'
        ? 'You are a prompt engineer for a technical interview agent. Output a single Markdown prompt. No code fences.'
        : '你是一名提示词工程师，请为「技术模拟面试官」生成一份可直接运行的 Markdown 提示词。只输出一份 markdown 正文，不要加代码围栏。';

    const user = [
      `目标：生成一个新的 agent 提示词（system prompt），用于后端 aiContext.js 读取后作为 system。`,
      `agentDisplayName: ${agentDisplayName}`,
      `aiId: ${aiId}`,
      `knowledgeRootKey: ${knowledgeRootKey}`,
      '',
      '约束：',
      '- 语言：提示词正文用中文（除非另有要求）。',
      '- 风格：口语化面试官；追问递进；避免长篇大论的条目清单。',
      '- 重点：该 agent 要优先围绕该知识库领域出题与追问；必要时也能评价与给建议。',
      '- 必须包含一段「知识库使用说明」：提示模型要结合用户消息中的“知识库参考片段”进行提问/追问/评价，但不要照读原文。',
      '',
      '参考 base prompt（可复用其结构与底线约束，但不要把明显与本场无关的部分硬拷贝）：',
      '---',
      basePromptText || '（base prompt 缺失）',
      '---',
      '',
      '本地知识库样例片段（用于学习语料风格与考点范围）：',
      '---',
      samplesText,
      '---',
      '',
      '输出要求：只输出最终提示词 markdown 正文。',
    ].join('\n');

    const out = await llm.chatCompletion({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature: 0.4,
    });

    const promptText = String(out.text || '').trim();
    if (!promptText) {
      return res.status(500).json({ error: 'LLM returned empty prompt' });
    }

    const fullPath = path.join(promptsDir, promptFile);
    await fs.promises.writeFile(fullPath, promptText, 'utf8');

    return res.json({
      ok: true,
      aiId,
      promptFile,
      promptText,
      knowledgeRootKey,
      basePrompt,
      samplesUsed: samples.length,
    });
  } catch (err) {
    const status = err?.code === 'NO_API_KEY' || err?.code === 'NO_MODEL' ? 400 : 500;
    return res.status(status).json({ error: err?.message ? String(err.message) : String(err), code: err?.code });
  }
});

/** POST /api/ai/debug-context — body: { userMessage, promptName?, ragLimit?, interviewCompleted?, roleId?, interviewPhase?, ragIntent? } 组装 system + RAG + userContent */
app.post('/api/ai/debug-context', async (req, res) => {
  try {
    const { userMessage, promptName, ragLimit, interviewCompleted, roleId, interviewPhase, ragIntent, interviewLanguage } =
      req.body || {};
    const lang =
      interviewLanguage === 'en' || interviewLanguage === 'zh'
        ? interviewLanguage
        : typeof interviewLanguage === 'string' && interviewLanguage.trim().toLowerCase() === 'en'
          ? 'en'
          : 'zh';
    const ctx = await aiContext.buildInterviewContext({
      userMessage,
      promptName,
      ragLimit,
      roleId,
      interviewCompleted: interviewCompleted === true || interviewCompleted === 'true',
      interviewPhase: typeof interviewPhase === 'string' ? interviewPhase.trim() : undefined,
      ragIntent: typeof ragIntent === 'string' ? ragIntent.trim() : undefined,
      interviewLanguage: lang,
    });
    res.json(ctx);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function resolveInterviewFeedbackMode(uid, body) {
  if (uid && uid !== 'guest') {
    try {
      const user = await User.findOne({ username: uid }).select('interviewPrefs').lean();
      const m = user?.interviewPrefs?.feedbackMode;
      if (m === 'summary' || m === 'per_turn') return m;
    } catch (_) {
      /* ignore */
    }
  }
  const b = body?.feedbackMode;
  return b === 'summary' ? 'summary' : 'per_turn';
}

/** 面试会话语言：请求体优先（与 App 本地偏好同步），否则读用户库，默认 zh */
async function resolveInterviewLanguage(uid, body) {
  const raw = body?.interviewLanguage;
  if (raw === 'en' || raw === 'zh') return raw;
  if (typeof raw === 'string') {
    const t = raw.trim().toLowerCase();
    if (t === 'en' || t === 'english') return 'en';
    if (t === 'zh' || t === 'cn' || t === 'chinese') return 'zh';
  }
  if (uid && uid !== 'guest') {
    try {
      const user = await User.findOne({ username: uid }).select('interviewPrefs').lean();
      const l = user?.interviewPrefs?.interviewLanguage;
      if (l === 'en' || l === 'zh') return l;
    } catch (_) {
      /* ignore */
    }
  }
  return 'zh';
}

/**
 * 面试流式回复（SSE），与 POST /api/ai/chat/stream 一致；body 为普通对象，亦可由语音接口转写后传入。
 * @param {{ userTranscript?: string }} [opts] 语音接口时传入转写文本，随 done 返回供前端展示用户气泡
 */
async function handleInterviewChatStream(res, body, opts) {
  const sseWrite = (obj) => {
    if (res.writableEnded || res.destroyed) return false;
    res.write(`data: ${JSON.stringify(obj)}\n\n`);
    return true;
  };
  const sseEnd = () => {
    if (res.writableEnded || res.destroyed) return;
    res.end();
  };

  try {
    const {
      userMessage,
      promptName,
      aiId: bodyAiId,
      ragLimit,
      temperature,
      userId: bodyUserId,
      conversationId: bodyConvId,
      roleId: bodyRoleId,
      interviewCompleted,
      interviewPhase: bodyInterviewPhase,
      ragIntent: bodyRagIntent,
      candidateProfileContext: bodyCandidateProfileContext,
    } = body || {};

    const msg = String(userMessage || '').trim();
    const uid = String(bodyUserId || '').trim();
    const aiId = String(bodyAiId || promptName || 'interview-coach').trim();
    const roleIdMeta = String(bodyRoleId || 'java_backend').trim();
    const convIdEarly = bodyConvId ? String(bodyConvId).trim() : '';
    const completedFlag = interviewCompleted === true || interviewCompleted === 'true';
    const phaseTrim =
      bodyInterviewPhase != null && String(bodyInterviewPhase).trim() !== ''
        ? String(bodyInterviewPhase).trim()
        : undefined;
    const candidateProfileContext =
      bodyCandidateProfileContext != null && String(bodyCandidateProfileContext).trim() !== ''
        ? String(bodyCandidateProfileContext).trim()
        : '';

    if (aiInterviewerClient.useJavaInterview()) {
      let conversationId = null;
      let history = [];
      let persistedCandidateProfileContext = candidateProfileContext;
      if (uid) {
        if (convIdEarly && mongoose.Types.ObjectId.isValid(convIdEarly)) {
          const conv = await InterviewConversation.findOne({ _id: convIdEarly, userId: uid });
          if (!conv) {
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.write(
              `data: ${JSON.stringify({ type: 'error', message: 'Conversation not found or access denied' })}\n\n`,
            );
            return sseEnd();
          }
          conversationId = conv._id;
          persistedCandidateProfileContext =
            candidateProfileContext || String(conv.candidateProfileContext || '').trim();
          const turns = await InterviewTurn.find({ conversationId }).sort({ createdAt: 1 }).lean();
          history = mapInterviewTurnsForJava(turns);
        } else {
          const conv = await InterviewConversation.create({
            userId: uid,
            aiId: 'interview-coach-java',
            roleId: roleIdMeta,
            title: '模拟面试（Java）',
            ...(candidateProfileContext ? { candidateProfileContext } : {}),
          });
          conversationId = conv._id;
        }
      }
      const fullText = await interviewJavaBridge.streamJavaInterviewToSse(res, {
        userMessage: msg,
        roleId: roleIdMeta,
        history,
        conversationId: conversationId ? String(conversationId) : null,
        userTranscript: opts?.userTranscript,
        currentInterviewPhase: phaseTrim,
        candidateProfileContext: persistedCandidateProfileContext,
      });
      if (uid && conversationId) {
        const completedByJava =
          fullText.interviewStatus === 'ended' || interviewJavaBridge.isJavaTerminalPhase(fullText.interviewPhase);
        await InterviewTurn.insertMany([
          {
            conversationId,
            userId: uid,
            role: 'user',
            content: msg,
            ...(phaseTrim ? { interviewPhase: phaseTrim } : {}),
          },
          {
            conversationId,
            userId: uid,
            role: 'assistant',
            content: fullText.fullText || '',
            ...(fullText.interviewPhase ? { interviewPhase: fullText.interviewPhase } : {}),
          },
        ]);
        const convUpdate = { updatedAt: new Date() };
        if (candidateProfileContext) {
          convUpdate.candidateProfileContext = candidateProfileContext;
        }
        if (completedFlag || completedByJava) {
          convUpdate.completed = true;
          convUpdate.completedAt = new Date();
        }
        await InterviewConversation.updateOne({ _id: conversationId }, { $set: convUpdate });
      }
      return;
    }

    const feedbackMode = await resolveInterviewFeedbackMode(uid, body);
    const interviewLanguage = await resolveInterviewLanguage(uid, body);
    const ragIntentTrim =
      bodyRagIntent != null && String(bodyRagIntent).trim() !== ''
        ? String(bodyRagIntent).trim()
        : undefined;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    /** 无用户 id：单轮流式 */
    if (!uid) {
      const ctx = await aiContext.buildInterviewContext({
        userMessage: msg,
        promptName: aiId,
        aiId,
        roleId: roleIdMeta,
        ragLimit,
        feedbackMode,
        interviewCompleted: completedFlag,
        interviewPhase: phaseTrim,
        ragIntent: ragIntentTrim,
        interviewLanguage,
      });
      const messages = [
        { role: 'system', content: ctx.system },
        { role: 'user', content: ctx.userContent },
      ];
      let full = '';
      let fullThinking = '';
      for await (const part of llm.chatCompletionStream({ messages, temperature })) {
        if (part.kind === 'thinking') {
          fullThinking += part.text;
          sseWrite({ type: 'thinking', text: part.text });
        } else {
          full += part.text;
          sseWrite({ type: 'delta', text: part.text });
        }
      }
      let strippedGuest = interviewMeta.stripInterviewMetaFromText(full);
      strippedGuest = interviewMeta.sanitizeInterviewMetaForClient(strippedGuest, completedFlag);
      full = strippedGuest.text;
      sseWrite({
        type: 'done',
        fullText: full,
        fullThinking: fullThinking.trim() || undefined,
        conversationId: null,
        hits: ctx.hits,
        ragIntent: ctx.ragIntent,
        model: llm.getInterviewChatModel(),
        completed: Boolean(completedFlag),
        ...(strippedGuest.phase ? { interviewPhase: strippedGuest.phase } : {}),
        ...(strippedGuest.status ? { interviewStatus: strippedGuest.status } : {}),
        ...(strippedGuest.answerRelevance ? { answerRelevance: strippedGuest.answerRelevance } : {}),
        ...(opts?.userTranscript ? { userTranscript: opts.userTranscript } : {}),
      });
      return sseEnd();
    }

    let conversationId = null;
    let history = [];
    const convIdRaw = bodyConvId ? String(bodyConvId).trim() : '';

    if (convIdRaw && mongoose.Types.ObjectId.isValid(convIdRaw)) {
      const conv = await InterviewConversation.findOne({ _id: convIdRaw, userId: uid });
      if (!conv) {
        res.status(404);
        sseWrite({ type: 'error', message: 'Conversation not found or access denied' });
        return sseEnd();
      }
      conversationId = conv._id;
      const turns = await InterviewTurn.find({ conversationId }).sort({ createdAt: 1 }).lean();
      history = turns.map((t) => ({ role: t.role, content: t.content }));
    } else {
      const conv = await InterviewConversation.create({
        userId: uid,
        aiId,
        roleId: roleIdMeta,
        title: '模拟面试',
      });
      conversationId = conv._id;
    }

    const ctx = await aiContext.buildInterviewContextWithHistory({
      userMessage: msg,
      promptName: aiId,
      aiId,
      roleId: roleIdMeta,
      ragLimit,
      history,
      feedbackMode,
      interviewCompleted: completedFlag,
      interviewPhase: phaseTrim,
      ragIntent: ragIntentTrim,
      interviewLanguage,
    });

    let full = '';
    let fullThinking = '';
    for await (const part of llm.chatCompletionStream({ messages: ctx.messages, temperature })) {
      if (part.kind === 'thinking') {
        fullThinking += part.text;
        sseWrite({ type: 'thinking', text: part.text });
      } else {
        full += part.text;
        sseWrite({ type: 'delta', text: part.text });
      }
    }

    let stripped = interviewMeta.stripInterviewMetaFromText(full);
    stripped = interviewMeta.sanitizeInterviewMetaForClient(stripped, completedFlag);
    full = stripped.text;

    const assistantDoc = {
      conversationId,
      userId: uid,
      role: 'assistant',
      content: full,
      ...(stripped.phase ? { interviewPhase: stripped.phase } : {}),
    };
    if (fullThinking.trim()) {
      assistantDoc.thinking = fullThinking;
    }
    await InterviewTurn.insertMany([
      { conversationId, userId: uid, role: 'user', content: msg, ...(phaseTrim ? { interviewPhase: phaseTrim } : {}) },
      assistantDoc,
    ]);
    const convUpdate = { updatedAt: new Date() };
    if (completedFlag) {
      convUpdate.completed = true;
      convUpdate.completedAt = new Date();
    }
    await InterviewConversation.updateOne({ _id: conversationId }, { $set: convUpdate });

    sseWrite({
      type: 'done',
      fullText: full,
      fullThinking: fullThinking.trim() || undefined,
      conversationId: String(conversationId),
      hits: ctx.hits,
      ragIntent: ctx.ragIntent,
      model: llm.getInterviewChatModel(),
      aiId,
      completed: Boolean(completedFlag),
      ...(stripped.phase ? { interviewPhase: stripped.phase } : {}),
      ...(stripped.status ? { interviewStatus: stripped.status } : {}),
      ...(stripped.answerRelevance ? { answerRelevance: stripped.answerRelevance } : {}),
      ...(opts?.userTranscript ? { userTranscript: opts.userTranscript } : {}),
    });
    return sseEnd();
  } catch (err) {
    if (res.writableEnded || res.destroyed) {
      console.error('[handleInterviewChatStream.afterEnd]', err);
      return;
    }
    const status =
      err.code === 'NO_API_KEY' || err.code === 'NO_MODEL'
        ? 400
        : err.code === 'LLM_HTTP_ERROR'
          ? 502
          : err.code === 'NO_STREAM_BODY'
            ? 500
            : 500;
    if (!res.headersSent) {
      res.status(status);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    }
    sseWrite({
      type: 'error',
      message: err.message,
      code: err.code || undefined,
    });
    return sseEnd();
  }
}

/**
 * POST /api/ai/chat — RAG + 多轮上下文 + 入库（可选）
 * body:
 * - 无 userId：单轮兼容（不写库）
 * - 有 userId：可带 conversationId 续写；不带则新建会话并返回 conversationId
 * - aiId：与 promptName 等价，默认 interview-coach
 * - feedbackMode：可选 per_turn | summary；登录用户以 MongoDB 用户偏好为准
 * - interviewLanguage：可选 zh | en；可与请求体同步（App 个人中心），否则读用户库，默认 zh
 */
app.post('/api/ai/chat', async (req, res) => {
  try {
    const body = req.body || {};
    const {
      userMessage,
      promptName,
      aiId: bodyAiId,
      ragLimit,
      temperature,
      userId: bodyUserId,
      conversationId: bodyConvId,
      roleId: bodyRoleId,
      interviewCompleted,
      interviewPhase: bodyInterviewPhase,
      ragIntent: bodyRagIntentChat,
      candidateProfileContext: bodyCandidateProfileContext,
    } = body;

    const msg = String(userMessage || '').trim();
    const uid = String(bodyUserId || '').trim();
    const aiId = String(bodyAiId || promptName || 'interview-coach').trim();
    const roleIdMeta = String(bodyRoleId || 'java_backend').trim();
    const feedbackMode = await resolveInterviewFeedbackMode(uid, body);
    const interviewLanguage = await resolveInterviewLanguage(uid, body);
    const completedFlag = interviewCompleted === true || interviewCompleted === 'true';
    const phaseTrim =
      bodyInterviewPhase != null && String(bodyInterviewPhase).trim() !== ''
        ? String(bodyInterviewPhase).trim()
        : undefined;
    const candidateProfileContext =
      bodyCandidateProfileContext != null && String(bodyCandidateProfileContext).trim() !== ''
        ? String(bodyCandidateProfileContext).trim()
        : '';
    const ragIntentTrim =
      bodyRagIntentChat != null && String(bodyRagIntentChat).trim() !== ''
        ? String(bodyRagIntentChat).trim()
        : undefined;

    /** 无用户 id：保持旧行为（单轮） */
    if (!uid) {
      const ctx = await aiContext.buildInterviewContext({
        userMessage: msg,
        promptName: aiId,
        aiId,
        roleId: roleIdMeta,
        ragLimit,
        feedbackMode,
        interviewCompleted: completedFlag,
        interviewPhase: phaseTrim,
        ragIntent: ragIntentTrim,
        interviewLanguage,
      });
      const messages = [
        { role: 'system', content: ctx.system },
        { role: 'user', content: ctx.userContent },
      ];
      const out = await llm.chatCompletion({ messages, temperature });
      const metaGuest = interviewMeta.sanitizeInterviewMetaForClient(
        interviewMeta.stripInterviewMetaFromText(out.text),
        completedFlag,
      );
      return res.json({
        reply: metaGuest.text,
        hits: ctx.hits,
        ragIntent: ctx.ragIntent,
        model: llm.getInterviewChatModel(),
        ...(metaGuest.phase ? { interviewPhase: metaGuest.phase } : {}),
        ...(metaGuest.status ? { interviewStatus: metaGuest.status } : {}),
        ...(metaGuest.answerRelevance ? { answerRelevance: metaGuest.answerRelevance } : {}),
      });
    }

    let conversationId = null;
    let history = [];

    const convIdRaw = bodyConvId ? String(bodyConvId).trim() : '';

    if (convIdRaw && mongoose.Types.ObjectId.isValid(convIdRaw)) {
      const conv = await InterviewConversation.findOne({ _id: convIdRaw, userId: uid });
      if (!conv) {
        return res.status(404).json({ error: 'Conversation not found or access denied' });
      }
      conversationId = conv._id;
      const turns = await InterviewTurn.find({ conversationId }).sort({ createdAt: 1 }).lean();
      history = turns.map((t) => ({
        role: t.role,
        content: t.content,
        interviewPhase: typeof t.interviewPhase === 'string' && t.interviewPhase.trim() ? t.interviewPhase.trim() : undefined,
      }));
    } else {
      const conv = await InterviewConversation.create({
        userId: uid,
        aiId,
        roleId: roleIdMeta,
        title: '模拟面试',
        ...(candidateProfileContext ? { candidateProfileContext } : {}),
      });
      conversationId = conv._id;
    }

    const ctx = await aiContext.buildInterviewContextWithHistory({
      userMessage: msg,
      promptName: aiId,
      aiId,
      roleId: roleIdMeta,
      ragLimit,
      history,
      feedbackMode,
      interviewCompleted: completedFlag,
      interviewPhase: phaseTrim,
      ragIntent: ragIntentTrim,
      interviewLanguage,
    });

    const out = await llm.chatCompletion({ messages: ctx.messages, temperature });
    const metaStrip = interviewMeta.sanitizeInterviewMetaForClient(
      interviewMeta.stripInterviewMetaFromText(out.text),
      completedFlag,
    );
    const replyStored = metaStrip.text;

    await InterviewTurn.insertMany([
      { conversationId, userId: uid, role: 'user', content: msg, ...(phaseTrim ? { interviewPhase: phaseTrim } : {}) },
      {
        conversationId,
        userId: uid,
        role: 'assistant',
        content: replyStored,
        ...(metaStrip.phase ? { interviewPhase: metaStrip.phase } : {}),
      },
    ]);
    const convUpdate = { updatedAt: new Date() };
    if (candidateProfileContext) {
      convUpdate.candidateProfileContext = candidateProfileContext;
    }
    if (completedFlag) {
      convUpdate.completed = true;
      convUpdate.completedAt = new Date();
    }
    await InterviewConversation.updateOne({ _id: conversationId }, { $set: convUpdate });

    res.json({
      reply: replyStored,
      hits: ctx.hits,
      ragIntent: ctx.ragIntent,
      model: llm.getInterviewChatModel(),
      conversationId: String(conversationId),
      aiId,
      completed: Boolean(completedFlag),
      ...(metaStrip.phase ? { interviewPhase: metaStrip.phase } : {}),
      ...(metaStrip.status ? { interviewStatus: metaStrip.status } : {}),
      ...(metaStrip.answerRelevance ? { answerRelevance: metaStrip.answerRelevance } : {}),
    });
  } catch (err) {
    const status =
      err.code === 'NO_API_KEY' || err.code === 'NO_MODEL' ? 400 : err.code === 'LLM_HTTP_ERROR' ? 502 : 500;
    res.status(status).json({
      error: err.message,
      code: err.code || undefined,
      raw: err.raw,
    });
  }
});

/**
 * POST /api/ai/chat/stream — 与 /api/ai/chat 相同 body，响应为 SSE（text/event-stream）
 * 事件：{ type:'delta', text } 正文片段；{ type:'thinking', text } 推理/思考过程（仅推理类模型在 SSE 中返回 reasoning_content 等时才有）；
 * 结束：{ type:'done', fullText, fullThinking?, conversationId?, hits?, ragIntent?, model?, completed?, interviewPhase?, interviewStatus?, answerRelevance? }
 * 错误：{ type:'error', message, code? }
 */
app.post('/api/ai/chat/stream', async (req, res) => {
  return handleInterviewChatStream(res, req.body || {});
});

/**
 * POST /api/ai/interview/voice-stream — multipart：字段 audio（录音文件）+ 与 /api/ai/chat/stream 相同的表单字段
 * 流程：qwen3-asr-flash-filetrans（或回退 qwen3-asr-flash）→ 转写文本 → 同 stream 入库与流式回复
 * 别名：POST /api/ai/voice-stream（路径更短，行为相同）
 */
async function handleInterviewVoiceStream(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: '缺少 audio 文件（multipart 字段名 audio）' });
    }
    if (req.file.buffer.length === 0) {
      return res.status(400).json({
        error: '录音文件为空，请长按麦克风稍久再松手后再试',
        code: 'EMPTY_AUDIO',
      });
    }
    const { text } = await asr.transcribe(req.file.buffer, req.file.mimetype, req.file.originalname);
    const b = req.body || {};
    const cid = b.conversationId != null ? String(b.conversationId).trim() : '';
    const body = {
      userMessage: text,
      userId: b.userId != null ? String(b.userId).trim() : '',
      conversationId: cid || undefined,
      roleId: b.roleId != null ? String(b.roleId).trim() : 'java_backend',
      aiId: b.aiId != null ? String(b.aiId).trim() : 'interview-coach',
      ragLimit: b.ragLimit != null ? Number(b.ragLimit) : 8,
      temperature: b.temperature != null ? Number(b.temperature) : undefined,
      interviewCompleted: b.interviewCompleted,
      feedbackMode: b.feedbackMode,
      interviewPhase: b.interviewPhase != null ? String(b.interviewPhase).trim() : undefined,
      ragIntent: b.ragIntent != null ? String(b.ragIntent).trim() : undefined,
      interviewLanguage: b.interviewLanguage != null ? String(b.interviewLanguage).trim() : undefined,
      candidateProfileContext:
        b.candidateProfileContext != null ? String(b.candidateProfileContext).trim() : undefined,
    };
    return handleInterviewChatStream(res, body, { userTranscript: text });
  } catch (err) {
    console.error('[voice-stream]', err);
    const code = err.code;
    const isClient =
      code === 'ASR_EMPTY_AUDIO' || code === 'ASR_EMPTY' || code === 'EMPTY_AUDIO';
    const status = isClient ? 400 : 500;
    return res.status(status).json({
      error: err.message || '语音识别失败',
      code: code || undefined,
    });
  }
}

app.post('/api/ai/interview/voice-stream', uploadInterviewVoice.single('audio'), handleInterviewVoiceStream);
app.post('/api/ai/voice-stream', uploadInterviewVoice.single('audio'), handleInterviewVoiceStream);
/** 常见拼写错误 interivew，与 interview 路由行为相同，避免客户端误写导致 404 */
app.post('/api/ai/interivew/voice-stream', uploadInterviewVoice.single('audio'), handleInterviewVoiceStream);

function interviewDocumentExtractMulter(req, res, next) {
  uploadInterviewDocument.single('document')(req, res, (err) => {
    if (err) {
      const code = err.code;
      if (code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: '文件超过 15MB 上限' });
      }
      return res.status(400).json({ error: err.message || '上传失败' });
    }
    next();
  });
}

async function interviewDocumentExtractHandler(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: '缺少文档文件，multipart 字段名应为 document' });
    }
    const out = await interviewDocumentLib.extractDocumentText(
      req.file.buffer,
      req.file.mimetype,
      req.file.originalname,
    );
    res.json({
      ok: true,
      text: out.text,
      fileName: out.fileName,
      ...(out.truncated ? { truncated: true } : {}),
    });
  } catch (err) {
    console.error('[document-extract]', err);
    const msg = err && err.message ? String(err.message) : '文档解析失败';
    res.status(400).json({ error: msg });
  }
}

/**
 * POST …/document-extract — multipart，字段名 document；返回 { ok, text, fileName, truncated? }
 * 多路径注册：避免代理只转发短路径、或环境误配导致 Cannot POST。
 */
[
  '/api/ai/interview/document-extract',
  '/api/ai/document-extract',
  '/api/ai/interivew/document-extract',
].forEach((p) => app.post(p, interviewDocumentExtractMulter, interviewDocumentExtractHandler));

app.get('/api/ai/interview/document-extract', (req, res) => {
  res.json({
    ok: true,
    post: 'POST multipart/form-data，字段名 document，仅 .pdf / .doc / .docx',
    aliases: ['POST /api/ai/document-extract', 'POST /api/ai/interivew/document-extract'],
  });
});

/** 探测语音接口是否已部署：浏览器/ curl GET 应返回 JSON；若 404 说明进程未加载新路由，请重启 node */
app.get('/api/ai/interview/voice-stream', (req, res) => {
  res.json({
    ok: true,
    post: 'POST multipart/form-data，字段名 audio，另附 userId、conversationId、roleId 等',
    alias: 'POST /api/ai/voice-stream',
    typoAlias: 'POST /api/ai/interivew/voice-stream',
  });
});

/**
 * GET /api/interviews/growth-insight?userId=&roleId=java_backend|web_frontend&refresh=1
 * 最近 4 次得分走势、最新/平均综合分、四维度拆分与重点提升建议。
 * 未带 refresh 时使用用户文档中缓存的大模型文案；带 refresh=1 时重新调用大模型并更新缓存。
 */
app.get('/api/interviews/growth-insight', async (req, res) => {
  try {
    const userId = String(req.query.userId || '').trim();
    const roleId = String(req.query.roleId || 'java_backend').trim();
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await growthInsightLib.getGrowthInsight({ userId, roleId, refresh });
    res.json(data);
  } catch (err) {
    console.error('[growth-insight]', err);
    res.status(500).json({ error: err.message || '成长分析失败' });
  }
});

/** GET /api/interviews/conversations?userId= — 用户的面试会话列表 */
app.get('/api/interviews/conversations', async (req, res) => {
  try {
    const userId = String(req.query.userId || '').trim();
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    const list = await InterviewConversation.find({ userId })
      .sort({ updatedAt: -1 })
      .limit(400)
      .lean();
    const conversations = await Promise.all(
      list.map(async (c) => {
        const messageCount = await InterviewTurn.countDocuments({ conversationId: c._id });
        const report = c.interviewReport && typeof c.interviewReport === 'object' ? c.interviewReport : null;
        const fromReport =
          report && typeof report.overallScore === 'number' && !Number.isNaN(report.overallScore)
            ? report.overallScore
            : null;
        const rawScore = typeof c.score === 'number' && !Number.isNaN(c.score) ? c.score : null;
        return {
          id: String(c._id),
          userId: c.userId,
          aiId: c.aiId,
          roleId: c.roleId,
          title: c.title,
          completed: Boolean(c.completed),
          completedAt: c.completedAt || null,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
          messageCount,
          score: rawScore != null ? rawScore : fromReport,
          weaknesses: c.weaknesses && String(c.weaknesses).trim() ? String(c.weaknesses).trim() : null,
        };
      }),
    );
    res.json({ conversations });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/interviews/conversations/:id/messages?userId= — 拉取一轮会话消息 */
app.get('/api/interviews/conversations/:id/messages', async (req, res) => {
  try {
    const userId = String(req.query.userId || '').trim();
    const id = req.params.id;
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ error: 'Invalid conversation id' });

    const conv = await InterviewConversation.findOne({ _id: id, userId });
    if (!conv) return res.status(404).json({ error: 'Not found' });

    const turns = await InterviewTurn.find({ conversationId: conv._id }).sort({ createdAt: 1 }).lean();
    res.json({
      conversationId: String(conv._id),
      aiId: conv.aiId,
      roleId: conv.roleId,
      ...(conv.candidateProfileContext ? { candidateProfileContext: String(conv.candidateProfileContext) } : {}),
      messages: turns.map((t) => ({
        id: String(t._id),
        role: t.role,
        content: t.content,
        ...(t.thinking ? { thinking: t.thinking } : {}),
        createdAt: t.createdAt,
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const INTERVIEW_ROLE_NAMES = {
  java_backend: 'Java 后端工程师',
  web_frontend: 'Web 前端工程师',
};

function formatInterviewReportHttp(convDoc, report) {
  const rid = convDoc.roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  return {
    conversationId: String(convDoc._id),
    roleId: rid,
    roleName: INTERVIEW_ROLE_NAMES[rid] || rid,
    completed: Boolean(convDoc.completed),
    overallScore: report.overallScore,
    overallSummary: report.overallSummary,
    dimensions: report.dimensions,
    suggestions: report.suggestions,
    generatedAt: report.generatedAt || null,
  };
}

/**
 * GET /api/interviews/conversations/:id/report?userId=&refresh=1
 * 多维度评分报告：优先读缓存 interviewReport；refresh=1 或未缓存时调用大模型生成并落库。
 */
app.get('/api/interviews/conversations/:id/report', async (req, res) => {
  try {
    const userId = String(req.query.userId || '').trim();
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const id = req.params.id;
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ error: 'Invalid conversation id' });

    const conv = await InterviewConversation.findOne({ _id: id, userId });
    if (!conv) return res.status(404).json({ error: 'Not found' });
    if (!conv.completed) {
      return res.status(400).json({ error: '面试未完成，暂无法生成报告', code: 'NOT_COMPLETED' });
    }

    const cached = conv.interviewReport && typeof conv.interviewReport === 'object' ? conv.interviewReport : null;
    const hasDims = cached && Array.isArray(cached.dimensions) && cached.dimensions.length >= 1;
    if (hasDims && !refresh) {
      return res.json(formatInterviewReportHttp(conv, cached));
    }

    const turns = await InterviewTurn.find({ conversationId: conv._id }).sort({ createdAt: 1 }).lean();
    const messages = turns.map((t) => ({ role: t.role, content: t.content }));

    const payload = await interviewReportLib.generateInterviewReportPayload({
      roleId: conv.roleId || 'java_backend',
      messages,
      existingScore: typeof conv.score === 'number' && !Number.isNaN(conv.score) ? conv.score : null,
      weaknesses: conv.weaknesses ? String(conv.weaknesses) : '',
    });

    const sorted = [...payload.dimensions].sort((a, b) => a.score - b.score);
    const weakest = sorted[0];
    const weaknessesLine = weakest
      ? `${weakest.label}：${String(weakest.feedback).slice(0, 200)}`
      : String(payload.overallSummary).slice(0, 300);

    await InterviewConversation.updateOne(
      { _id: conv._id },
      {
        $set: {
          interviewReport: payload,
          score: payload.overallScore,
          weaknesses: weaknessesLine.slice(0, 500),
          updatedAt: new Date(),
        },
      },
    );

    return res.json(formatInterviewReportHttp(conv, payload));
  } catch (err) {
    console.error('[interview-report]', err);
    res.status(500).json({ error: err.message || '报告生成失败' });
  }
});

/** GET /api/ai/llm-config — 是否已配置模型（不返回密钥） */
app.get('/api/ai/llm-config', (req, res) => {
  const hasKey = Boolean(llm.getApiKey());
  const modelGeneral = llm.getModel();
  const modelInterview = llm.getInterviewChatModel();
  res.json({
    hasApiKey: hasKey,
    hasModel: Boolean(modelGeneral),
    interviewModel: modelInterview,
    hasInterviewChatModel: Boolean(modelInterview),
    baseUrl: llm.getBaseUrl(),
    model: modelGeneral || null,
    ready: hasKey && Boolean(modelInterview),
  });
});
// ==================== 结束 AI / 知识库 API ====================

// 8. Socket.IO 实时聊天逻辑
io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);

  // 用户加入（传入用户名）
  socket.on('join', (username) => {
    onlineUsers.set(username, socket.id);
    console.log(`${username} joined with socket id: ${socket.id}`);
    // 广播在线用户列表
    io.emit('onlineUsers', Array.from(onlineUsers.keys()));
  });

  // 发送私信
  socket.on('privateMessage', async (data) => {
    const { fromUser, toUser, text } = data;

    try {
      // 保存消息到数据库
      const newMessage = new Message({
        fromUser,
        toUser,
        text
      });
      const savedMessage = await newMessage.save();

      // 发送给接收方
      const receiverSocketId = onlineUsers.get(toUser);
      if (receiverSocketId) {
        io.to(receiverSocketId).emit('newMessage', savedMessage);
      }

      // 发送给发送方确认
      socket.emit('messageSent', savedMessage);
    } catch (err) {
      socket.emit('messageError', { error: err.message });
    }
  });

  // 断开连接
  socket.on('disconnect', () => {
    // 从在线用户中移除
    for (const [username, socketId] of onlineUsers.entries()) {
      if (socketId === socket.id) {
        onlineUsers.delete(username);
        console.log(`${username} disconnected`);
        break;
      }
    }
    // 广播更新后的在线用户列表
    io.emit('onlineUsers', Array.from(onlineUsers.keys()));
  });
});

// 9. 启动服务器，监听端口
// 监听所有网络接口（0.0.0.0），允许从局域网访问
server.listen(port, '0.0.0.0', () => {
  console.log(`Server is running on http://localhost:${port}`);
  console.log(`Server is accessible from network at http://<your-ip>:${port}`);
  console.log('Socket.IO is ready for real-time chat!');
  console.log('[routes] GET /api/interviews/learn-plan (个性化提升)');
  console.log(
    '[routes] POST learn-practice …/session/:id/refresh-feedback | …/refresh-feedback（岗位练习总评刷新）',
  );
});

