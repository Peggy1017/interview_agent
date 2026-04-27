/**
 * 个性化提升 · 岗位问答题练习：生成 10 题、单题评分、总评
 * 单题：8 维 0–100（技术 5 + 非技术 3），本题分 = 0.8×技术均分 + 0.2×非技术均分；练习总分 = 10 题本题分算术平均。
 * 出题与单题评分均结合知识库 RAG，并按岗位隔离目录，避免 Java/Web 混题。
 */
const mongoose = require('mongoose');
const llm = require('./llm');
const prompts = require('./prompts');
const knowledge = require('./knowledge');
const { buildRagRetrievalQuery, resolveInterviewKnowledgePathPrefix } = require('./aiContext');

const ROLE_NAMES = {
  java_backend: 'Java 后端工程师',
  web_frontend: 'Web 前端工程师',
  python_algorithm: 'Python 算法工程师',
};

function normalizeRoleId(roleId) {
  const r = String(roleId || '').trim();
  if (r === 'java_backend' || r === 'web_frontend' || r === 'python_algorithm') return r;
  return r || 'java_backend';
}

/** 岗位练习单题：技术 5 维占 80%，非技术 3 维占 20%；单题分 = 0.8×技术均分 + 0.2×非技术均分 */
const PRACTICE_TECH_DIMS = ['准确', '回答结构', '深度', '问题拆解', '联想'];
const PRACTICE_NON_DIMS = ['语言流畅', '理解力', '逻辑'];
const PRACTICE_TECH_WEIGHT = 0.8;
const PRACTICE_NON_WEIGHT = 0.2;

function clampInt100(n) {
  const x = Math.round(Number(n));
  if (Number.isNaN(x)) return null;
  return Math.min(100, Math.max(0, x));
}

/**
 * @param {Record<string, unknown>} parsed
 * @returns {Record<string, number>}
 */
function normalizePracticeDimensions(parsed) {
  const out = {};
  const d = parsed && parsed.dimensions;
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    for (const k of [...PRACTICE_TECH_DIMS, ...PRACTICE_NON_DIMS]) {
      if (d[k] == null) continue;
      const c = clampInt100(d[k]);
      if (c != null) out[k] = c;
    }
    return out;
  }
  if (Array.isArray(d)) {
    for (const row of d) {
      if (!row || typeof row !== 'object') continue;
      const label = String(row.label || '').trim();
      if (!PRACTICE_TECH_DIMS.includes(label) && !PRACTICE_NON_DIMS.includes(label)) continue;
      const c = clampInt100(row.score);
      if (c != null) out[label] = c;
    }
  }
  return out;
}

/**
 * @param {Record<string, number>} dimMap
 * @returns {number | null}
 */
function scoreFromPracticeDimensions(dimMap) {
  const tech = PRACTICE_TECH_DIMS.map((k) => dimMap[k]).filter((x) => typeof x === 'number');
  const non = PRACTICE_NON_DIMS.map((k) => dimMap[k]).filter((x) => typeof x === 'number');
  if (tech.length !== PRACTICE_TECH_DIMS.length || non.length !== PRACTICE_NON_DIMS.length) {
    return null;
  }
  const techAvg = tech.reduce((a, b) => a + b, 0) / tech.length;
  const nonAvg = non.reduce((a, b) => a + b, 0) / non.length;
  const v = PRACTICE_TECH_WEIGHT * techAvg + PRACTICE_NON_WEIGHT * nonAvg;
  return Math.round(Math.min(100, Math.max(0, v)));
}

/**
 * 练习综合分：各题 score 的算术平均（与单题八维合成后的本题分一致）
 * @param {unknown[]} rounds
 * @returns {number | null}
 */
function practiceOverallScoreFromRounds(rounds) {
  const arr = Array.isArray(rounds) ? rounds : [];
  if (arr.length === 0) return null;
  const sum = arr.reduce((acc, r) => {
    const n = Number(r && r.score);
    const x = Number.isNaN(n) ? 0 : Math.min(100, Math.max(0, n));
    return acc + x;
  }, 0);
  return Math.round(sum / arr.length);
}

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
  const rid = normalizeRoleId(doc.roleId);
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
  const rid = normalizeRoleId(roleId);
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

/** 岗位专条 + 八维公式 + learn-practice-grade-shared.md（0 分与 JSON） */
async function loadLearnPracticeGradeSystemPrompt(rid) {
  const key =
    rid === 'web_frontend'
      ? 'learn-practice-grade-web'
      : rid === 'python_algorithm'
        ? 'learn-practice-grade-python'
        : 'learn-practice-grade-java';
  const head = (await getPrompt(key)).trim();
  const formula = (await getPrompt('learn-practice-formula-shared')).trim();
  const tail = (await getPrompt('learn-practice-grade-shared')).trim();
  return `${head}\n\n---\n\n${formula}\n\n---\n\n${tail}`;
}

/** 总结专条 + 八维公式（与单题评分口径一致） */
async function loadLearnPracticeSummarySystemPrompt() {
  const head = (await getPrompt('learn-practice-summary')).trim();
  const formula = (await getPrompt('learn-practice-formula-shared')).trim();
  return `${head}\n\n---\n\n${formula}`;
}

/** 岗位专条 + learn-practice-questions-shared.md */
async function loadLearnPracticeQuestionsSystemPrompt(rid) {
  const key =
    rid === 'web_frontend'
      ? 'learn-practice-questions-web'
      : rid === 'python_algorithm'
        ? 'learn-practice-questions-python'
        : 'learn-practice-questions-java';
  const head = (await getPrompt(key)).trim();
  const shared = (await getPrompt('learn-practice-questions-shared')).trim();
  return `${head}\n\n---\n\n${shared}`;
}

/** 与 agent_setting/knowledges 下克隆目录名对应，用于 RAG 路径隔离 */
const KB_PATH_INCLUDE = {
  java_backend: ['JavaGuide-main', 'spring-framework-main'],
  web_frontend: ['front-end-interview-handbook-main'],
  python_algorithm: [],
};

/**
 * @param {'java_backend'|'web_frontend'} rid
 * @param {string[]} queries
 * @param {number} maxTotal
 */
async function mergeRagHits(rid, queries, maxTotal) {
  let include = KB_PATH_INCLUDE[rid];
  const seen = new Set();
  const out = [];
  /** 路径前缀隔离：本地检索时生效；Java RAG 模式下忽略但不影响 */
  const pathPrefix = await resolveInterviewKnowledgePathPrefix(rid);
  for (const rawQ of queries) {
    const q = String(rawQ || '').trim();
    if (!q) continue;
    const opts = { limit: 14, snippetChars: 750, roleId: rid, pathPrefix };
    if (include && include.length) Object.assign(opts, { pathIncludeAny: include });
    let { hits } = await knowledge.searchKnowledge(q, opts);
    if (hits.length === 0 && include && include.length) {
      const wide = await knowledge.searchKnowledge(q, { limit: 14, snippetChars: 750, roleId: rid, pathPrefix });
      hits = wide.hits;
      if (hits.length > 0) include = null;
    }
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
  const queries =
    rid === 'web_frontend'
      ? [
          buildRagRetrievalQuery('JavaScript TypeScript 浏览器 事件 异步 Promise 面试', 'question'),
          buildRagRetrievalQuery('CSS HTML 布局 性能 可访问性 工程化 面试', 'question'),
          buildRagRetrievalQuery('React 网络 安全 面试 高频', 'question'),
        ]
      : rid === 'python_algorithm'
        ? [
            buildRagRetrievalQuery('数据结构 算法 复杂度 排序 搜索 图 动态规划 贪心 面试', 'question'),
            buildRagRetrievalQuery('二分 双指针 前缀和 滑动窗口 哈希 栈 队列 面试 高频', 'question'),
            buildRagRetrievalQuery('回溯 DFS BFS 并查集 堆 字符串 题型 模板 面试', 'question'),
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
      '并严守岗位边界，避免另一岗位技术栈渗入题干。）'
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
  const roleBoundary =
    rid === 'web_frontend'
      ? '题目主干须为前端考点；Spring/JVM/MySQL/Redis/Kafka 等 **后端独占** 点、以及纯算法刷题**不应**作为唯一深挖主干。'
      : rid === 'python_algorithm'
        ? '题目主干须为算法考点；JVM/Spring/分布式后端、React/Vue/CSS 等 **工程栈独占** 点不应作为唯一深挖主干。'
        : '题目主干须为后端考点；React/Vue/浏览器渲染/CSS BFC 等 **前端独占** 点、以及纯算法刷题**不应**作为唯一深挖主干。';
  return [
    `【当前岗位】${roleLabel}（roleId=${rid}）`,
    `【硬性边界】10 道题必须全部属于本岗位；${roleBoundary}`,
    '【知识库 · RAG】以下片段来自本岗位知识库检索（路径已按岗位隔离），请 **优先** 据此改编或命题；另一岗位的典型独占考点不宜作为主考主干。',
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
  const rid = normalizeRoleId(roleId);
  const system = await loadLearnPracticeQuestionsSystemPrompt(rid);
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

/** 用户主动跳过本题：不调用模型单题分析，固定 0 分 */
const SKIP_ANSWER_MARKERS = {
  parenCn: '（已跳过）',
  parenAscii: '(已跳过)',
  legacyPrefix: '【跳过】',
};

function isSkippedPracticeAnswer(answer) {
  const a = String(answer || '').trim();
  if (!a) return false;
  if (a === SKIP_ANSWER_MARKERS.parenCn || a === SKIP_ANSWER_MARKERS.parenAscii) return true;
  if (a.startsWith(SKIP_ANSWER_MARKERS.legacyPrefix)) return true;
  return false;
}

const SKIP_PRACTICE_FEEDBACK = '你已跳过本题，本题记 0 分。可直接进入下一题。';

/**
 * @returns {Promise<{ score: number, feedback: string }>}
 */
async function gradeAnswer({ userId, roleId, questionIndex, question, answer }) {
  if (isSkippedPracticeAnswer(answer)) {
    return { score: 0, feedback: SKIP_PRACTICE_FEEDBACK };
  }

  const rid = normalizeRoleId(roleId);
  const system = await loadLearnPracticeGradeSystemPrompt(rid);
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
        {
          role: 'system',
          content:
            system +
            '\n\n务必只输出合法 JSON：dimensions 对象须含键 准确、回答结构、深度、问题拆解、联想、语言流畅、理解力、逻辑（整数 0–100），以及 feedback 字符串。',
        },
        { role: 'user', content: userMsg },
      ],
    });
    parsed = extractJsonObject(t2);
  }

  const dimMap = normalizePracticeDimensions(parsed);
  let score = scoreFromPracticeDimensions(dimMap);
  if (score == null) {
    score = Math.round(Math.min(100, Math.max(0, Number(parsed.score) || 0)));
  }
  const feedback = String(parsed.feedback || '').trim() || '（暂无反馈）';

  const dimensionScores = Object.keys(dimMap).length >= 8 ? dimMap : undefined;

  return { score, feedback, ...(dimensionScores ? { dimensionScores } : {}) };
}

/**
 * @param {Record<string, unknown>} parsed
 * @returns {{ overallSummary: string, overallTechnical: string, overallNonTechnical: string, overallFeedback: string }}
 */
function normalizePracticeOverallFeedbackParts(parsed) {
  const o = parsed && typeof parsed === 'object' ? parsed : {};
  const s1 = String(o.summaryLine ?? o.summary ?? '').trim();
  const s2 = String(o.technicalAnalysis ?? o.technical ?? '').trim();
  const s3 = String(o.nonTechnicalAnalysis ?? o.softSkillAnalysis ?? o.nonTechnical ?? '').trim();
  const legacy = String(o.overallFeedback ?? '').trim();
  if (!s1 && !s2 && !s3 && legacy) {
    return {
      overallSummary: '',
      overallTechnical: '',
      overallNonTechnical: '',
      overallFeedback: legacy,
    };
  }
  const joined = [s1, s2, s3].filter(Boolean).join('\n\n');
  return {
    overallSummary: s1,
    overallTechnical: s2,
    overallNonTechnical: s3,
    overallFeedback: joined || legacy || '暂无总评。',
  };
}

/**
 * 仅调用模型生成总评正文（总分由 practiceOverallScoreFromRounds 单独计算）
 * @param {{ roleId: string, rounds: { question: string, answer: string, score: number, feedback: string }[] }} opts
 * @returns {Promise<{ overallSummary: string, overallTechnical: string, overallNonTechnical: string, overallFeedback: string }>}
 */
async function generatePracticeOverallFeedback(opts) {
  const rounds = Array.isArray(opts.rounds) ? opts.rounds : [];
  if (rounds.length !== 10) {
    throw new Error('必须提交 10 道题的完整记录');
  }
  const system = await loadLearnPracticeSummarySystemPrompt();
  const reportModel = String(process.env.INTERVIEW_REPORT_MODEL || '').trim() || undefined;

  const body = rounds
    .map((r, i) => {
      return `【第 ${i + 1} 题】\n题目：${String(r.question || '').trim()}\n作答：${String(r.answer || '').trim()}\n得分：${r.score}\n单题反馈：${String(r.feedback || '').trim()}`;
    })
    .join('\n\n---\n\n');

  const rid = normalizeRoleId(opts.roleId);
  const userMsg = `岗位：${ROLE_NAMES[rid] || rid}\n\n${body}`;

  const retryTail =
    '\n\n务必只输出合法 JSON：字符串字段 summaryLine、technicalAnalysis、nonTechnicalAnalysis 均必填；不要输出 overallScore。';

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
        { role: 'system', content: system + retryTail },
        { role: 'user', content: userMsg },
      ],
    });
    parsed = extractJsonObject(t2);
  }

  return normalizePracticeOverallFeedbackParts(parsed);
}

/**
 * @param {{ userId: string, roleId: string, rounds: { question: string, answer: string, score: number, feedback: string }[] }} opts
 */
async function summarizePractice(opts) {
  const rounds = Array.isArray(opts.rounds) ? opts.rounds : [];
  if (rounds.length !== 10) {
    throw new Error('必须提交 10 道题的完整记录');
  }
  const fb = await generatePracticeOverallFeedback(opts);
  const overallScore = practiceOverallScoreFromRounds(rounds);
  if (overallScore == null) {
    throw new Error('无法计算综合分');
  }
  return { overallScore, ...fb };
}

/**
 * 已落库场次：重新请求模型生成总评并写回（综合分仍为题分算术平均）
 * @param {{ userId: string, sessionId: string }}
 */
async function refreshSessionFeedback({ userId, sessionId }) {
  if (!mongoose.Types.ObjectId.isValid(sessionId)) {
    throw new Error('Not found');
  }
  const LearnPracticeSession = getLearnPracticeSession();
  const doc = await LearnPracticeSession.findOne({ _id: sessionId, userId });
  if (!doc) {
    throw new Error('Not found');
  }
  const rounds = Array.isArray(doc.rounds) ? doc.rounds : [];
  if (rounds.length !== 10) {
    throw new Error('练习记录须为 10 题完整场次');
  }
  const rid = normalizeRoleId(doc.roleId);
  const fb = await generatePracticeOverallFeedback({ roleId: rid, rounds });
  const overallScore = practiceOverallScoreFromRounds(rounds);
  if (overallScore == null) {
    throw new Error('无法计算综合分');
  }
  doc.overallFeedback = fb.overallFeedback;
  doc.overallSummary = fb.overallSummary;
  doc.overallTechnical = fb.overallTechnical;
  doc.overallNonTechnical = fb.overallNonTechnical;
  doc.overallScore = overallScore;
  await doc.save();
  return getSession({ userId, sessionId });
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
      .select({ roleId: 1, overallScore: 1, completedAt: 1, rounds: 1 })
      .lean(),
    LearnPracticeSession.countDocuments({ userId }),
  ]);
  const items = rows.map((d) => {
    const fromRounds = practiceOverallScoreFromRounds(Array.isArray(d.rounds) ? d.rounds : []);
    return {
      sessionId: String(d._id),
      roleId: d.roleId,
      overallScore: fromRounds != null ? fromRounds : d.overallScore,
      completedAt: d.completedAt ? new Date(d.completedAt).toISOString() : null,
    };
  });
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
  const rounds = Array.isArray(doc.rounds) ? doc.rounds : [];
  const fromRounds = practiceOverallScoreFromRounds(rounds);
  return {
    sessionId: String(doc._id),
    userId: doc.userId,
    roleId: doc.roleId,
    overallScore: fromRounds != null ? fromRounds : doc.overallScore,
    overallFeedback: doc.overallFeedback,
    overallSummary: doc.overallSummary != null ? String(doc.overallSummary) : '',
    overallTechnical: doc.overallTechnical != null ? String(doc.overallTechnical) : '',
    overallNonTechnical: doc.overallNonTechnical != null ? String(doc.overallNonTechnical) : '',
    rounds,
    completedAt: doc.completedAt ? new Date(doc.completedAt).toISOString() : null,
  };
}

module.exports = {
  generateQuestions,
  gradeAnswer,
  summarizePractice,
  refreshSessionFeedback,
  listHistory,
  getSession,
  practiceOverallScoreFromRounds,
  ROLE_NAMES,
};
