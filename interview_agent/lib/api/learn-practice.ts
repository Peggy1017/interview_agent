import { getApiBaseUrl, getInterviewApiUrl } from '@/constants/api';
import type { RoleId } from '@/lib/content/roles';

function lpUrl(path: string, searchParams?: Record<string, string>): string {
  return getInterviewApiUrl(`learn-practice/${path}`, searchParams) || '';
}

export type LearnPracticeQuestion = { text: string };

/** 与后端岗位练习一致：准确、回答结构、深度、问题拆解、联想、语言流畅、理解力、逻辑 */
export type LearnPracticeDimensionScores = Partial<Record<string, number>>;

export type LearnPracticeRound = {
  question: string;
  answer: string;
  score: number;
  feedback: string;
  /** 8 维齐全时由评分接口返回，便于报告存档 */
  dimensionScores?: LearnPracticeDimensionScores;
};

export async function fetchLearnPracticeQuestions(userId: string, roleId: RoleId): Promise<{ questions: LearnPracticeQuestion[] }> {
  if (!getApiBaseUrl()) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const url = lpUrl('questions');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: userId.trim(), roleId }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || `HTTP ${res.status}`);
  }
  return res.json() as Promise<{ questions: LearnPracticeQuestion[] }>;
}

export async function gradeLearnPracticeAnswer(params: {
  userId: string;
  roleId: RoleId;
  questionIndex: number;
  question: string;
  answer: string;
}): Promise<{ score: number; feedback: string; dimensionScores?: LearnPracticeDimensionScores }> {
  if (!getApiBaseUrl()) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const url = lpUrl('grade');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: params.userId.trim(),
      roleId: params.roleId,
      questionIndex: params.questionIndex,
      question: params.question,
      answer: params.answer,
    }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || `HTTP ${res.status}`);
  }
  return res.json() as Promise<{
    score: number;
    feedback: string;
    dimensionScores?: LearnPracticeDimensionScores;
  }>;
}

export type LearnPracticeSummaryPayload = {
  overallScore: number;
  overallFeedback: string;
  overallSummary?: string;
  overallTechnical?: string;
  overallNonTechnical?: string;
  sessionId?: string;
};

export async function summarizeLearnPractice(params: {
  userId: string;
  roleId: RoleId;
  rounds: LearnPracticeRound[];
}): Promise<LearnPracticeSummaryPayload> {
  if (!getApiBaseUrl()) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const url = lpUrl('summary');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: params.userId.trim(),
      roleId: params.roleId,
      rounds: params.rounds,
    }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || `HTTP ${res.status}`);
  }
  return res.json() as Promise<LearnPracticeSummaryPayload>;
}

export type LearnPracticeHistoryItem = {
  sessionId: string;
  roleId: RoleId;
  overallScore: number;
  completedAt: string | null;
};

export type LearnPracticeHistoryResponse = {
  items: LearnPracticeHistoryItem[];
  total: number;
  page: number;
  pageSize: number;
};

export async function fetchLearnPracticeHistory(params: {
  userId: string;
  page?: number;
  pageSize?: number;
}): Promise<LearnPracticeHistoryResponse> {
  if (!getApiBaseUrl()) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const page = Math.max(1, params.page ?? 1);
  const pageSize = params.pageSize ?? 3;
  const url =
    lpUrl('history', {
      userId: params.userId.trim(),
      page: String(page),
      pageSize: String(pageSize),
    }) || '';
  const res = await fetch(url);
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || `HTTP ${res.status}`);
  }
  return res.json() as Promise<LearnPracticeHistoryResponse>;
}

export type LearnPracticeSessionDetail = {
  sessionId: string;
  userId: string;
  roleId: RoleId;
  overallScore: number;
  overallFeedback: string;
  overallSummary?: string;
  overallTechnical?: string;
  overallNonTechnical?: string;
  rounds: LearnPracticeRound[];
  completedAt: string | null;
};

export async function fetchLearnPracticeSession(params: {
  userId: string;
  sessionId: string;
}): Promise<LearnPracticeSessionDetail> {
  if (!getApiBaseUrl()) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const sid = encodeURIComponent(params.sessionId.trim());
  const url =
    lpUrl(`session/${sid}`, {
      userId: params.userId.trim(),
    }) || '';
  const res = await fetch(url);
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || `HTTP ${res.status}`);
  }
  return res.json() as Promise<LearnPracticeSessionDetail>;
}

/** 重新请求模型生成本场总评正文，并写回服务端；综合分仍为题分算术平均 */
export async function refreshLearnPracticeSessionFeedback(params: {
  userId: string;
  sessionId: string;
}): Promise<LearnPracticeSessionDetail> {
  if (!getApiBaseUrl()) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const userId = params.userId.trim();
  const sessionId = params.sessionId.trim();
  const sid = encodeURIComponent(sessionId);

  const tryPost = async (url: string, body: Record<string, string>) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const raw = await res.text();
    let json: LearnPracticeSessionDetail & { error?: string };
    try {
      json = JSON.parse(raw) as typeof json;
    } catch {
      return { res, raw, json: null as null };
    }
    return { res, raw, json };
  };

  const nestedUrl = lpUrl(`session/${sid}/refresh-feedback`) || '';
  let { res, raw, json } = await tryPost(nestedUrl, { userId });

  if (res.status === 404) {
    const flatUrl = lpUrl('refresh-feedback') || '';
    const second = await tryPost(flatUrl, { userId, sessionId });
    res = second.res;
    raw = second.raw;
    json = second.json;
  }

  if (!json) {
    throw new Error(raw.replace(/\s+/g, ' ').trim().slice(0, 240) || `HTTP ${res.status}`);
  }
  if (!res.ok) {
    throw new Error(json.error || `HTTP ${res.status}`);
  }
  return json as LearnPracticeSessionDetail;
}
