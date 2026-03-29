import type { ChatMessage, LlmMessage } from '@/lib/chat/types';
import { getRole, type RoleId } from '@/lib/content/roles';
import { getKbChunks } from '@/lib/content/knowledge-base';
import { getQuestionsForRole, type InterviewQuestion, type QuestionType } from '@/lib/content/question-bank';

/** 主问答轮数（不含自我介绍与收尾题）；对应：自我介绍延伸→项目深挖→场景→实战 */
export const MAX_MAIN_ROUNDS = 8;

export type EngineState = {
  roleId: RoleId;
  askedQuestionIds: string[];
  lastQuestionId?: string;
  stage: 'intro' | 'question' | 'follow_up' | 'closing_ask' | 'closing_done';
  round: number;
};

/** 与 AsyncStorage / 后端 interviewPrefs.feedbackMode 一致 */
export type InterviewFeedbackMode = 'per_turn' | 'summary';

export function createInitialEngineState(roleId: RoleId): EngineState {
  return { roleId, askedQuestionIds: [], stage: 'intro', round: 0 };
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
 * 下一题类型与阶段对齐：1-2 自我介绍延伸、3-4 项目深挖、5-6 场景、7-8 实战（偏工程/技术）
 */
export function pickNextQuestion(state: EngineState): InterviewQuestion {
  const all = getQuestionsForRole(state.roleId);
  const remaining = all.filter((q) => !state.askedQuestionIds.includes(q.id));
  if (remaining.length === 0) return all[Math.min(all.length - 1, 0)];
  const nextRound = state.round + 1;
  let desired: QuestionType;
  if (nextRound <= 2) desired = 'project';
  else if (nextRound <= 4) desired = 'project';
  else if (nextRound <= 6) desired = 'scenario';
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
  if (r <= 0) return 'awaiting_self_intro';
  if (r <= 2) return 'project_from_intro';
  if (r <= 4) return 'project_deep';
  if (r <= 6) return 'scenario';
  if (r <= 8) return 'practical';
  return undefined;
}

export function buildSystemPrompt(roleId: RoleId, feedbackMode: InterviewFeedbackMode = 'per_turn') {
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
      ? `- 像真人面试官一样自然对话：中途不要逐条点评、分析或打分；只推进问题与简短承接语。详细反馈留到收尾。\n`
      : `- 每轮结束给 1 句「即时反馈」（指出一个亮点 + 一个改进点），但不要生成完整报告；若两点都写，用换行分成两行，便于阅读。\n`;

  return (
    base +
    feedbackRule +
    `- 主问答约 ${MAX_MAIN_ROUNDS} 轮后进入收尾题；中途不要反复提「最后一道题」。\n\n` +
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
  ];
  return patterns.some((p) => p.test(t));
}

export function buildIntro(roleId: RoleId, feedbackMode: InterviewFeedbackMode = 'per_turn') {
  const role = getRole(roleId);
  if (feedbackMode === 'summary') {
    return (
      `我们开始模拟面试：岗位是「${role.name}」。\n` +
      `我会像真实面试官一样提问与追问；详细点评会在面试尾声再给你。你可以用中文回答。\n` +
      `准备好了吗？先用 1 分钟做一个自我介绍（突出与岗位相关的技术栈、项目与成果指标）。`
    );
  }
  return (
    `我们开始模拟面试：岗位是「${role.name}」。\n` +
    `规则：我会提问→你回答→我会追问并给即时反馈。你可以用中文回答。\n` +
    `准备好了吗？先用 1 分钟做一个自我介绍（突出与岗位相关的技术栈、项目与成果指标）。`
  );
}

export function buildNextAssistantTurn(params: {
  state: EngineState;
  chatHistory: ChatMessage[];
  feedbackMode?: InterviewFeedbackMode;
}): { state: EngineState; assistantText: string; questionId?: string } {
  const { state, chatHistory } = params;
  const feedbackMode = params.feedbackMode ?? 'per_turn';
  const instant = feedbackMode === 'per_turn';

  if (state.stage === 'closing_done') {
    return {
      state,
      assistantText: '本场模拟面试已结束。如需多维度评分与详细建议，请点击下方「本场报告」。',
    };
  }

  const lastUser = [...chatHistory].reverse().find((m) => m.role === 'user')?.content ?? '';

  if (state.stage === 'intro') {
    if (wantsEndInterview(lastUser)) {
      return {
        state: { ...state, stage: 'closing_done' },
        assistantText: instant
          ? '好的，我们按你的意愿结束本场模拟面试。下面给出本场小结与【综合评分】…（以下为兜底文案，实际以模型生成为准）'
          : '好的，我们结束本场模拟面试。下面给出本场小结与【综合评分】…',
      };
    }
    return { state: { ...state, stage: 'question' }, assistantText: buildIntro(state.roleId, feedbackMode) };
  }

  /** 主流程中候选人主动要求结束 → 直接进入收尾评分轮（与是否答完 8 轮无关） */
  if (wantsEndInterview(lastUser)) {
    return {
      state: { ...state, stage: 'closing_done' },
      assistantText: instant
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
      assistantText: instant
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

  /** 主问答 8 轮答完 → 仅在本轮自然说出「最后一道」类表述（intro 已在上方早退） */
  if (state.round >= MAX_MAIN_ROUNDS) {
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
}): LlmMessage[] {
  return [
    { role: 'system', content: buildSystemPrompt(params.roleId, params.feedbackMode ?? 'per_turn') },
    ...params.messages.map((m) => ({ role: m.role, content: m.content })),
  ];
}
