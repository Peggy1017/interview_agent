/**
 * 个性化提升 · 岗位问答题练习：生成 10 题、单题评分、总评
 * 出题与单题评分均结合知识库 RAG，并按岗位隔离目录，避免 Java/Web 混题。
 */
const mongoose = require('mongoose');
const llm = require('./llm');
const prompts = require('./prompts');
const knowledge = require('./knowledge');
const { buildRagRetrievalQuery } = require('./aiContext');

const ROLE_NAMES = {
  java_backend: 'Java 后端工程师',
  web_frontend: 'Web 前端工程师',
};

function getInterviewConversation() {
  return mongoose.model('InterviewConversation');
}

function extractJsonObject(text) {
  const s = String(text || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fence ? fence[1] : s;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('模型响应中无有效 JSON');
  }
  return JSON.parse(raw.slice(start, end + 1));
}

function scoreOf(doc) {
  if (typeof doc.score === 'number' && !Number.isNaN(doc.score)) return doc.score;
  const r = doc.interviewReport;
  if (r && typeof r.overallScore === 'number' && !Number.isNaN(r.overallScore)) return r.overallScore;
  return null;
}

function oneLineSummary(doc) {
  const parts = [];
  const rid = doc.roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  parts.push(`岗位：${ROLE_NAMES[rid] || rid}`);
  const s = scoreOf(doc);
  if (s != null) parts.push(`综合分：${s}`);
  const w = doc.weaknesses && String(doc.weaknesses).trim();
  if (w) parts.push(`薄弱项备注：${w}`);
  const r = doc.interviewReport;
  if (r && typeof r === 'object') {
    if (r.overallSummary) parts.push(`报告摘要：${r.overallSummary}`);
    if (Array.isArray(r.dimensions)) {
      r.dimensions.forEach((d) => {
        if (d && d.label) parts.push(`${d.label}(${d.score})：${(d.feedback || '').slice(0, 200)}`);
      });
    }
  }
  return parts.join('\n');
}

async function buildRoleContext(userId, roleId) {
  const rid = roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  const InterviewConversation = getInterviewConversation();
  const list = await InterviewConversation.find({
    userId,
    completed: true,
    roleId: rid,
  })
    .sort({ completedAt: -1, updatedAt: -1 })
    .limit(10)
    .lean();

  if (list.length === 0) {
    return `该用户暂无「${ROLE_NAMES[rid]}」已完成面试记录。请仍按该岗位常见高频考点生成题目。`;
  }
  const blocks = list.map((doc, i) => `--- 第 ${i + 1} 场 ---\n${oneLineSummary(doc)}`).join('\n\n');
  return `以下为该用户在「${ROLE_NAMES[rid]}」下近期已完成面试摘要：\n\n${blocks}`;
}

async function getPrompt(name) {
  try {
    return await prompts.getPromptText(name);
  } catch (e) {
    throw new Error(`缺少提示词 prompts/${name}.md`);
  }
}

/** 与 agent_setting/knowledges 下克隆目录名对应，用于 RAG 路径隔离 */
const KB_PATH_INCLUDE = {
  java_backend: ['JavaGuide-main', 'spring-framework-main'],
  web_frontend: ['front-end-interview-handbook-main'],
};

/**
 * @param {'java_backend'|'web_frontend'} rid
 * @param {string[]} queries
 * @param {number} maxTotal
 */
async function mergeRagHits(rid, queries, maxTotal) {
  const include = KB_PATH_INCLUDE[rid];
  const seen = new Set();
  const out = [];
  for (const rawQ of queries) {
    const q = String(rawQ || '').trim();
    if (!q) continue;
    const { hits } = await knowledge.searchKnowledge(q, {
      limit: 14,
      snippetChars: 750,
      pathIncludeAny: include,
    });
    for (const h of hits) {
      if (seen.has(h.path)) continue;
      seen.add(h.path);
      out.push(h);
      if (out.length >= maxTotal) return out;
    }
  }
  return out;
}

/**
 * 岗位练习 · 出题用：多轮检索合并片段
 */
async function buildLearnPracticeRagBlockForQuestions(rid) {
  const isWeb = rid === 'web_frontend';
  const queries = isWeb
    ? [
        buildRagRetrievalQuery('JavaScript TypeScript 浏览器 事件 异步 Promise 面试', 'question'),
        buildRagRetrievalQuery('CSS HTML 布局 性能 可访问性 工程化 面试', 'question'),
        buildRagRetrievalQuery('React 网络 安全 面试 高频', 'question'),
      ]
    : [
        buildRagRetrievalQuery('Java 并发 JVM 集合 面试 高频', 'question'),
        buildRagRetrievalQuery('Spring Boot MySQL Redis 缓存 消息队列 后端', 'question'),
        buildRagRetrievalQuery('分布式 事务 系统设计 面试', 'question'),
      ];
  const hits = await mergeRagHits(rid, queries, 22);
  if (hits.length === 0) {
    return (
      '（知识库中未命中本岗位目录下的文本片段。请仅根据下方「候选人同岗位面试摘要」与本岗位公认考点出题，' +
      '并严守岗位边界，勿混入另一岗位技术栈。）'
    );
  }
  return hits.map((h, i) => `### 片段 ${i + 1}: ${h.path}\n${h.snippet}`).join('\n\n');
}

/**
 * 单题评分：按题目语义检索少量片段，辅助点评贴合知识库
 */
async function buildLearnPracticeRagBlockForGrade(rid, questionText) {
  const q = buildRagRetrievalQuery(String(questionText || '').trim().slice(0, 800), 'evaluate');
  const hits = await mergeRagHits(rid, [q], 5);
  if (hits.length === 0) {
    return '（无知识库片段，请仅依据题目与作答按本岗位标准评分。）';
  }
  return hits.map((h, i) => `### 片段 ${i + 1}: ${h.path}\n${h.snippet}`).join('\n\n');
}

function buildLearnPracticeUserPayload(rid, ragBlock, context) {
  const roleLabel = ROLE_NAMES[rid];
  const isWeb = rid === 'web_frontend';
  const forbidden =
    isWeb === true
      ? '禁止以 Spring/JVM/MySQL/Redis/Kafka 等 **后端独占** 知识点作为题目主干（除非明确考全栈协作且仍以前端为主）。'
      : '禁止以 React/Vue/浏览器渲染/CSS BFC 等 **前端独占** 知识点作为题目主干。';
  return [
    `【当前岗位】${roleLabel}（roleId=${rid}）`,
    `【硬性边界】10 道题必须全部属于本岗位；${forbidden}`,
    '【知识库 · RAG】以下片段来自本岗位知识库检索（路径已按岗位隔离），请 **优先** 据此改编或命题；不得引入另一岗位知识库中的典型考点。',
    ragBlock,
    '',
    '【候选人同岗位面试摘要】（仅作薄弱方向参考，题目仍以知识库为主）',
    context,
  ].join('\n');
}

/**
 * @returns {Promise<{ questions: { text: string }[] }>}
 */
async function generateQuestions({ userId, roleId }) {
  const rid = roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  const promptName = rid === 'web_frontend' ? 'learn-practice-questions-web' : 'learn-practice-questions-java';
  const system = await getPrompt(promptName);
  const context = await buildRoleContext(userId, rid);
  const ragBlock = await buildLearnPracticeRagBlockForQuestions(rid);
  const userContent = buildLearnPracticeUserPayload(rid, ragBlock, context);
  const reportModel = String(process.env.INTERVIEW_REPORT_MODEL || '').trim() || undefined;

  const run = () =>
    llm.chatCompletion({
      model: reportModel || llm.getInterviewChatModel(),
      temperature: 0.4,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userContent },
      ],
    });

  let parsed;
  try {
    const { text } = await run();
    parsed = extractJsonObject(text);
  } catch (e) {
    const { text } = await llm.chatCompletion({
      model: reportModel || llm.getInterviewChatModel(),
      temperature: 0.2,
      messages: [
        { role: 'system', content: system + '\n\n务必只输出合法 JSON，questions 恰好 10 条。' },
        { role: 'user', content: userContent },
      ],
    });
    parsed = extractJsonObject(text);
  }

  const raw = Array.isArray(parsed.questions) ? parsed.questions : [];
  const questions = raw
    .map((x) => ({ text: String(x.text || x || '').trim() }))
    .filter((x) => x.text.length > 0);

  if (questions.length < 10) {
    throw new Error(`题目数量不足（${questions.length}/10），请重试`);
  }

  return { questions: questions.slice(0, 10) };
}

/**
 * @returns {Promise<{ score: number, feedback: string }>}
 */
async function gradeAnswer({ userId, roleId, questionIndex, question, answer }) {
  const rid = roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  const promptName = rid === 'web_frontend' ? 'learn-practice-grade-web' : 'learn-practice-grade-java';
  const system = await getPrompt(promptName);
  const reportModel = String(process.env.INTERVIEW_REPORT_MODEL || '').trim() || undefined;
  const ragGrade = await buildLearnPracticeRagBlockForGrade(rid, question);

  const userMsg = [
    '【知识库参考 · 本岗位】',
    ragGrade,
    '',
    `【第 ${Number(questionIndex) + 1} 题】`,
    `题目：${String(question || '').trim()}`,
    '',
    `作答：${String(answer || '').trim()}`,
  ].join('\n');

  const { text } = await llm.chatCompletion({
    model: reportModel || llm.getInterviewChatModel(),
    temperature: 0.35,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userMsg },
    ],
  });

  let parsed;
  try {
    parsed = extractJsonObject(text);
  } catch (e) {
    const { text: t2 } = await llm.chatCompletion({
      model: reportModel || llm.getInterviewChatModel(),
      temperature: 0.2,
      messages: [
        { role: 'system', content: system + '\n\n务必只输出合法 JSON。' },
        { role: 'user', content: userMsg },
      ],
    });
    parsed = extractJsonObject(t2);
  }

  const score = Math.round(Math.min(100, Math.max(0, Number(parsed.score) || 0)));
  const feedback = String(parsed.feedback || '').trim() || '（暂无反馈）';

  return { score, feedback };
}

/**
 * @param {{ userId: string, roleId: string, rounds: { question: string, answer: string, score: number, feedback: string }[] }} opts
 */
async function summarizePractice(opts) {
  const rounds = Array.isArray(opts.rounds) ? opts.rounds : [];
  if (rounds.length !== 10) {
    throw new Error('必须提交 10 道题的完整记录');
  }
  const system = await getPrompt('learn-practice-summary');
  const reportModel = String(process.env.INTERVIEW_REPORT_MODEL || '').trim() || undefined;

  const body = rounds
    .map((r, i) => {
      return `【第 ${i + 1} 题】\n题目：${String(r.question || '').trim()}\n作答：${String(r.answer || '').trim()}\n得分：${r.score}\n单题反馈：${String(r.feedback || '').trim()}`;
    })
    .join('\n\n---\n\n');

  const userMsg = `岗位：${ROLE_NAMES[opts.roleId === 'web_frontend' ? 'web_frontend' : 'java_backend'] || opts.roleId}\n\n${body}`;

  const { text } = await llm.chatCompletion({
    model: reportModel || llm.getInterviewChatModel(),
    temperature: 0.35,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userMsg },
    ],
  });

  let parsed;
  try {
    parsed = extractJsonObject(text);
  } catch (e) {
    const { text: t2 } = await llm.chatCompletion({
      model: reportModel || llm.getInterviewChatModel(),
      temperature: 0.2,
      messages: [
        { role: 'system', content: system + '\n\n务必只输出合法 JSON。' },
        { role: 'user', content: userMsg },
      ],
    });
    parsed = extractJsonObject(t2);
  }

  const overallScore = Math.round(Math.min(100, Math.max(0, Number(parsed.overallScore) || 0)));
  const overallFeedback = String(parsed.overallFeedback || '').trim() || '（暂无总评）';

  return { overallScore, overallFeedback };
}

function getLearnPracticeSession() {
  return mongoose.model('LearnPracticeSession');
}

/**
 * @param {{ userId: string, page: number, pageSize: number }}
 * @returns {Promise<{ items: object[], total: number, page: number, pageSize: number }>}
 */
async function listHistory({ userId, page, pageSize }) {
  const LearnPracticeSession = getLearnPracticeSession();
  const skip = (page - 1) * pageSize;
  const [rows, total] = await Promise.all([
    LearnPracticeSession.find({ userId })
      .sort({ completedAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .select({ roleId: 1, overallScore: 1, completedAt: 1 })
      .lean(),
    LearnPracticeSession.countDocuments({ userId }),
  ]);
  const items = rows.map((d) => ({
    sessionId: String(d._id),
    roleId: d.roleId,
    overallScore: d.overallScore,
    completedAt: d.completedAt ? new Date(d.completedAt).toISOString() : null,
  }));
  return { items, total, page, pageSize };
}

/**
 * @param {{ userId: string, sessionId: string }}
 */
async function getSession({ userId, sessionId }) {
  if (!mongoose.Types.ObjectId.isValid(sessionId)) {
    throw new Error('Not found');
  }
  const LearnPracticeSession = getLearnPracticeSession();
  const doc = await LearnPracticeSession.findOne({ _id: sessionId, userId }).lean();
  if (!doc) {
    throw new Error('Not found');
  }
  return {
    sessionId: String(doc._id),
    userId: doc.userId,
    roleId: doc.roleId,
    overallScore: doc.overallScore,
    overallFeedback: doc.overallFeedback,
    rounds: Array.isArray(doc.rounds) ? doc.rounds : [],
    completedAt: doc.completedAt ? new Date(doc.completedAt).toISOString() : null,
  };
}

module.exports = {
  generateQuestions,
  gradeAnswer,
  summarizePractice,
  listHistory,
  getSession,
  ROLE_NAMES,
};
