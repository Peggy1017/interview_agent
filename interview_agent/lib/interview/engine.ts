import type { ChatMessage, LlmMessage } from '@/lib/chat/types';
import { getRole, type RoleId } from '@/lib/content/roles';
import { getKbChunks } from '@/lib/content/knowledge-base';
import { getQuestionsForRole, type InterviewQuestion } from '@/lib/content/question-bank';

export type EngineState = {
  roleId: RoleId;
  askedQuestionIds: string[];
  lastQuestionId?: string;
  stage: 'intro' | 'question' | 'follow_up' | 'wrap_up';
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

export function pickNextQuestion(state: EngineState): InterviewQuestion {
  const all = getQuestionsForRole(state.roleId);
  const remaining = all.filter((q) => !state.askedQuestionIds.includes(q.id));
  if (remaining.length === 0) return all[Math.min(all.length - 1, 0)];
  // Simple pacing: tech -> project -> scenario -> behavior repeating.
  const order = ['tech', 'project', 'scenario', 'behavior'] as const;
  const desired = order[state.round % order.length];
  return remaining.find((q) => q.type === desired) ?? remaining[0];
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
    `- 追问必须基于候选人的回答关键词（若回答空泛，先要求补充细节：背景/职责/指标/难点/取舍）。\n`;

  const feedbackRule =
    feedbackMode === 'summary'
      ? `- 像真人面试官一样自然对话：中途不要逐条点评、分析或打分；只推进问题与简短承接语。详细反馈留到收尾。\n`
      : `- 每轮结束给 1 句“即时反馈”（指出一个亮点 + 一个改进点），但不要生成完整报告。\n`;

  return (
    base +
    feedbackRule +
    `- 控制总时长：约 8~12 轮问答后收尾。\n\n` +
    `可参考知识库（用于 RAG）：\n${kb}\n`
  );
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

  if (state.stage === 'intro') {
    return { state: { ...state, stage: 'question' }, assistantText: buildIntro(state.roleId, feedbackMode) };
  }

  const lastUser = [...chatHistory].reverse().find((m) => m.role === 'user')?.content ?? '';
  const lastQ = state.lastQuestionId ? getQuestionsForRole(state.roleId).find((q) => q.id === state.lastQuestionId) : undefined;

  // Follow-up if keywords matched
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

  // Wrap up after enough rounds
  if (state.round >= 10) {
    return {
      state: { ...state, stage: 'wrap_up' },
      assistantText: instant
        ? '今天的模拟面试先到这里。最后一个问题：你觉得自己最需要提升的 1-2 个能力点是什么？你打算怎么做？\n\n即时反馈：亮点是你能自我反思；改进是把计划拆成可执行的里程碑。'
        : '今天的模拟面试先到这里。最后一个问题：你觉得自己最需要提升的 1-2 个能力点是什么？你打算怎么做？',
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

