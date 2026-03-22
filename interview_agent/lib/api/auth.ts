import { getApiBaseUrl } from '@/constants/api';
import type { InterviewPrefs } from '@/lib/auth/session';
import type { RoleId } from '@/lib/content/roles';

export type LoginSuccess = {
  message: string;
  username: string;
  email: string;
  avatar: string | null;
  motto: string | null;
  currentTheme: string;
  targetRoleId: RoleId;
  interviewPrefs: InterviewPrefs;
};

export type RegisterSuccess = {
  message: string;
  username: string;
  email: string;
  avatar: string | null;
  motto: string | null;
  currentTheme: string;
  targetRoleId: RoleId;
  interviewPrefs: InterviewPrefs;
};

function joinUrl(base: string, path: string) {
  return `${base.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function loginWithPassword(username: string, password: string): Promise<LoginSuccess> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('EXPO_PUBLIC_API_BASE_URL 未配置');
  const res = await fetch(joinUrl(base, '/auth/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username.trim(), password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `登录失败 HTTP ${res.status}`);
  }
  return data as LoginSuccess;
}

export async function registerAccount(params: {
  username: string;
  email: string;
  password: string;
  targetRoleId?: RoleId;
  interviewPrefs?: Partial<InterviewPrefs>;
}): Promise<RegisterSuccess> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('EXPO_PUBLIC_API_BASE_URL 未配置');
  const res = await fetch(joinUrl(base, '/auth/register'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: params.username.trim(),
      email: params.email.trim(),
      password: params.password,
      targetRoleId: params.targetRoleId ?? 'java_backend',
      interviewPrefs: params.interviewPrefs,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `注册失败 HTTP ${res.status}`);
  }
  return data as RegisterSuccess;
}

export async function changePasswordRemote(params: {
  username: string;
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('EXPO_PUBLIC_API_BASE_URL 未配置');
  const res = await fetch(joinUrl(base, '/auth/change-password'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: params.username.trim(),
      currentPassword: params.currentPassword,
      newPassword: params.newPassword,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `修改失败 HTTP ${res.status}`);
  }
}
