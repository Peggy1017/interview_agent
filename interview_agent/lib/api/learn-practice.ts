import { getApiBaseUrl, getInterviewApiUrl } from '@/constants/api';
import type { RoleId } from '@/lib/content/roles';

function lpUrl(path: string, searchParams?: Record<string, string>): string {
  return getInterviewApiUrl(`learn-practice/${path}`, searchParams) || '';
}

export type LearnPracticeQuestion = { text: string };

export type LearnPracticeRound = {
  question: string;
  answer: string;
  score: number;
  feedback: string;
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
}): Promise<{ score: number; feedback: string }> {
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
  return res.json() as Promise<{ score: number; feedback: string }>;
}

export async function summarizeLearnPractice(params: {
  userId: string;
  roleId: RoleId;
  rounds: LearnPracticeRound[];
}): Promise<{ overallScore: number; overallFeedback: string; sessionId?: string }> {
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
  return res.json() as Promise<{ overallScore: number; overallFeedback: string; sessionId?: string }>;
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
