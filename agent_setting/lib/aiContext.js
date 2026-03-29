/**
 * 组装「系统提示词 + 知识库片段」，便于在后端或调试工具里对接大模型。
 */
const knowledge = require('./knowledge');
const prompts = require('./prompts');

function normalizeInterviewRoleId(roleId) {
  const r = String(roleId || '').trim();
  return r === 'web_frontend' ? 'web_frontend' : 'java_backend';
}

/**
 * 默认 aiId=interview-coach 时按岗位拆成两套提示词，避免前后端混问。
 * 若显式传入其它 prompt 名（自定义），则原样使用。
 */
function resolveInterviewPromptKey(promptNameOrAiId, roleId) {
  const raw = String(promptNameOrAiId || 'interview-coach').trim();
  const rid = normalizeInterviewRoleId(roleId);
  if (raw === 'interview-coach') {
    return rid === 'web_frontend' ? 'interview-coach-web' : 'interview-coach-java';
  }
  return raw;
}

/** 知识库目录前缀（knowledges 下子目录），与岗位一一对应 */
function knowledgePathPrefixForRole(roleId) {
  const rid = normalizeInterviewRoleId(roleId);
  return rid === 'web_frontend' ? 'web_frontend' : 'java_backend';
}

/**
 * RAG 用途：出题 / 追问 / 评价与建议（与检索 query 加权、用户消息块标题一致）
 * @typedef {'question' | 'follow_up' | 'evaluate'} RagIntent
 */

/** 检索时在用户语料后追加的关键词，提高与知识库片段命中（空格分词，兼容 knowledge.searchKnowledge） */
const RAG_QUERY_BOOST = {
  question: '面试 考点 场景 命题 常见题 技术问答',
  follow_up: '追问 原理 细节 边界 实践 深挖 为什么 怎么做',
  evaluate: '评价 评分 维度 改进建议 优缺点 反馈 表达 结构 具体',
};

/** 用户消息里知识库块的标题，提示模型本段 RAG 的用途 */
const RAG_BLOCK_TITLE = {
  question: '【知识库参考 · 本回合出题】',
  follow_up: '【知识库参考 · 本回合追问】',
  evaluate: '【知识库参考 · 评价与具体建议】',
};

const RAG_BLOCK_TAIL = {
  question: '请结合上表片段设计或改编本回合的提问（口语化），勿照读原文。',
  follow_up: '请结合片段与候选人刚才的回答做针对性追问，可点出遗漏、偏差或需量化的点。',
  evaluate:
    '请结合片段中的评价维度与改进思路，给出具体、可执行的评价与建议（避免空泛套话）；并与并入的打分说明一致。',
};

/**
 * 根据面试阶段推断 RAG 用途；也可由请求体 ragIntent 显式覆盖。
 * @param {{ interviewPhase?: string, interviewCompleted?: boolean|string, ragIntent?: string }} opts
 * @returns {RagIntent}
 */
function inferRagIntent(opts = {}) {
  const explicit = String(opts.ragIntent || '').trim();
  if (explicit === 'question' || explicit === 'follow_up' || explicit === 'evaluate') {
    return explicit;
  }
  const done = opts.interviewCompleted === true || opts.interviewCompleted === 'true';
  if (done) return 'evaluate';
  const phase = String(opts.interviewPhase || '').trim();
  if (phase === 'post_interview') return 'evaluate';
  if (phase === 'scenario' || phase === 'practical' || phase === 'closing_question') return 'question';
  if (phase === 'awaiting_self_intro') return 'question';
  if (phase === 'project_from_intro' || phase === 'project_deep') return 'follow_up';
  return 'follow_up';
}

/**
 * @param {string} userMessage
 * @param {RagIntent} ragIntent
 */
function buildRagRetrievalQuery(userMessage, ragIntent) {
  const u = String(userMessage || '').trim();
  const boost = RAG_QUERY_BOOST[ragIntent] || RAG_QUERY_BOOST.follow_up;
  if (!u) return boost;
  return `${u} ${boost}`;
}

/** 用户偏好为「总结时反馈」：对话中只做问答，不做逐轮分析 */
const SUMMARY_FEEDBACK_APPEND = `

【反馈模式：总结时反馈】
请像真实技术面试官一样自然对话：每一轮只输出你的回应与下一道问题或简短追问。
不要对候选人上一轮回答做逐条点评、技术分析、打分，不要罗列「优点/缺点/改进建议」，不要写「考察点→你的回答要点」类结构化模板。
若需过渡，仅用一两句自然承接即可。详细反馈与总结请留到整场面试收尾阶段再给出。`;

/** 与 App 端 Engine 对齐；细则见 prompts/interview-coach-*.md，此处仅作轻量提醒 */
const INTERVIEW_PHASE_HINTS = {
  awaiting_self_intro: '【阶段】① 自我介绍：引导完成即可，不提「最后一题」。',
  project_from_intro: '【阶段】② 项目延伸：无细节则先追问再往下。',
  project_deep: '【阶段】③ 项目深挖：递进追问。',
  scenario: '【阶段】④ 场景题：优先用上方「知识库参考」命题。',
  practical: '【阶段】⑤ 实战题：贴近岗位实践。',
  closing_question: '【阶段】收尾提问：仅本轮可点明「最后一问」，只提问、不打分。',
  post_interview:
    '【阶段】收尾反馈（本场结案）：候选人已答完最后一题，或已明确表示「结束面试」等并触发结案。你必须在同一条回复中给出完整【综合评分】打分报告（见并入的打分说明），禁止仅用「面试结束」等结束语而不输出评分块。可先 2～4 句口语回应，再紧跟【综合评分】。本回合写入后，系统将本场面试记为已完成。',
};

/**
 * @param {string} system
 * @param {string} [phase] interviewPhase（见 INTERVIEW_PHASE_HINTS）
 */
function appendInterviewPhase(system, phase) {
  const p = String(phase || '').trim();
  const hint = INTERVIEW_PHASE_HINTS[p];
  if (!hint) return String(system || '');
  return String(system || '').trim() + '\n\n' + hint;
}

/**
 * @param {string} system
 * @param {'per_turn' | 'summary'} [feedbackMode]
 */
function applyFeedbackModeToSystem(system, feedbackMode) {
  const s = String(system || '').trim();
  if (feedbackMode === 'summary') {
    return s + SUMMARY_FEEDBACK_APPEND;
  }
  return s;
}

/**
 * 面试收尾时并入 prompts/feedback.md（打分以技术为主 90%）
 * @param {string} system
 * @param {boolean | string | undefined} interviewCompleted
 */
async function mergeFeedbackScoringPrompt(system, interviewCompleted, roleId) {
  const done = interviewCompleted === true || interviewCompleted === 'true';
  if (!done) {
    return String(system || '');
  }
  const rid = normalizeInterviewRoleId(roleId);
  const prefer =
    rid === 'web_frontend'
      ? ['feedback-web', 'feedback']
      : ['feedback-java', 'feedback'];
  let fb = '';
  for (const name of prefer) {
    try {
      fb = await prompts.getPromptText(name);
      break;
    } catch (_) {
      /* try next */
    }
  }
  if (!fb) {
    fb = '（未能加载收尾打分提示词，请检查 prompts/feedback.md 或 feedback-java.md / feedback-web.md）';
  }
  const scope =
    rid === 'web_frontend'
      ? '\n\n【岗位范围】收尾评分必须针对 **Web 前端**（工程化、框架、性能、体验等），勿用后端/JVM 标准评判前端表现。'
      : '\n\n【岗位范围】收尾评分必须针对 **Java 后端**（服务、中间件、数据与系统等），勿用 UI/CSS 等前端细节评判后端表现。';

  const completionContract = `

---

【系统约束 · 收尾轮必遵守】
当前 HTTP 请求已携带 **interviewCompleted: true**，表示：**候选人刚答完最后一题，本场须在当条助手回复内结案**。
1. **必须**输出完整 **【综合评分】** 打分报告（技术分、非技术分、加权总分、一句话总结等，格式见并入文档），**禁止**仅回复「面试结束」「今天先到这」等而无评分块。
2. 可先 **2～4 句** 口语化回应其最后一题，再 **紧跟** **【综合评分】**。
3. 本回合保存成功后，服务端会将本场会话 **标记为已完成（completed）**；候选人可点击 **「查看报告」** 查看多维度结构化报告。`;

  return String(system || '').trim() + '\n\n---\n\n' + String(fb).trim() + scope + completionContract;
}

/**
 * @param {string} system
 * @param {{ feedbackMode?: string, interviewCompleted?: boolean | string }} opts
 */
async function finalizeSystemPrompt(system, opts = {}) {
  const done = opts.interviewCompleted === true || opts.interviewCompleted === 'true';
  /** 收尾打分轮若仍附加「总结时反馈：不要打分」，会与并入的 feedback-*.md 冲突，故跳过 */
  let s = done
    ? String(system || '').trim()
    : applyFeedbackModeToSystem(String(system || ''), opts.feedbackMode);
  s = appendInterviewPhase(s, opts.interviewPhase);
  s = await mergeFeedbackScoringPrompt(s, opts.interviewCompleted, opts.roleId);
  return s;
}

/**
 * @param {{ userMessage?: string, promptName?: string, ragLimit?: number }} opts
 * @returns {Promise<{ system: string, ragBlock: string, hits: object[] }>}
 */
/**
 * @param {string} system
 * @param {string} ragBlock
 * @param {string} userMessage
 * @param {RagIntent} [ragIntent]
 */
function buildUserContent(system, ragBlock, userMessage, ragIntent = 'follow_up') {
  const u = String(userMessage || '').trim();
  const parts = [];
  const intent = ragIntent && RAG_BLOCK_TITLE[ragIntent] ? ragIntent : 'follow_up';
  if (ragBlock) {
    const title = RAG_BLOCK_TITLE[intent] || RAG_BLOCK_TITLE.follow_up;
    const tail = RAG_BLOCK_TAIL[intent] || RAG_BLOCK_TAIL.follow_up;
    parts.push(`${title}\n${ragBlock}\n\n${tail}`);
  }
  parts.push('【候选人 / 当前输入】\n' + (u || '（无，请根据岗位先出一道开场题）'));
  return parts.join('\n\n');
}

async function buildInterviewContext(opts = {}) {
  const roleId = normalizeInterviewRoleId(opts.roleId);
  const promptKey = resolveInterviewPromptKey(opts.promptName || opts.aiId, roleId);
  let system;
  try {
    system = await prompts.getPromptText(promptKey);
  } catch {
    try {
      system = await prompts.getPromptText('interview-coach');
    } catch {
      system = '你是一名专业的技术模拟面试官，请根据候选人回答给出追问与点评。';
    }
  }
  system = await finalizeSystemPrompt(system, { ...opts, roleId });

  const userMessage = String(opts.userMessage || '').trim();
  const ragIntent = inferRagIntent({ ...opts, roleId });
  const ragLimit = Math.min(20, Math.max(1, opts.ragLimit ?? 6));
  const pathPrefix = knowledgePathPrefixForRole(roleId);
  let hits = [];
  let ragBlock = '';

  const searchQuery = buildRagRetrievalQuery(userMessage, ragIntent);
  if (searchQuery) {
    const result = await knowledge.searchKnowledge(searchQuery, { limit: ragLimit, pathPrefix });
    hits = result.hits || [];
    ragBlock = hits
      .map((h, i) => `### 片段 ${i + 1}: ${h.path}\n${h.snippet}`)
      .join('\n\n');
  }

  const userContent = buildUserContent(system, ragBlock, userMessage, ragIntent);

  return { system, ragBlock, hits, userContent, ragIntent };
}

/**
 * 多轮对话：system + 历史消息 + 当前用户（仅当前轮次带 RAG）
 * @param {{ userMessage?: string, promptName?: string, aiId?: string, ragLimit?: number, history?: { role: string, content: string }[] }} opts
 */
async function buildInterviewContextWithHistory(opts = {}) {
  const roleId = normalizeInterviewRoleId(opts.roleId);
  const promptKey = resolveInterviewPromptKey(opts.promptName || opts.aiId, roleId);
  let system;
  try {
    system = await prompts.getPromptText(promptKey);
  } catch {
    try {
      system = await prompts.getPromptText('interview-coach');
    } catch {
      system = '你是一名专业的技术模拟面试官，请根据候选人回答给出追问与点评。';
    }
  }
  system = await finalizeSystemPrompt(system, { ...opts, roleId });

  const userMessage = String(opts.userMessage || '').trim();
  const ragIntent = inferRagIntent({ ...opts, roleId });
  const ragLimit = Math.min(20, Math.max(1, opts.ragLimit ?? 6));
  const pathPrefix = knowledgePathPrefixForRole(roleId);
  const history = Array.isArray(opts.history) ? opts.history : [];

  let hits = [];
  let ragBlock = '';
  const searchQuery = buildRagRetrievalQuery(userMessage, ragIntent);
  if (searchQuery) {
    const result = await knowledge.searchKnowledge(searchQuery, { limit: ragLimit, pathPrefix });
    hits = result.hits || [];
    ragBlock = hits
      .map((h, i) => `### 片段 ${i + 1}: ${h.path}\n${h.snippet}`)
      .join('\n\n');
  }

  const userContent = buildUserContent(system, ragBlock, userMessage, ragIntent);

  const messages = [{ role: 'system', content: system }];
  for (const h of history) {
    const r = h.role;
    if (r === 'user' || r === 'assistant') {
      messages.push({ role: r, content: String(h.content ?? '') });
    }
  }
  messages.push({ role: 'user', content: userContent });

  return { messages, hits, system, userContent, ragIntent };
}

module.exports = {
  buildInterviewContext,
  buildUserContent,
  buildInterviewContextWithHistory,
  resolveInterviewPromptKey,
  knowledgePathPrefixForRole,
  normalizeInterviewRoleId,
  inferRagIntent,
  buildRagRetrievalQuery,
};
