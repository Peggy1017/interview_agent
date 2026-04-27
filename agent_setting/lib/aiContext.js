/**
 * 组装「系统提示词 + 知识库片段」，便于在后端或调试工具里对接大模型。
 *
 * 片段由 lib/knowledge.js 提供：若配置 `AI_INTERVIEWER_BASE_URL` 则走 Java
 * `/interview-message/chat`（内部检索 + SSE 聚合后的兼容片段），
 * 否则为本地 knowledges 关键词检索。
 */
const knowledge = require('./knowledge');
const prompts = require('./prompts');

function normalizeInterviewRoleId(roleId) {
  const r = String(roleId || '').trim();
  if (r === 'web_frontend' || r === 'java_backend' || r === 'python_algorithm') return r;
  // allow custom roleId to flow through for knowledge prefix selection and role lock,
  // but prompts routing will fall back to java/web/python defaults unless a custom prompt key is passed.
  return r || 'java_backend';
}

/**
 * 默认 aiId=interview-coach 时按岗位拆成两套提示词，避免前后端混问。
 * 若显式传入其它 prompt 名（自定义），则原样使用。
 */
function resolveInterviewPromptKey(promptNameOrAiId, roleId) {
  const raw = String(promptNameOrAiId || 'interview-coach').trim();
  const rid = normalizeInterviewRoleId(roleId);
  if (raw === 'interview-coach') {
    if (rid === 'web_frontend') return 'interview-coach-web';
    if (rid === 'python_algorithm') return 'interview-coach-python';
    // custom roles: prompts/roles/<roleId>/interview-coach.md
    if (rid !== 'java_backend') return `roles/${rid}/interview-coach`;
    return 'interview-coach-java';
  }
  return raw;
}

const INTERVIEW_COACH_MERGE_KEYS = new Set(['interview-coach-web', 'interview-coach-java', 'interview-coach-python']);

/**
 * 岗位专条 + interview-coach-shared.md，去重且保持与原先两段拼接等价的语义。
 * 自定义 aiId / promptName（非默认三键名）不追加 shared。
 */
async function loadInterviewCoachSystemPrompt(roleId, promptNameOrAiId) {
  const rid = normalizeInterviewRoleId(roleId);
  const raw = String(promptNameOrAiId || 'interview-coach').trim();
  const promptKey = resolveInterviewPromptKey(promptNameOrAiId, rid);

  let rolePart = '';
  try {
    rolePart = await prompts.getPromptText(promptKey);
  } catch {
    try {
      rolePart = await prompts.getPromptText('interview-coach');
    } catch {
      rolePart = '你是一名专业的技术模拟面试官，请根据候选人回答给出追问与点评。';
    }
  }

  const useShared =
    INTERVIEW_COACH_MERGE_KEYS.has(promptKey) &&
    (raw === 'interview-coach' || raw === 'interview-coach-web' || raw === 'interview-coach-java');

  if (!useShared) {
    return rolePart;
  }

  try {
    const shared = String(await prompts.getPromptText('interview-coach-shared') || '').trim();
    if (shared) {
      return `${String(rolePart).trim()}\n\n---\n\n${shared}`;
    }
  } catch (_) {
    /* 缺 shared 时仅岗位专条 */
  }
  return rolePart;
}

/** 知识库目录前缀（knowledges 下子目录），与岗位一一对应 */
function knowledgePathPrefixForRole(roleId) {
  const rid = normalizeInterviewRoleId(roleId);
  if (rid === 'web_frontend') return 'web_frontend';
  if (rid === 'python_algorithm') return '03_Python_Algorithm';
  // custom roles: use roleId as knowledgeRootKey prefix (matches /api/roles/custom default)
  if (rid !== 'java_backend') return rid;
  return 'java_backend';
}

function countFilesUnderKnowledgePrefix(files, prefix) {
  const base = String(prefix || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/$/, '');
  if (!base) return files.length;
  const p = `${base}/`;
  return files.filter(({ rel }) => {
    const r = rel.replace(/\\/g, '/');
    return r === base || r.startsWith(p);
  }).length;
}

/**
 * 若 `java_backend/` 或 `web_frontend/` 下没有任何已索引文件，则不再加路径前缀（全库关键词检索），
 * 避免知识库平铺在根目录或其它文件夹时 RAG 永远为空。若对应子目录有文件，仍按岗位隔离。
 */
async function resolveInterviewKnowledgePathPrefix(roleId) {
  const ideal = knowledgePathPrefixForRole(roleId);
  const files = await knowledge.getIndexedFiles();
  return countFilesUnderKnowledgePrefix(files, ideal) > 0 ? ideal : '';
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

const RAG_BLOCK_TITLE_EN = {
  question: '[Knowledge snippets · question for this turn]',
  follow_up: '[Knowledge snippets · follow-up for this turn]',
  evaluate: '[Knowledge snippets · evaluation & concrete suggestions]',
};

const RAG_BLOCK_TAIL = {
  question: '请结合上表片段设计或改编本回合的提问（口语化），用自己的话组织，避免照读原文。',
  follow_up: '请结合片段与候选人刚才的回答做针对性追问，可点出遗漏、偏差或需量化的点。',
  evaluate:
    '请结合片段中的评价维度与改进思路，给出具体、可执行的评价与建议（避免空泛套话）；并与并入的打分说明一致。',
};

const RAG_BLOCK_TAIL_EN = {
  question:
    'Use the snippets to design or adapt this turn’s spoken question in natural English; paraphrase—do not read the source aloud.',
  follow_up:
    'Use the snippets together with the candidate’s last answer for a targeted follow-up; call out gaps, misconceptions, or missing metrics.',
  evaluate:
    'Use the snippet dimensions to give concrete, actionable feedback; stay aligned with the merged scoring instructions.',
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
对上一轮回答：保持口语承接即可，不写逐条技术分析或打分，不套「优点/缺点/改进建议」清单，也不用「考察点→你的回答要点」式结构；需要过渡时一两句就够。详细反馈与总结放在整场面试收尾阶段。`;

const SUMMARY_FEEDBACK_APPEND_EN = `

[Feedback mode: summary only]
Conduct like a real technical interviewer in **English**: each turn, only your response plus the next main question or a short follow-up.
On the prior answer: brief acknowledgement only—no bullet-point teardown, no scoring, no “strengths/weaknesses” lists. Save detailed feedback for the final wrap-up.`;

/** 与 App 端 Engine 对齐；细则见 prompts/interview-coach-*.md，此处仅作轻量提醒 */
const INTERVIEW_PHASE_HINTS = {
  awaiting_self_intro: '【阶段】① 自我介绍：引导完成即可，不提「最后一题」。',
  project_from_intro: '【阶段】② 项目延伸：无细节则先追问再往下。',
  project_deep: '【阶段】③ 项目深挖：递进追问。',
  scenario: '【阶段】④ 场景题：优先用上方「知识库参考」命题。',
  practical: '【阶段】⑤ 实战题：贴近岗位实践。',
  closing_question: '【阶段】收尾提问：仅本轮可点明「最后一问」，只提问、不打分。',
  post_interview:
    '【阶段】收尾反馈（本场结案）：候选人已答完最后一题，或已明确表示「结束面试」等并触发结案。同一条回复中须含完整【综合评分】（格式见并入的打分说明）；仅有「面试结束」等结束语而无评分块视为未完成收尾。可先 2～4 句口语回应，再紧跟【综合评分】。本回合写入后，系统将本场面试记为已完成。',
};

/** English session：阶段说明用英文，减少模型跟写中文 */
const INTERVIEW_PHASE_HINTS_EN = {
  awaiting_self_intro:
    '[Phase] ① Self-introduction: guide them through; do not mention “last question” yet.',
  project_from_intro: '[Phase] ② Project follow-up from intro: if thin on detail, ask before moving on.',
  project_deep: '[Phase] ③ Deep project dive: progressive follow-ups.',
  scenario: '[Phase] ④ Scenario question: prefer using the knowledge snippets above to shape the question.',
  practical: '[Phase] ⑤ Hands-on style: stay close to real role practice.',
  closing_question:
    '[Phase] Closing question: only this turn may say it is the “last question”; ask only—no scoring yet.',
  post_interview:
    '[Phase] Final wrap-up (session closes): candidate finished the last question or asked to end. The same reply must include the full **【综合评分】** block per merged instructions; lead-in may be a few spoken sentences in English, then the block. After this turn the session is marked completed.',
};

/**
 * @param {string} system
 * @param {string} [phase] interviewPhase（见 INTERVIEW_PHASE_HINTS）
 * @param {'zh'|'en'} [lang]
 */
function appendInterviewPhase(system, phase, lang = 'zh') {
  const p = String(phase || '').trim();
  const map = lang === 'en' ? INTERVIEW_PHASE_HINTS_EN : INTERVIEW_PHASE_HINTS;
  const hint = map[p];
  if (!hint) return String(system || '');
  return String(system || '').trim() + '\n\n' + hint;
}

/**
 * 防止 Web/Java 会话混问：岗位以请求 roleId 为准，引导模型始终锚定本场 roleId，少被聊天里「也在准备另一方向」带偏。
 * @param {string} system
 * @param {string} [roleId]
 * @param {string} [interviewLanguage]
 */
function appendInterviewRoleLock(system, roleId, interviewLanguage) {
  const rid = normalizeInterviewRoleId(roleId);
  const lang = interviewLanguage === 'en' ? 'en' : 'zh';
  const base = String(system || '').trim();
  if (lang === 'en') {
    const title = rid === 'web_frontend' ? 'Web Frontend' : rid === 'python_algorithm' ? 'Python Algorithms' : 'Java Backend';
    const forbid =
      rid === 'web_frontend'
        ? 'Do not conduct this session as Java backend (JVM, Spring, distributed storage as the main line) or as Python algorithms (DSA/complexity as the main line).'
        : rid === 'python_algorithm'
          ? 'Do not conduct this session as Java backend (JVM, Spring, distributed storage as the main line) or as web frontend (React/Vue, build tooling, CSS as the main line).'
          : 'Do not conduct this session as web frontend (React/Vue, build tooling, CSS as the main line) or as Python algorithms (DSA/complexity as the main line).';
    return `${base}\n\n【Session role lock】\n- Role is fixed as **${title}** for the whole session.\n- ${forbid}\n- If the candidate mentions another track in passing, do not switch exams or say they "previously chose" it; one short redirect, then stay on ${title}.`;
  }
  const title =
    rid === 'web_frontend' ? 'Web 前端工程师' : rid === 'python_algorithm' ? 'Python 算法工程师' : 'Java 后端工程师';
  const focusLine =
    rid === 'web_frontend'
      ? '**本场主线**请锚定在 **Web 前端**：出题与追问优先围绕 JS/TS、框架、工程化、性能与网络等（知识库：`web_frontend`）。JVM、Spring、分布式后端、算法刷题等**仅在与前端协作相关时点到为止**，更适合作为背景而非整场主线。'
      : rid === 'python_algorithm'
        ? '**本场主线**请锚定在 **Python 算法**：出题与追问优先围绕数据结构与算法、复杂度、正确性与边界、实现细节与题型方法论等（知识库：`03_Python_Algorithm`）。JVM/Spring、前端框架与工程化等**仅在背景类类比时点到为止**，更适合作为背景而非整场主线。'
        : '**本场主线**请锚定在 **Java 后端**：出题与追问优先围绕 JVM、并发、Spring、存储与中间件、分布式等（知识库：`java_backend`）。React/Vue、构建工具、CSS、算法刷题等**仅在与后端协作或边界相关时点到为止**，更适合作为背景而非整场主线。';
  return `${base}\n\n【本场岗位锁定】\n- 系统指定本场为 **${title}**（roleId），全程不变。\n- ${focusLine}\n- 候选人若顺带提到「也在准备另一方向」「全栈」等，**仍以本场 ${title} 为准**；可一句温和确认当前考察方向，**不必**改考另一岗或编造「你之前说过选某栈」之类的话术。若明显跑题，**一句**礼貌拉回 **${title}** 后再出题。`;
}

/**
 * @param {string} system
 * @param {'per_turn' | 'summary'} [feedbackMode]
 * @param {'zh'|'en'} [lang]
 */
function applyFeedbackModeToSystem(system, feedbackMode, lang = 'zh') {
  const s = String(system || '').trim();
  if (feedbackMode === 'summary') {
    return s + (lang === 'en' ? SUMMARY_FEEDBACK_APPEND_EN : SUMMARY_FEEDBACK_APPEND);
  }
  return s;
}

/** 通用打分见 feedback.md；仅追加本场技术评语落点，避免 Web/Java 两套长文重复 */
const FEEDBACK_ROLE_APPEND = {
  web_frontend:
    '\n\n---\n\n【收尾 · Web 岗位口径】技术评语请**优先**落在 **JS/TS、框架、工程化、性能、浏览器与网络**；JVM、Spring、分布式后端等**宜作辅助参照**，避免压过前端主线。',
  java_backend:
    '\n\n---\n\n【收尾 · Java 岗位口径】技术评语请**优先**落在 **JVM、并发、Spring、存储与中间件、分布式**；React/Vue、构建工具、CSS 等**宜作辅助参照**，避免压过后端主线。',
  python_algorithm:
    '\n\n---\n\n【收尾 · Python 算法口径】技术评语请**优先**落在 **数据结构与算法、复杂度分析、边界条件与正确性、代码实现与可读性、题型方法论**；JVM/Spring/前端工程化等**宜作辅助参照**，避免压过算法主线。',
};

const FEEDBACK_ROLE_APPEND_EN = {
  web_frontend:
    '\n\n---\n\n[Closing · Web track] **Prioritize** technical comments in **JS/TS, frameworks, engineering, performance, browser & network**; JVM/Spring/distributed backend are **supporting context**—keep the Web line primary.',
  java_backend:
    '\n\n---\n\n[Closing · Java track] **Prioritize** technical comments in **JVM, concurrency, Spring, storage/middleware, distributed systems**; React/Vue/build tools/CSS are **supporting context**—keep the backend line primary.',
  python_algorithm:
    '\n\n---\n\n[Closing · Python Algo track] **Prioritize** technical comments in **data structures & algorithms, complexity, edge cases & correctness, implementation quality, problem patterns**; backend/frontend stacks are **supporting context**—keep the algorithm line primary.',
};

/**
 * 面试收尾：优先并入 prompts/feedback.md，再按岗位追加短句；缺文件时加载 feedback-web / feedback-java 并追加 feedback-fallback-shared。
 * @param {string} system
 * @param {boolean | string | undefined} interviewCompleted
 * @param {'zh'|'en'} [interviewLanguage]
 */
async function mergeFeedbackScoringPrompt(system, interviewCompleted, roleId, interviewLanguage = 'zh') {
  const lang = interviewLanguage === 'en' ? 'en' : 'zh';
  const done = interviewCompleted === true || interviewCompleted === 'true';
  if (!done) {
    return String(system || '');
  }
  const rid = normalizeInterviewRoleId(roleId);
  let fb = '';
  let usedGeneric = false;
  try {
    fb = await prompts.getPromptText('feedback');
    usedGeneric = !!String(fb || '').trim();
  } catch (_) {
    /* use fallback chain */
  }
  if (usedGeneric) {
    const roleExtra =
      lang === 'en'
        ? (FEEDBACK_ROLE_APPEND_EN[rid] ?? FEEDBACK_ROLE_APPEND_EN.java_backend)
        : (FEEDBACK_ROLE_APPEND[rid] ?? FEEDBACK_ROLE_APPEND.java_backend);
    fb = String(fb).trim() + roleExtra;
  } else {
    const prefer =
      rid === 'python_algorithm'
        ? ['feedback-python', 'feedback-web', 'feedback-java']
        : rid === 'web_frontend'
          ? ['feedback-web', 'feedback-java', 'feedback-python']
          : ['feedback-java', 'feedback-web', 'feedback-python'];
    let fallbackHead = '';
    for (const name of prefer) {
      try {
        fallbackHead = await prompts.getPromptText(name);
        break;
      } catch (_) {
        /* try next */
      }
    }
    if (String(fallbackHead || '').trim()) {
      try {
        const shared = String(await prompts.getPromptText('feedback-fallback-shared') || '').trim();
        fb = shared
          ? `${String(fallbackHead).trim()}\n\n---\n\n${shared}`
          : String(fallbackHead).trim();
      } catch (_) {
        fb = String(fallbackHead).trim();
      }
    }
  }
  if (!String(fb || '').trim()) {
    fb =
      '（未能加载收尾打分提示词：请配置 prompts/feedback.md，或 feedback-web.md / feedback-java.md 备用）';
  }

  const completionContract =
    lang === 'en'
      ? `

---

[System constraint · closing round]
This request has **interviewCompleted: true**. The reply **must** include the full **【综合评分】** block (format as in the merged instructions above); closing words alone are insufficient. You may use 2–4 short spoken sentences in **English** first, then the scoring block. Keep the header line exactly **【综合评分】** for tooling.`
      : `

---

【系统约束 · 收尾轮】
本请求已标 **interviewCompleted: true**：当条回复**必须**含完整 **【综合评分】**（格式见上文）；仅有结束语而无评分块无法结案。可先 2～4 句口语，再输出评分块。`;

  const closingLangNote =
    lang === 'en'
      ? '\n\n[Spoken closing] Before **【综合评分】**, all dialogue to the candidate must be **English** (both Java Backend and Web Frontend sessions).'
      : '';

  return String(system || '').trim() + '\n\n---\n\n' + String(fb).trim() + completionContract + closingLangNote;
}

/**
 * @param {string} system
 * @param {{ feedbackMode?: string, interviewCompleted?: boolean | string }} opts
 */
/** 每轮回复末尾 JSON 行，供服务端解析 phase/status，与 App 引擎对齐 */
const INTERVIEW_META_OUTPUT = `

---

【输出约定 · 行末 JSON】
全部口语正文结束后**另起一行**，**仅一行**裸 JSON（无 markdown 围栏、无前后说明），示例：
{"phase":"project_deep","status":"ongoing","answerRelevance":"on_topic"}

- **answerRelevance**（必填）：on_topic 切题；off_topic 明显答非所问；边界模糊用 on_topic。
- **phase**：请与当轮 System **【阶段】** 及请求 interviewPhase **保持一致**；枚举 awaiting_self_intro | project_from_intro | project_deep | scenario | practical | closing_question | post_interview。候选人希望跳段时：正文里礼貌说明后**仍留在**当前开放阶段；JSON 里 **phase** 字段也请与当轮【阶段】一致，**避免**仅凭聊天内容自行超前或倒退环节。All languages: mirror only the **【阶段】** line, never infer phase from chat alone.
- **status**：**ongoing** 为常态。**仅当**系统本请求已并入整场收尾打分说明（HTTP 侧 interviewCompleted 为真）且正文将含完整【综合评分】时，再用 **ended** 且 phase 用 **post_interview**。在五段主流程尚未结束时，请**继续**使用 **ongoing**，以便产品与「本场报告」状态对齐；若误用 ended/post_interview，服务端会纠正。
- 正文与 JSON 之间**一个换行**；JSON 为全文最后内容。`;

function appendInterviewMetaJsonInstruction(system) {
  return String(system || '').trim() + INTERVIEW_META_OUTPUT;
}

/** 全局口语正文风格：减少括号夹注，与多份 prompts 中的说明一致 */
const OUTPUT_PROSE_STYLE = `

---

【行文习惯 · 面向候选人的中文正文】
尽量少用括号做补充（含全角「（）」与半角「()」），避免「主句（括号里再解释半句）」堆叠。需要限定、举例或转折时，用**完整短句**和口语化承接，例如「所以」「也就是说」「具体来看」，把因果与层次说顺，像真人对话。术语或专名尽量融入叙述；除代码、类名、API 等必须写法外，避免一串括号套括号。**语气用纯文字即可，无需 emoji、颜文字或符号表情。**`;

function appendOutputProseStyle(system) {
  return String(system || '').trim() + OUTPUT_PROSE_STYLE;
}

const OUTPUT_PROSE_STYLE_EN = `

---

【Prose style · English body】
Use natural spoken English: short sentences, clear cause-and-effect, and light connective phrasing instead of stacking parenthetical asides. Prefer light use of parentheses except for unavoidable technical names or code. **Plain text is enough for tone—skip emoji, emoticons, or decorative symbols** in the interview dialogue. In the conversational part, prefer flowing prose over markdown headings, bullet lists, numbered lists, and code fences—**1–3 bold** phrases are fine for emphasis when helpful.`;

/**
 * @param {'zh'|'en'} lang
 */
function appendInterviewLanguage(system, lang) {
  const l = lang === 'en' ? 'en' : 'zh';
  if (l === 'en') {
    return (
      String(system || '').trim() +
      `

---

【Interview language (mandatory)】
- Conduct the **entire** interview in **English**: questions, follow-ups, acknowledgements, and closing feedback should be natural English. **Keep** the interview dialogue in English even if the base coach prompt or knowledge snippets are Chinese.
- The candidate selected **English**. For every user turn in the block labeled **【Candidate / current input】** (including ASR transcripts), check the language. If the answer is clearly **not** English (e.g. mostly Chinese), give a **brief, polite reminder once** that this session is English-only and ask them to continue in English, then proceed with your next question or follow-up.
- Knowledge base excerpts may be in Chinese; **paraphrase in English** when you speak to the candidate—**aim to** put the substance in your own English rather than reading Chinese paragraphs aloud as interview dialogue.
- In the closing round, the scoring section must still begin with the exact header line **【综合评分】** (keep these characters for compatibility with tooling); bullet text and comments may be in English. All other structural rules from the merged scoring instructions still apply.
- End with the single-line JSON line as specified; JSON keys remain in English.`
    );
  }
  return (
    String(system || '').trim() +
    `

---

【面试语言 · 必须遵守】
- 本场面试全程使用**自然中文**：提问、追问、应答承接与收尾反馈均用中文。
- 候选人选择了**中文**。请关注 **【候选人 / 当前输入】** 中的文本或语音识别转写：若明显**非中文**（例如大段英文或其它语言），请**简短、礼貌地提醒一次**本场为中文面试并请改回中文作答，然后继续你的追问或下一题。
- 知识库片段可能为中文，用中文自然转述与出题即可。
- 收尾打分块仍须以 **【综合评分】** 开头（**请保留**该固定字样），子项说明用中文。
- 行末 JSON 约定不变。`
  );
}

function appendEnglishInterviewStrongReminder(system) {
  return (
    String(system || '').trim() +
    `

---

【Output language — final check】
Instructions above may include Chinese coach text, Chinese knowledge snippets, or bilingual metadata. **Everything you say to the candidate in the interview (questions, follow-ups, bridging phrases, and spoken wrap-up before the scoring block) should stay in fluent English** for both **Java Backend** and **Web Frontend** roles. **Please keep** the interview dialogue in English throughout.`
  );
}

async function finalizeSystemPrompt(system, opts = {}) {
  const lang = opts.interviewLanguage === 'en' ? 'en' : 'zh';
  const done = opts.interviewCompleted === true || opts.interviewCompleted === 'true';
  /** 收尾打分轮若仍附加「总结时反馈」里与逐轮打分冲突的段落，会与并入的 feedback-*.md 冲突，故跳过 */
  let s = done
    ? String(system || '').trim()
    : applyFeedbackModeToSystem(String(system || ''), opts.feedbackMode, lang);
  s = appendInterviewRoleLock(s, opts.roleId, opts.interviewLanguage);
  s = appendInterviewPhase(s, opts.interviewPhase, lang);
  s = await mergeFeedbackScoringPrompt(s, opts.interviewCompleted, opts.roleId, lang);
  s = appendInterviewLanguage(s, lang);
  if (lang === 'en') {
    s = String(s).trim() + OUTPUT_PROSE_STYLE_EN;
    s = appendEnglishInterviewStrongReminder(s);
  } else {
    s = appendOutputProseStyle(s);
  }
  s = appendInterviewMetaJsonInstruction(s);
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
function buildUserContent(system, ragBlock, userMessage, ragIntent = 'follow_up', interviewLanguage) {
  const u = String(userMessage || '').trim();
  const parts = [];
  const intent = ragIntent && RAG_BLOCK_TITLE[ragIntent] ? ragIntent : 'follow_up';
  const lang = interviewLanguage === 'en' ? 'en' : 'zh';
  if (ragBlock) {
    const title =
      lang === 'en'
        ? RAG_BLOCK_TITLE_EN[intent] || RAG_BLOCK_TITLE_EN.follow_up
        : RAG_BLOCK_TITLE[intent] || RAG_BLOCK_TITLE.follow_up;
    const tail = lang === 'en' ? RAG_BLOCK_TAIL_EN[intent] || RAG_BLOCK_TAIL_EN.follow_up : RAG_BLOCK_TAIL[intent] || RAG_BLOCK_TAIL.follow_up;
    parts.push(`${title}\n${ragBlock}\n\n${tail}`);
  }
  const candLabel = lang === 'en' ? '【Candidate / current input】' : '【候选人 / 当前输入】';
  const emptyHint = lang === 'en' ? '（No input yet—open with an appropriate starter for the role.）' : '（无，请根据岗位先出一道开场题）';
  parts.push(`${candLabel}\n` + (u || emptyHint));
  return parts.join('\n\n');
}

/**
 * @param {object[]} hits
 * @param {'zh'|'en'} lang
 */
function formatRagBlockFromHits(hits, lang) {
  const label = lang === 'en' ? 'Snippet' : '片段';
  return (hits || [])
    .map((h, i) => `### ${label} ${i + 1}: ${h.path}\n${h.snippet}`)
    .join('\n\n');
}

async function buildInterviewContext(opts = {}) {
  const roleId = normalizeInterviewRoleId(opts.roleId);
  let system = await loadInterviewCoachSystemPrompt(roleId, opts.promptName || opts.aiId);
  system = await finalizeSystemPrompt(system, { ...opts, roleId });

  const userMessage = String(opts.userMessage || '').trim();
  const ragIntent = inferRagIntent({ ...opts, roleId });
  const ragLimit = Math.min(20, Math.max(1, opts.ragLimit ?? 6));
  const pathPrefix = await resolveInterviewKnowledgePathPrefix(roleId);
  const interviewLanguage = opts.interviewLanguage === 'en' ? 'en' : 'zh';
  let hits = [];
  let ragBlock = '';

  const searchQuery = buildRagRetrievalQuery(userMessage, ragIntent);
  if (searchQuery) {
    const result = await knowledge.searchKnowledge(searchQuery, { limit: ragLimit, pathPrefix, roleId });
    hits = result.hits || [];
    ragBlock = formatRagBlockFromHits(hits, interviewLanguage);
  }

  const userContent = buildUserContent(system, ragBlock, userMessage, ragIntent, interviewLanguage);

  return { system, ragBlock, hits, userContent, ragIntent };
}

/**
 * 多轮对话：system + 历史消息 + 当前用户（仅当前轮次带 RAG）
 * @param {{ userMessage?: string, promptName?: string, aiId?: string, ragLimit?: number, history?: { role: string, content: string }[] }} opts
 */
async function buildInterviewContextWithHistory(opts = {}) {
  const roleId = normalizeInterviewRoleId(opts.roleId);
  let system = await loadInterviewCoachSystemPrompt(roleId, opts.promptName || opts.aiId);
  system = await finalizeSystemPrompt(system, { ...opts, roleId });

  const userMessage = String(opts.userMessage || '').trim();
  const ragIntent = inferRagIntent({ ...opts, roleId });
  const ragLimit = Math.min(20, Math.max(1, opts.ragLimit ?? 6));
  const pathPrefix = await resolveInterviewKnowledgePathPrefix(roleId);
  const history = Array.isArray(opts.history) ? opts.history : [];
  const interviewLanguage = opts.interviewLanguage === 'en' ? 'en' : 'zh';

  let hits = [];
  let ragBlock = '';
  const searchQuery = buildRagRetrievalQuery(userMessage, ragIntent);
  if (searchQuery) {
    const result = await knowledge.searchKnowledge(searchQuery, { limit: ragLimit, pathPrefix, roleId });
    hits = result.hits || [];
    ragBlock = formatRagBlockFromHits(hits, interviewLanguage);
  }

  const userContent = buildUserContent(system, ragBlock, userMessage, ragIntent, interviewLanguage);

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
  resolveInterviewKnowledgePathPrefix,
  normalizeInterviewRoleId,
  inferRagIntent,
  buildRagRetrievalQuery,
};
