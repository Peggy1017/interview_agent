import { getApiBaseUrl } from '@/constants/api';
import { cacheProfileFromServer, type InterviewAgentPrefs, type InterviewPrefs, type InterviewRolePrefs } from '@/lib/auth/session';
import type { RoleId } from '@/lib/content/roles';

export type ServerUserProfile = {
  username: string;
  email: string;
  avatar: string | null;
  targetRoleId: RoleId;
  interviewPrefs: InterviewPrefs;
  interviewAgentPrefs?: InterviewAgentPrefs | null;
  interviewRolePrefs?: InterviewRolePrefs | null;
  motto: string | null;
  currentTheme: string;
};

function joinUrl(base: string, path: string) {
  return `${base.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function fetchUserProfile(username: string): Promise<ServerUserProfile> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('EXPO_PUBLIC_API_BASE_URL 未配置');
  const url = joinUrl(base, `/api/users/${encodeURIComponent(username)}/profile`);
  const res = await fetch(url);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<ServerUserProfile>;
}

/** 与 `cacheProfileFromServer` 字段对齐 */
export function serverProfileToCacheFields(p: ServerUserProfile) {
  return {
    username: p.username,
    email: p.email,
    targetRoleId: p.targetRoleId,
    interviewPrefs: p.interviewPrefs,
    ...(p.interviewAgentPrefs !== undefined ? { interviewAgentPrefs: p.interviewAgentPrefs } : {}),
    ...(p.interviewRolePrefs !== undefined ? { interviewRolePrefs: p.interviewRolePrefs } : {}),
    avatar: p.avatar,
    motto: p.motto,
    currentTheme: p.currentTheme,
  };
}

/**
 * 登录/注册成功后后台预拉个人资料并写入 AsyncStorage，进入「个人中心」时可秒开。
 * 失败不抛错（个人中心会再请求一次）。
 */
export async function prefetchUserProfile(username: string): Promise<void> {
  const u = username.trim();
  if (!u) return;
  const base = getApiBaseUrl();
  if (!base) return;
  try {
    const p = await fetchUserProfile(u);
    await cacheProfileFromServer(serverProfileToCacheFields(p));
  } catch {
    /* ignore */
  }
}

export type PatchProfileBody = {
  targetRoleId?: RoleId;
  interviewPrefs?: Partial<InterviewPrefs>;
  interviewAgentPrefs?: Partial<InterviewAgentPrefs> | null;
  interviewRolePrefs?: Partial<InterviewRolePrefs> | null;
  email?: string;
  motto?: string | null;
  /** 须为后端主题目录中的 id */
  currentTheme?: string;
  /** data:image/...;base64,... 或 http(s) 图片地址；传 null 清除 */
  avatar?: string | null;
};

/** 通过旧版 PUT 接口修改登录名；成功后返回最新 profile */
export async function renameUsername(currentUsername: string, newUsername: string): Promise<ServerUserProfile> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('EXPO_PUBLIC_API_BASE_URL 未配置');
  const url = joinUrl(base, `/users/${encodeURIComponent(currentUsername)}`);
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newUsername: newUsername.trim() }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return fetchUserProfile(newUsername.trim());
}

export async function patchUserProfile(username: string, body: PatchProfileBody): Promise<ServerUserProfile> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('EXPO_PUBLIC_API_BASE_URL 未配置');
  const url = joinUrl(base, `/api/users/${encodeURIComponent(username)}/profile`);
  const res = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<ServerUserProfile>;
}
