import { getApiBaseUrl } from '@/constants/api';
import type { InterviewPrefs } from '@/lib/auth/session';
import type { RoleId } from '@/lib/content/roles';

export type ServerUserProfile = {
  username: string;
  email: string;
  avatar: string | null;
  targetRoleId: RoleId;
  interviewPrefs: InterviewPrefs;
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

export type PatchProfileBody = {
  targetRoleId?: RoleId;
  interviewPrefs?: Partial<InterviewPrefs>;
  email?: string;
  motto?: string | null;
  /** 须为后端主题目录中的 id */
  currentTheme?: string;
  /** data:image/...;base64,... 或 http(s) 图片地址；传 null 清除 */
  avatar?: string | null;
};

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
