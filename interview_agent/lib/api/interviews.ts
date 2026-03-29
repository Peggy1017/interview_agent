import { getApiBaseUrl } from '@/constants/api';
import type { RoleId } from '@/lib/content/roles';

export type ServerConversation = {
  id: string;
  userId: string;
  aiId: string;
  roleId: string;
  title: string;
  completed?: boolean;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
  /** 综合分 0–100，未完成或未打分时可能为空 */
  score?: number | null;
  /** 薄弱项简述，未完成或暂无分析时可能为空 */
  weaknesses?: string | null;
};

export type ServerMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
};

export async function fetchInterviewConversations(userId: string): Promise<ServerConversation[]> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const url = `${base}/api/interviews/conversations?userId=${encodeURIComponent(userId)}`;
  const res = await fetch(url);
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || `HTTP ${res.status}`);
  }
  const json = (await res.json()) as { conversations?: ServerConversation[] };
  return json.conversations ?? [];
}

/**
 * 目标岗位下已完成会话中，按完成/更新时间最近一场的综合分（0–100）。
 * 依赖接口返回的 score（含由面试报告 overallScore 合并后的值）。
 */
export function latestCompletedScoreForRole(list: ServerConversation[], roleId: RoleId): number | null {
  const rid = roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  const rows = list.filter(
    (c) => c.completed === true && (c.roleId === rid || (!c.roleId && rid === 'java_backend')),
  );
  if (rows.length === 0) return null;
  rows.sort((a, b) => {
    const ta = Date.parse(a.completedAt || a.updatedAt || a.createdAt) || 0;
    const tb = Date.parse(b.completedAt || b.updatedAt || b.createdAt) || 0;
    return tb - ta;
  });
  for (const c of rows) {
    const s = c.score;
    if (typeof s === 'number' && !Number.isNaN(s)) return s;
  }
  return null;
}

const DEFAULT_RECENT_AVG_COUNT = 3;

/**
 * 目标岗位下，按「最近结束」时间倒序取至多 `count` 场已完成面试，对其综合分求算术平均（0–100）。
 * 仅统计有有效 `score` 的场次；若该批场次中没有任何有效分则返回 null。
 * 依赖接口返回的 score（含由面试报告 overallScore 合并后的值）。
 */
export function averageRecentCompletedScoresForRole(
  list: ServerConversation[],
  roleId: RoleId,
  count: number = DEFAULT_RECENT_AVG_COUNT,
): number | null {
  const rid = roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  const n = Math.max(1, Math.min(20, Math.floor(count) || DEFAULT_RECENT_AVG_COUNT));
  const rows = list.filter(
    (c) => c.completed === true && (c.roleId === rid || (!c.roleId && rid === 'java_backend')),
  );
  if (rows.length === 0) return null;
  rows.sort((a, b) => {
    const ta = Date.parse(a.completedAt || a.updatedAt || a.createdAt) || 0;
    const tb = Date.parse(b.completedAt || b.updatedAt || b.createdAt) || 0;
    return tb - ta;
  });
  const lastN = rows.slice(0, n);
  const scores = lastN
    .map((c) => c.score)
    .filter((s): s is number => typeof s === 'number' && !Number.isNaN(s));
  if (scores.length === 0) return null;
  const sum = scores.reduce((a, b) => a + b, 0);
  return sum / scores.length;
}

/** 指定岗位下未完成会话中，按更新时间取最近一条 */
export function pickLatestUnfinishedConversationForRole(
  list: ServerConversation[],
  roleId: string,
): ServerConversation | null {
  const rows = list.filter((c) => c.roleId === roleId && c.completed !== true);
  if (rows.length === 0) return null;
  rows.sort((a, b) => {
    const ta = Date.parse(a.updatedAt || a.createdAt) || 0;
    const tb = Date.parse(b.updatedAt || b.createdAt) || 0;
    return tb - ta;
  });
  return rows[0] ?? null;
}

/**
 * 进入面试路由参数：若该岗位存在未结束会话则带上 conversationId 以恢复上下文。
 * 无 API 或拉取失败时仅返回 roleId，与原先新开面试一致。
 */
export async function getInterviewResumeParams(
  userId: string,
  roleId: string,
): Promise<{ roleId: string; conversationId?: string }> {
  const base = getApiBaseUrl();
  if (!base || !userId.trim()) {
    return { roleId };
  }
  try {
    const list = await fetchInterviewConversations(userId.trim());
    const c = pickLatestUnfinishedConversationForRole(list, roleId);
    if (c) return { roleId, conversationId: c.id };
  } catch {
    /* 离线或接口错误：新开会话 */
  }
  return { roleId };
}

export async function fetchInterviewMessages(
  userId: string,
  conversationId: string,
): Promise<{ messages: ServerMessage[]; roleId?: string; aiId?: string }> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const url = `${base}/api/interviews/conversations/${encodeURIComponent(conversationId)}/messages?userId=${encodeURIComponent(userId)}`;
  const res = await fetch(url);
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || `HTTP ${res.status}`);
  }
  return res.json() as Promise<{ messages: ServerMessage[]; roleId?: string; aiId?: string }>;
}

export type InterviewDimensionRow = {
  label: string;
  score: number;
  feedback: string;
};

export type InterviewReportPayload = {
  conversationId: string;
  roleId: string;
  roleName: string;
  completed: boolean;
  overallScore: number;
  overallSummary: string;
  dimensions: InterviewDimensionRow[];
  suggestions: string;
  generatedAt: string | null;
};

/** 已完成会话中按完成/更新时间最近的一条 */
export function pickLatestCompletedConversation(list: ServerConversation[]): ServerConversation | null {
  const rows = list.filter((c) => c.completed === true);
  if (rows.length === 0) return null;
  rows.sort((a, b) => {
    const ta = Date.parse(a.completedAt || a.updatedAt || a.createdAt) || 0;
    const tb = Date.parse(b.completedAt || b.updatedAt || b.createdAt) || 0;
    return tb - ta;
  });
  return rows[0] ?? null;
}

/** 指定岗位下已完成会话中，按完成/更新时间最近的一条 */
export function pickLatestCompletedConversationForRole(
  list: ServerConversation[],
  roleId: string,
): ServerConversation | null {
  const rid = roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  const rows = list.filter((c) => c.completed === true && (c.roleId === rid || (!c.roleId && rid === 'java_backend')));
  if (rows.length === 0) return null;
  rows.sort((a, b) => {
    const ta = Date.parse(a.completedAt || a.updatedAt || a.createdAt) || 0;
    const tb = Date.parse(b.completedAt || b.updatedAt || b.createdAt) || 0;
    return tb - ta;
  });
  return rows[0] ?? null;
}

/** 指定岗位下已完成面试场数 */
export function countCompletedConversationsForRole(list: ServerConversation[], roleId: string): number {
  const rid = roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  return list.filter((c) => c.completed === true && (c.roleId === rid || (!c.roleId && rid === 'java_backend'))).length;
}

export async function fetchInterviewReport(
  userId: string,
  conversationId: string,
  opts?: { refresh?: boolean },
): Promise<InterviewReportPayload> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const q = new URLSearchParams({ userId: userId.trim() });
  if (opts?.refresh) q.set('refresh', '1');
  const url = `${base}/api/interviews/conversations/${encodeURIComponent(conversationId)}/report?${q.toString()}`;
  const res = await fetch(url);
  if (!res.ok) {
    let errBody: { error?: string; code?: string } = {};
    try {
      errBody = (await res.json()) as { error?: string; code?: string };
    } catch {
      /* ignore */
    }
    const err = new Error(errBody.error || `HTTP ${res.status}`);
    (err as Error & { code?: string }).code = errBody.code;
    throw err;
  }
  return res.json() as Promise<InterviewReportPayload>;
}
