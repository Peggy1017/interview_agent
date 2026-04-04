import type { ChatMessage, LlmMessage } from '@/lib/chat/types';
import { getRole, type RoleId } from '@/lib/content/roles';
import { getKbChunks } from '@/lib/content/knowledge-base';
import { getQuestionsForRole, type InterviewQuestion, type QuestionType } from '@/lib/content/question-bank';

/** 与个人中心默认「面试轮次」一致；实际以 `EngineState.mainRoundLimit` 为准（5–15） */
export const DEFAULT_MAIN_ROUND_LIMIT = 10;

export type EngineState = {
  roleId: RoleId;
  askedQuestionIds: string[];
  lastQuestionId?: string;
  stage: 'intro' | 'question' | 'follow_up' | 'closing_ask' | 'closing_done';
  round: number;
  /** 主问答上限轮数，与 interviewPrefs.interviewRounds 一致（5–15） */
  mainRoundLimit: number;
};

/** 与 AsyncStorage / 后端 interviewPrefs.feedbackMode 一致 */
export type InterviewFeedbackMode = 'per_turn' | 'summary';

/** 与 AsyncStorage / 后端 interviewPrefs.interviewLanguage 一致 */
export type InterviewLanguage = 'zh' | 'en';

export function clampMainRoundLimit(n: number): number {
  const x = Math.round(Number(n));
  if (Number.isNaN(x)) return DEFAULT_MAIN_ROUND_LIMIT;
  return Math.min(15, Math.max(5, x));
}

/**
 * 主问答共 lim 轮；映射到后四段（②项目延伸 ③项目深挖 ④场景 ⑤实战），**每段至少 1 轮**（需 lim≥4；与个人中心 clamp 最小 5 一致）。
 * 多于 4 的余数按序轮询摊到前几段，使分配尽量均匀。
 */
function mainRoundPhaseBounds(limit: number) {
  const lim = clampMainRoundLimit(limit);
  const k = 4;
  const base = Math.floor(lim / k);
  let rem = lim % k;
  const counts = [base, base, base, base];
  let i = 0;
  while (rem > 0) {
    counts[i % k] += 1;
    rem -= 1;
    i += 1;
  }
  const b1 = counts[0];
  const b2 = b1 + counts[1];
  const b3 = b2 + counts[2];
  return { lim, b1, b2, b3 };
}

export function createInitialEngineState(roleId: RoleId, mainRoundLimit?: number): EngineState {
  const L = clampMainRoundLimit(mainRoundLimit ?? DEFAULT_MAIN_ROUND_LIMIT);
  return { roleId, askedQuestionIds: [], stage: 'intro', round: 0, mainRoundLimit: L };
}

function containsKeyword(text: string, kw: string) {
  return text.toLowerCase().includes(kw.toLowerCase());
}

function matchFollowUp(q: InterviewQuestion, userAnswer: string) {
  for (const f of q.followUps) {
    if (f.triggerKeywords.some((k) => containsKeyword(userAnswer, k))) return f.question;
  }
  return null;
}

/**
 * 下一题类型与阶段对齐：延伸/深挖段用 project 题库，场景段用 scenario，实战段用 tech（与五段流程 ②③④⑤ 对应；①自我介绍在 intro 阶段）
 */
export function pickNextQuestion(state: EngineState): InterviewQuestion {
  const all = getQuestionsForRole(state.roleId);
  const remaining = all.filter((q) => !state.askedQuestionIds.includes(q.id));
  if (remaining.length === 0) return all[Math.min(all.length - 1, 0)];
  const nextRound = state.round + 1;
  const { b1, b2, b3 } = mainRoundPhaseBounds(state.mainRoundLimit);
  let desired: QuestionType;
  if (nextRound <= b1) desired = 'project';
  else if (nextRound <= b2) desired = 'project';
  else if (nextRound <= b3) desired = 'scenario';
  else desired = 'tech';
  return remaining.find((q) => q.type === desired) ?? remaining[0];
}

/**
 * 传给后端，用于在 system 中追加阶段说明（与 prompts 中的流程一致）
 */
export function getInterviewPhaseForApi(state: EngineState): string | undefined {
  if (state.stage === 'closing_done') return 'post_interview';
  if (state.stage === 'closing_ask') return 'closing_question';
  if (state.stage === 'intro') return 'awaiting_self_intro';
  const r = state.round;
  const { lim, b1, b2, b3 } = mainRoundPhaseBounds(state.mainRoundLimit);
  if (r <= 0) return 'awaiting_self_intro';
  if (r <= b1) return 'project_from_intro';
  if (r <= b2) return 'project_deep';
  if (r <= b3) return 'scenario';
  if (r <= lim) return 'practical';
  return undefined;
}

export function buildSystemPrompt(
  roleId: RoleId,
  feedbackMode: InterviewFeedbackMode = 'per_turn',
  mainRoundLimit: number = DEFAULT_MAIN_ROUND_LIMIT,
) {
  const L = clampMainRoundLimit(mainRoundLimit);
  const role = getRole(roleId);
  const kb = getKbChunks(roleId)
    .slice(0, 6)
    .map((c) => `- ${c.title}: ${c.content}`)
    .join('\n');

  const base =
    `你是一名严谨但友好的 AI 面试官，正在面试“${role.name}”。\n\n` +
    `面试目标：模拟真实面试流程，控制节奏，优先考察：${role.evaluationFocus.join('、')}。\n` +
    `岗位核心技术栈：${role.coreStacks.join('、')}。\n\n` +
    `你的规则：\n` +
    `- 一次只问一个问题。\n` +
    `- 追问必须基于候选人的回答；若回答空泛，先要求补充细节（背景/职责/指标/难点/取舍）。\n`;

  const feedbackRule =
    feedbackMode === 'summary'
      ? `- 像真人面试官一样自然对话：中途以推进问题与简短承接为主，不写逐条点评、技术分析或打分；详细反馈留到收尾。\n`
      : `- 每轮结束给 1 句「即时反馈」（指出一个亮点 + 一个改进点），控制在单轮小结尺度、不写完整报告；若两点都写，用换行分成两行，便于阅读。\n`;

  return (
    base +
    feedbackRule +
    `- 主问答约 ${L} 轮后进入收尾题；「最后一道题」仅在收尾阶段点明即可，中途无需反复提及。\n\n` +
    `可参考知识库（用于 RAG）：\n${kb}\n`
  );
}

/** 候选人明确表示要结束本场面试（与轮次无关；命中后 App 进入收尾评分轮并请求报告） */
export function wantsEndInterview(userText: string): boolean {
  const t = String(userText || '').trim();
  if (t.length < 2) return false;
  if (/不想结束|不要结束|别结束|暂不结束|先别结束|继续面试|接着问/.test(t)) return false;
  const patterns = [
    /结束面试/,
    /结束模拟面试/,
    /结束本场/,
    /终止面试/,
    /就到这里/,
    /到此为止/,
    /可以结束了/,
    /^结束$/,
    /先结束/,
    /不想(?:继续)?答/,
    /不想面了/,
    /不(?:想|要)面了/,
    /今天就到这儿/,
    /今天先到这/,
    /end (the )?interview/i,
    /end (the )?mock/i,
    /let'?s (wrap|stop|finish)/i,
    /^that'?s all$/i,
    /^stop$/i,
    /we can stop (here|now)/i,
  ];
  return patterns.some((p) => p.test(t));
}

export function buildIntro(
  roleId: RoleId,
  feedbackMode: InterviewFeedbackMode = 'per_turn',
  lang: InterviewLanguage = 'zh',
) {
  const role = getRole(roleId);
  const roleEn = roleId === 'web_frontend' ? 'Web Frontend Engineer' : 'Java Backend Engineer';
  const uploadHintEn =
    'You can also tap **+** at the bottom right to upload a PDF or Word file with your self-introduction or résumé text; I will read the extracted content and continue from there.';
  const uploadHintZh =
    '你也可以点击输入栏右下角的 **+**，上传 PDF 或 Word 版自我介绍或简历，系统会提取正文供我参考并继续提问。';

  if (lang === 'en') {
    if (feedbackMode === 'summary') {
      return (
        `Let's start the mock interview for **${roleEn}**.\n` +
        `I'll ask and follow up like a real interviewer; detailed feedback comes at the end. Please answer in **English**.\n` +
        `Ready? Give a one-minute self-introduction focusing on your stack, projects, and measurable outcomes for this role.\n` +
        uploadHintEn
      );
    }
    return (
      `Let's start the mock interview for **${roleEn}**.\n` +
      `Flow: I ask → you answer → I follow up with brief feedback each round. Please answer in **English**.\n` +
      `Ready? Give a one-minute self-introduction focusing on your stack, projects, and measurable outcomes for this role.\n` +
      uploadHintEn
    );
  }
  if (feedbackMode === 'summary') {
    return (
      `我们开始模拟面试：岗位是「${role.name}」。\n` +
      `我会像真实面试官一样提问与追问；详细点评会在面试尾声再给你。你可以用中文回答。\n` +
      `准备好了吗？先用 1 分钟做一个自我介绍，突出与岗位相关的技术栈、项目与成果指标。\n` +
      uploadHintZh
    );
  }
  return (
    `我们开始模拟面试：岗位是「${role.name}」。\n` +
    `规则：我会提问→你回答→我会追问并给即时反馈。你可以用中文回答。\n` +
    `准备好了吗？先用 1 分钟做一个自我介绍，突出与岗位相关的技术栈、项目与成果指标。\n` +
    uploadHintZh
  );
}

export function buildNextAssistantTurn(params: {
  state: EngineState;
  chatHistory: ChatMessage[];
  feedbackMode?: InterviewFeedbackMode;
  interviewLanguage?: InterviewLanguage;
}): { state: EngineState; assistantText: string; questionId?: string } {
  const { state, chatHistory } = params;
  const feedbackMode = params.feedbackMode ?? 'per_turn';
  const lang = params.interviewLanguage === 'en' ? 'en' : 'zh';
  const instant = feedbackMode === 'per_turn';

  if (state.stage === 'closing_done') {
    return {
      state,
      assistantText:
        lang === 'en'
          ? 'This mock interview has ended. For a multi-dimensional score and suggestions, open **Interview report** below.'
          : '本场模拟面试已结束。如需多维度评分与详细建议，请点击下方「本场报告」。',
    };
  }

  const lastUser = [...chatHistory].reverse().find((m) => m.role === 'user')?.content ?? '';

  if (state.stage === 'intro') {
    if (wantsEndInterview(lastUser)) {
      return {
        state: { ...state, stage: 'closing_done' },
        assistantText:
          lang === 'en'
            ? instant
              ? 'Understood—we will end here. Below is a short wrap-up and 【综合评分】… (placeholder; the model will replace this.)'
              : 'Understood—we will end here. Below is a short wrap-up and 【综合评分】…'
            : instant
              ? '好的，我们按你的意愿结束本场模拟面试。下面给出本场小结与【综合评分】…（以下为兜底文案，实际以模型生成为准）'
              : '好的，我们结束本场模拟面试。下面给出本场小结与【综合评分】…',
      };
    }
    return {
      state: { ...state, stage: 'question' },
      assistantText: buildIntro(state.roleId, feedbackMode, lang),
    };
  }

  /** 主流程中候选人主动要求结束 → 直接进入收尾评分轮（与是否答完 8 轮无关） */
  if (wantsEndInterview(lastUser)) {
    return {
      state: { ...state, stage: 'closing_done' },
      assistantText:
        lang === 'en'
          ? instant
            ? 'Got it—ending the mock interview. Here is a short wrap-up and 【综合评分】… (placeholder; the model will replace this.)'
            : 'Got it—ending the mock interview. Here is a short wrap-up and 【综合评分】…'
          : instant
            ? '收到，我们结束本场模拟面试。下面给你本场小结与【综合评分】…（以下为兜底文案，实际以模型生成为准）'
            : '收到，我们结束本场模拟面试。下面给你本场小结与【综合评分】…',
    };
  }

  const lastQ = state.lastQuestionId
    ? getQuestionsForRole(state.roleId).find((q) => q.id === state.lastQuestionId)
    : undefined;

  /** 候选人已答完收尾题 → 本轮为「先反应 + 综合评分」（由后端并入 feedback-*.md） */
  if (state.stage === 'closing_ask' && lastUser) {
    return {
      state: { ...state, stage: 'closing_done' },
      assistantText:
        lang === 'en'
          ? instant
            ? "Thanks. I'll respond to your points briefly… (placeholder)\n\nThen I'll share the wrap-up and scoring."
            : "Thanks. I'll respond briefly to what you said… (placeholder)"
          : instant
            ? '收到。我先直接回应你刚才说的几点…（以下为兜底文案，实际以模型生成为准）\n\n然后我会给你本场的小结与评分。'
            : '谢谢，我先回应一下你刚才说的…（以下为兜底文案，实际以模型生成为准）',
    };
  }

  if (lastQ && lastUser) {
    const fu = matchFollowUp(lastQ, lastUser);
    if (fu) {
      return {
        state: { ...state, stage: 'follow_up' },
        assistantText: instant
          ? `${fu}\n\n即时反馈：亮点是你提到了关键点；改进是请尽量量化（指标/边界/权衡）。`
          : fu,
        questionId: lastQ.id,
      };
    }
  }

  /** 主问答达到个人中心设定轮数后进入收尾题（intro 已在上方早退） */
  if (state.round >= state.mainRoundLimit) {
    if (lang === 'en') {
      const q =
        "We've covered a lot—last question: name one technical growth win and one miss from the past year, and why?";
      return {
        state: { ...state, stage: 'closing_ask' },
        assistantText: instant
          ? `${q}\n\nQuick feedback: reflection helps; ground it in concrete actions and outcomes, not vague adjectives.`
          : q,
      };
    }
    return {
      state: { ...state, stage: 'closing_ask' },
      assistantText: instant
        ? '前面聊得挺细的，我这边基本有数了。还有最后一道题：如果让你给自己过去一年的技术成长各举一个满意和不满意的点，你会选什么？为什么？\n\n即时反馈：能自省会加分；尽量落到具体行为与结果，而不是空泛形容词。'
        : '前面聊得挺细的，我这边基本有数了。还有最后一道题：如果让你给自己过去一年的技术成长各举一个满意和不满意的点，你会选什么？为什么？',
    };
  }

  const next = pickNextQuestion(state);
  const nextState: EngineState = {
    ...state,
    stage: 'question',
    askedQuestionIds: [...state.askedQuestionIds, next.id],
    lastQuestionId: next.id,
    round: state.round + 1,
  };

  return {
    state: nextState,
    assistantText: instant
      ? `问题（${next.type}）：${next.question}\n\n即时反馈：我会关注你的结构化表达与关键细节（背景/动作/结果/指标）。`
      : `问题（${next.type}）：${next.question}`,
    questionId: next.id,
  };
}

export function toLlmMessagesForInterview(params: {
  roleId: RoleId;
  messages: ChatMessage[];
  feedbackMode?: InterviewFeedbackMode;
  mainRoundLimit?: number;
}): LlmMessage[] {
  return [
    {
      role: 'system',
      content: buildSystemPrompt(
        params.roleId,
        params.feedbackMode ?? 'per_turn',
        params.mainRoundLimit ?? DEFAULT_MAIN_ROUND_LIMIT,
      ),
    },
    ...params.messages.map((m) => ({ role: m.role, content: m.content })),
  ];
}
