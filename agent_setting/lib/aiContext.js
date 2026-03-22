/**
 * 组装「系统提示词 + 知识库片段」，便于在后端或调试工具里对接大模型。
 */
const knowledge = require('./knowledge');
const prompts = require('./prompts');

/** 用户偏好为「总结时反馈」：对话中只做问答，不做逐轮分析 */
const SUMMARY_FEEDBACK_APPEND = `

【反馈模式：总结时反馈】
请像真实技术面试官一样自然对话：每一轮只输出你的回应与下一道问题或简短追问。
不要对候选人上一轮回答做逐条点评、技术分析、打分，不要罗列「优点/缺点/改进建议」，不要写「考察点→你的回答要点」类结构化模板。
若需过渡，仅用一两句自然承接即可。详细反馈与总结请留到整场面试收尾阶段再给出。`;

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
async function mergeFeedbackScoringPrompt(system, interviewCompleted) {
  const done = interviewCompleted === true || interviewCompleted === 'true';
  if (!done) {
    return String(system || '');
  }
  let fb = '';
  try {
    fb = await prompts.getPromptText('feedback');
  } catch (e) {
    fb = `（未能加载 prompts/feedback.md：${e.message || e}）`;
  }
  return String(system || '').trim() + '\n\n---\n\n' + String(fb).trim();
}

/**
 * @param {string} system
 * @param {{ feedbackMode?: string, interviewCompleted?: boolean | string }} opts
 */
async function finalizeSystemPrompt(system, opts = {}) {
  let s = applyFeedbackModeToSystem(String(system || ''), opts.feedbackMode);
  s = await mergeFeedbackScoringPrompt(s, opts.interviewCompleted);
  return s;
}

/**
 * @param {{ userMessage?: string, promptName?: string, ragLimit?: number }} opts
 * @returns {Promise<{ system: string, ragBlock: string, hits: object[] }>}
 */
function buildUserContent(system, ragBlock, userMessage) {
  const u = String(userMessage || '').trim();
  const parts = [];
  if (ragBlock) {
    parts.push('【知识库参考】\n' + ragBlock);
  }
  parts.push('【候选人 / 当前输入】\n' + (u || '（无，请根据岗位先出一道开场题）'));
  return parts.join('\n\n');
}

async function buildInterviewContext(opts = {}) {
  const promptName = opts.promptName || 'interview-coach';
  let system;
  try {
    system = await prompts.getPromptText(promptName);
  } catch {
    system = '你是一名专业的技术模拟面试官，请根据候选人回答给出追问与点评。';
  }
  system = await finalizeSystemPrompt(system, opts);

  const userMessage = String(opts.userMessage || '').trim();
  const ragLimit = Math.min(20, Math.max(1, opts.ragLimit ?? 6));
  let hits = [];
  let ragBlock = '';

  if (userMessage) {
    const result = await knowledge.searchKnowledge(userMessage, { limit: ragLimit });
    hits = result.hits || [];
    ragBlock = hits
      .map((h, i) => `### 片段 ${i + 1}: ${h.path}\n${h.snippet}`)
      .join('\n\n');
  }

  const userContent = buildUserContent(system, ragBlock, userMessage);

  return { system, ragBlock, hits, userContent };
}

/**
 * 多轮对话：system + 历史消息 + 当前用户（仅当前轮次带 RAG）
 * @param {{ userMessage?: string, promptName?: string, aiId?: string, ragLimit?: number, history?: { role: string, content: string }[] }} opts
 */
async function buildInterviewContextWithHistory(opts = {}) {
  const promptKey = opts.promptName || opts.aiId || 'interview-coach';
  let system;
  try {
    system = await prompts.getPromptText(promptKey);
  } catch {
    system = '你是一名专业的技术模拟面试官，请根据候选人回答给出追问与点评。';
  }
  system = await finalizeSystemPrompt(system, opts);

  const userMessage = String(opts.userMessage || '').trim();
  const ragLimit = Math.min(20, Math.max(1, opts.ragLimit ?? 6));
  const history = Array.isArray(opts.history) ? opts.history : [];

  let hits = [];
  let ragBlock = '';
  if (userMessage) {
    const result = await knowledge.searchKnowledge(userMessage, { limit: ragLimit });
    hits = result.hits || [];
    ragBlock = hits
      .map((h, i) => `### 片段 ${i + 1}: ${h.path}\n${h.snippet}`)
      .join('\n\n');
  }

  const userContent = buildUserContent(system, ragBlock, userMessage);

  const messages = [{ role: 'system', content: system }];
  for (const h of history) {
    const r = h.role;
    if (r === 'user' || r === 'assistant') {
      messages.push({ role: r, content: String(h.content ?? '') });
    }
  }
  messages.push({ role: 'user', content: userContent });

  return { messages, hits, system, userContent };
}

module.exports = {
  buildInterviewContext,
  buildUserContent,
  buildInterviewContextWithHistory,
};
