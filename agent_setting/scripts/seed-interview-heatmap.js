/**
 * 为指定用户写入一批「已完成」模拟面试会话，用于历史页热力图演示：
 * 过去约 4 个月内若干天各有 1～5 场完成记录，便于看到蓝色深浅差异。
 *
 * 用法：
 *   cd agent_setting && npm run seed:heatmap
 *   或在仓库根目录的 interview_agent 下：npm run seed:heatmap（会调用 agent_setting）
 *
 * 指定用户（须与历史页当前 userId 一致：已登录用用户名，未登录一般为 guest）：
 *   默认仅 UserA；多人用英文逗号分隔，例如同时写入游客与测试账号：
 *   Bash: SEED_USER_ID=UserA,guest npm run seed:heatmap
 *   PowerShell: $env:SEED_USER_ID='UserA,guest'; npm run seed:heatmap
 *
 * 默认会先删除：① title 以 [demo-heatmap] 开头的旧版演示数据（并清理其 InterviewTurn）；② 标题为「Java 后端工程师 / Web 前端工程师」且无对话消息的已完成会话（同上）。再插入新会话及每条会话对应的模拟 InterviewTurn（SEED_REPLACE=0 跳过删除）。
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');

const mongoUri = process.env.MONGODB_URI;
if (!mongoUri) {
  console.error('缺少 MONGODB_URI，请在 agent_setting/.env 中配置');
  process.exit(1);
}

const dbName = 'test';
const finalUri = mongoUri.includes('/?')
  ? mongoUri.replace('/?', `/${dbName}?`)
  : mongoUri.includes('?')
    ? mongoUri.replace('?', `/${dbName}?`)
    : `${mongoUri}/${dbName}`;

/** 旧版种子标题前缀（仅用于清理历史数据） */
const DEMO_TITLE_PREFIX = '[demo-heatmap]';

const ROLE_TITLES = {
  java_backend: 'Java 后端工程师',
  web_frontend: 'Web 前端工程师',
};

/** 每条已完成演示会话附带的对话（与真实流程一致：user/assistant 交替，末条含评分块） */
const JAVA_DIALOGUE = [
  [
    'assistant',
    '你好，欢迎参加本场模拟面试。请先做一个简短的自我介绍，包括你的技术栈和最近一段项目经验。',
  ],
  [
    'user',
    '面试官好。我是一名 Java 后端开发，主要用 Spring Boot、MyBatis，熟悉 MySQL 与 Redis。最近在做订单与库存相关系统，负责接口设计和秒杀场景的限流与幂等。',
  ],
  ['assistant', '你在项目里是怎么做接口幂等的？能举一个具体例子吗？'],
  [
    'user',
    '支付回调和创建订单会带业务唯一键，数据库层做了唯一索引，重复请求会直接失败或返回已存在结果，避免重复扣款或双单。',
  ],
  ['assistant', '如果 MySQL 与 Redis 数据出现不一致，你会怎么排查和修复？'],
  [
    'user',
    '先看是缓存未更新还是脏读；会核对更新顺序、是否用事务或延迟双删，必要时对关键 key 做短时互斥或从数据库回源刷新缓存。',
  ],
  ['assistant', '最后一个问题：你如何理解 Java 里的 volatile，和 synchronized 使用场景有什么区别？'],
  [
    'user',
    'volatile 保证可见性和禁止部分指令重排，适合单一标志位；synchronized 是互斥锁，适合需要原子性的多步操作，开销相对更大。',
  ],
  [
    'assistant',
    [
      '我们先聊到这里。',
      '',
      '【综合评分】',
      '- 技术维度（80% 权重）：7/10 —— 能够结合项目说明思路，原理表述可再精炼。',
      '- 非技术维度（20% 权重）：7/10 —— 表达清晰、节奏稳定。',
      '- **加权总分**：7/10',
      '- 改进建议：可重点加强 JVM 调优与分布式一致性的系统表达。',
      '- 一句话总结：基本功扎实，继续深化高并发与中间件实践会更好。',
    ].join('\n'),
  ],
];

const WEB_DIALOGUE = [
  [
    'assistant',
    '你好，欢迎参加前端方向的模拟面试。请先简单介绍你的技术栈，以及最近参与的一个前端项目。',
  ],
  [
    'user',
    '你好。我主要用 React、TypeScript，配合 React Query 做数据层。最近在做一个后台管理系统，负责表格、表单和权限路由，组件用 Ant Design 二次封装。',
  ],
  ['assistant', '你在项目里如何控制列表页请求过多或重复请求？'],
  [
    'user',
    '列表页用分页和防抖搜索；数据获取用 React Query 的 staleTime、缓存 key 区分条件，避免切换 Tab 时重复打接口。',
  ],
  ['assistant', '如果首屏白屏时间较长，你会从哪些方面排查和优化？'],
  [
    'user',
    '先看网络瀑布图和资源体积，拆包与路由懒加载；再看是否有阻塞渲染的长任务，必要时用骨架屏和预加载关键资源。',
  ],
  ['assistant', '能说说你对前端可访问性（a11y）的理解吗？你在项目里做过哪些实践？'],
  [
    'user',
    '主要是语义化标签、焦点顺序、键盘可操作和对比度。表单会绑 label，图标按钮加 aria-label，复杂组件参考 WAI-ARIA 建议。',
  ],
  [
    'assistant',
    [
      '我们先聊到这里。',
      '',
      '【综合评分】',
      '- 技术维度（80% 权重）：7/10 —— 工程化意识不错，可再多结合性能指标说明。',
      '- 非技术维度（20% 权重）：7/10 —— 结构清楚，举例具体。',
      '- **加权总分**：7/10',
      '- 改进建议：可补充构建体积分析、监控与错误上报等落地经验。',
      '- 一句话总结：基础扎实，继续加强性能与可观测性会更好。',
    ].join('\n'),
  ],
];

const interviewConversationSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    aiId: { type: String, default: 'interview-coach' },
    roleId: { type: String, default: 'java_backend' },
    title: { type: String, default: '模拟面试' },
    completed: { type: Boolean, default: false },
    completedAt: { type: Date, default: null },
    score: { type: Number, default: null },
    weaknesses: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { collection: 'interviewconversations' },
);

const InterviewTurn =
  mongoose.models.InterviewTurn ||
  mongoose.model(
    'InterviewTurn',
    new mongoose.Schema(
      {
        conversationId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
        userId: { type: String, required: true, index: true },
        role: { type: String, required: true },
        content: { type: String, required: true },
        createdAt: { type: Date, default: Date.now },
      },
      { collection: 'interviewturns' },
    ),
  );

const InterviewConversation =
  mongoose.models.InterviewConversation || mongoose.model('InterviewConversation', interviewConversationSchema);

function startOfLocalDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function parseSeedUserIds() {
  const raw = String(process.env.SEED_USER_ID || 'UserA').trim();
  const ids = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return ids.length > 0 ? ids : ['UserA'];
}

/** 每隔几天一批，单日 1～5 场，制造热力图色差 */
function buildDemoDocsForUser(userId) {
  const today = startOfLocalDay(new Date());
  const docs = [];

  const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const pick = (arr) => arr[randInt(0, arr.length - 1)];

  const WEAKNESS_POOL = {
    java_backend: [
      '建议：把并发场景下的幂等、限流、降级链路讲得更完整。',
      '建议：JVM（GC/内存模型/排查思路）可再系统梳理。',
      '建议：分布式一致性（事务消息/最终一致/补偿）多结合案例。',
      '建议：缓存一致性（双写/延迟双删/击穿雪崩）可以更量化。',
      '建议：SQL 优化与索引选择可以更结构化表达（慢查询排查）。',
    ],
    web_frontend: [
      '建议：性能优化用指标说话（LCP/CLS/TTI）并给出取舍。',
      '建议：工程化（构建体积、拆包策略、监控）举例更具体。',
      '建议：状态管理与数据请求缓存策略可总结成套路。',
      '建议：可访问性与组件封装的边界/规范表达更清晰。',
      '建议：异常处理与可观测性（埋点/上报/回放）可补充落地。',
    ],
  };

  /**
   * 生成过去约一年内的不规则分布：
   * - 保证左侧（更早月份）也有数据
   * - 近期更密集，远期更稀疏
   * - 有“爆发日”(3-8场)与普通日(1-3场)混合，避免规则条纹
   */
  const totalDays = 365;
  const chosen = new Set();
  const days = [];

  const addDayOffset = (off) => {
    const o = clamp(Math.floor(off), 2, totalDays);
    if (chosen.has(o)) return false;
    chosen.add(o);
    days.push(o);
    return true;
  };

  // 近期：更密集（约 70 天）
  while (days.length < 70) addDayOffset(randInt(2, 70));
  // 中期：适中（约 160 天）
  while (days.length < 120) addDayOffset(randInt(71, 160));
  // 远期：再多添一些（约 365 天）——明显填满热力图左侧
  while (days.length < 240) addDayOffset(randInt(161, 365));

  // 兜底：确保最左侧（更早几个月）一定有点，不会整片空白
  // 手动撒一些“锚点日”，再叠加随机日，整体仍不规则
  [220, 245, 270, 295, 320, 345, 360].forEach((off) => addDayOffset(off));

  days.sort((a, b) => a - b);

  for (const dayOffset of days) {
    const day = new Date(today);
    day.setDate(day.getDate() - dayOffset);
    const sod = startOfLocalDay(day);

    const burst = Math.random() < 0.18; // 少量爆发日
    const isFar = dayOffset >= 180; // 更早的数据：密度提高但避免太夸张
    const perDay = burst
      ? randInt(3, 8)
      : isFar
        ? randInt(1, 4) // 左侧再多一些不规则的小峰值
        : randInt(1, 3);

    // 当天随机的时间点（更不规则）
    const usedMinute = new Set();
    for (let k = 0; k < perDay; k++) {
      let minuteOfDay = randInt(8 * 60, 22 * 60); // 8:00 - 22:00
      // 避免完全重合（最多尝试几次）
      for (let t = 0; t < 6 && usedMinute.has(minuteOfDay); t++) {
        minuteOfDay = randInt(8 * 60, 22 * 60);
      }
      usedMinute.add(minuteOfDay);

      const completedAt = new Date(sod);
      completedAt.setMinutes(minuteOfDay, randInt(0, 59), 0);

      const roleId = Math.random() < 0.55 ? 'java_backend' : 'web_frontend';
      const base = roleId === 'java_backend' ? 62 : 60;
      const trend = clamp(18 - Math.floor(dayOffset / 18), -6, 18); // 越近分数略高
      const noise = randInt(-14, 14);
      const score = clamp(base + trend + noise, 35, 96);

      docs.push({
        userId,
        aiId: 'interview-coach',
        roleId,
        title: ROLE_TITLES[roleId],
        completed: true,
        completedAt,
        score,
        weaknesses: pick(WEAKNESS_POOL[roleId]),
        createdAt: completedAt,
        updatedAt: completedAt,
      });
    }
  }
  return docs;
}

/** 在 completedAt 前约 25 分钟内均匀分布各条消息时间 */
function buildDemoTurns(conv, userId) {
  const cid = conv._id;
  const roleId = conv.roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  const end = conv.completedAt ? new Date(conv.completedAt) : new Date();
  const start = new Date(end.getTime() - 25 * 60 * 1000);
  const pairs = roleId === 'web_frontend' ? WEB_DIALOGUE : JAVA_DIALOGUE;
  const n = pairs.length;
  return pairs.map(([role, content], i) => {
    const t = start.getTime() + Math.floor(((end.getTime() - start.getTime()) * (i + 1)) / (n + 1));
    return {
      conversationId: cid,
      userId,
      role,
      content,
      createdAt: new Date(t),
    };
  });
}

async function removeHeatmapDemoForUser(userId, titleDemoRe) {
  const legacyRows = await InterviewConversation.find({ userId, title: titleDemoRe }).select('_id').lean();
  const legacyIds = legacyRows.map((c) => c._id);
  if (legacyIds.length) {
    await InterviewTurn.deleteMany({ conversationId: { $in: legacyIds } });
  }
  const delLegacy = await InterviewConversation.deleteMany({
    userId,
    title: titleDemoRe,
  });
  const convIdsWithMessages = await InterviewTurn.distinct('conversationId', { userId });
  const withMsg = new Set(convIdsWithMessages.map((id) => String(id)));
  const roleTitleList = [...new Set(Object.values(ROLE_TITLES))];
  const cand = await InterviewConversation.find({
    userId,
    title: { $in: roleTitleList },
    completed: true,
  })
    .select('_id')
    .lean();
  const toDelete = cand.filter((c) => !withMsg.has(String(c._id))).map((c) => c._id);
  let noMsg = 0;
  if (toDelete.length) {
    await InterviewTurn.deleteMany({ conversationId: { $in: toDelete } });
    const r = await InterviewConversation.deleteMany({ _id: { $in: toDelete } });
    noMsg = r.deletedCount;
  }
  return { legacy: delLegacy.deletedCount, roleTitleNoMsg: noMsg };
}

async function main() {
  const userIds = parseSeedUserIds();
  const replace = process.env.SEED_REPLACE !== '0' && process.env.SEED_REPLACE !== 'false';

  await mongoose.connect(finalUri);
  console.log(`Connected. userIds=[${userIds.join(', ')}] replace=${replace}`);

  const titleDemoRe = new RegExp(`^${DEMO_TITLE_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
  let totalInserted = 0;

  for (const userId of userIds) {
    if (replace) {
      const { legacy, roleTitleNoMsg } = await removeHeatmapDemoForUser(userId, titleDemoRe);
      console.log(
        `[${userId}] removed demo rows: [demo-heatmap]*=${legacy}, 岗位标题且无消息=${roleTitleNoMsg}`,
      );
    }
    const docs = buildDemoDocsForUser(userId);
    const inserted = await InterviewConversation.insertMany(docs);
    const allTurns = [];
    for (const conv of inserted) {
      allTurns.push(...buildDemoTurns(conv, userId));
    }
    if (allTurns.length) {
      await InterviewTurn.insertMany(allTurns);
    }
    totalInserted += docs.length;
    console.log(
      `[${userId}] inserted ${docs.length} completed conversations and ${allTurns.length} interview turns.`,
    );
  }

  console.log(`Done. Total inserted: ${totalInserted}`);
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
