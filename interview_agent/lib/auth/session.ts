import AsyncStorage from '@react-native-async-storage/async-storage';

import { clearGrowthCachesForUser } from '@/lib/growth-cache';
import { clearLearnCachesForUser } from '@/lib/learn-cache';
import { clearReportCachesForUser } from '@/lib/report-cache';

export const STORAGE_USERNAME = '@interview_agent_username';
export const STORAGE_EMAIL = '@interview_agent_email';
export const STORAGE_TARGET_ROLE = '@interview_agent_target_role';
export const STORAGE_INTERVIEW_PREFS = '@interview_agent_interview_prefs';
export const STORAGE_INTERVIEW_AGENT_PREFS = '@interview_agent_interview_agent_prefs';
export const STORAGE_INTERVIEW_ROLE_PREFS = '@interview_agent_interview_role_prefs';
export const STORAGE_AVATAR_URL = '@interview_agent_avatar_url';
export const STORAGE_MOTTO = '@interview_agent_motto';
export const STORAGE_CURRENT_THEME = '@interview_agent_current_theme';

function safeString(v: unknown, fallback = ''): string {
  if (v == null) return fallback;
  const s = String(v).trim();
  return s.length ? s : fallback;
}

export async function saveUsername(username: string): Promise<void> {
  await AsyncStorage.setItem(STORAGE_USERNAME, safeString(username));
}

export async function getUsername(): Promise<string | null> {
  return AsyncStorage.getItem(STORAGE_USERNAME);
}

export async function saveEmail(email: string | null | undefined): Promise<void> {
  const v = safeString(email, '');
  if (!v) {
    await AsyncStorage.removeItem(STORAGE_EMAIL);
  } else {
    await AsyncStorage.setItem(STORAGE_EMAIL, v);
  }
}

export async function getEmail(): Promise<string | null> {
  return AsyncStorage.getItem(STORAGE_EMAIL);
}

export async function saveTargetRoleId(roleId: string | null | undefined): Promise<void> {
  await AsyncStorage.setItem(STORAGE_TARGET_ROLE, safeString(roleId, 'java_backend'));
}

export async function getTargetRoleId(): Promise<string | null> {
  return AsyncStorage.getItem(STORAGE_TARGET_ROLE);
}

export async function saveAvatarUrl(url: string | null): Promise<void> {
  if (url == null || url === '') {
    await AsyncStorage.removeItem(STORAGE_AVATAR_URL);
  } else {
    await AsyncStorage.setItem(STORAGE_AVATAR_URL, url);
  }
}

export async function getAvatarUrl(): Promise<string | null> {
  return AsyncStorage.getItem(STORAGE_AVATAR_URL);
}

export async function getMotto(): Promise<string | null> {
  return AsyncStorage.getItem(STORAGE_MOTTO);
}

export async function saveMottoLocal(motto: string | null | undefined): Promise<void> {
  const v = safeString(motto, '');
  if (!v) await AsyncStorage.removeItem(STORAGE_MOTTO);
  else await AsyncStorage.setItem(STORAGE_MOTTO, v);
}

export async function getCurrentThemeCached(): Promise<string | null> {
  return AsyncStorage.getItem(STORAGE_CURRENT_THEME);
}

export type InterviewLanguage = 'zh' | 'en';
export type FeedbackMode = 'per_turn' | 'summary';

export type InterviewPrefs = {
  /** 技术问答轮次（与引擎默认 10 对齐，可 5–15） */
  interviewRounds: number;
  interviewLanguage: InterviewLanguage;
  /** 每轮即时反馈 vs 仅在总结时反馈 */
  feedbackMode: FeedbackMode;
};

export type InterviewAgentPrefs = {
  /** 主面试官（aiId），为空则使用默认 interview-coach */
  primaryAiId: string | null;
  /** 副面试官（aiId），用于展示/快速切换；为空表示不设置 */
  secondaryAiId: string | null;
};

export type InterviewRolePrefs = {
  primaryRoleId: string | null;
  secondaryRoleId: string | null;
};

const DEFAULT_PREFS: InterviewPrefs = {
  interviewRounds: 10,
  interviewLanguage: 'zh',
  feedbackMode: 'per_turn',
};

const DEFAULT_AGENT_PREFS: InterviewAgentPrefs = {
  primaryAiId: null,
  secondaryAiId: null,
};

const DEFAULT_ROLE_PREFS: InterviewRolePrefs = {
  primaryRoleId: null,
  secondaryRoleId: null,
};

export async function getInterviewPrefs(): Promise<InterviewPrefs> {
  const raw = await AsyncStorage.getItem(STORAGE_INTERVIEW_PREFS);
  if (!raw) return { ...DEFAULT_PREFS };
  try {
    const o = JSON.parse(raw) as Partial<InterviewPrefs>;
    const rounds =
      typeof o.interviewRounds === 'number' ? Math.min(15, Math.max(5, Math.round(o.interviewRounds))) : DEFAULT_PREFS.interviewRounds;
    return {
      interviewRounds: rounds,
      interviewLanguage: o.interviewLanguage === 'en' ? 'en' : 'zh',
      feedbackMode: o.feedbackMode === 'summary' ? 'summary' : 'per_turn',
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export async function saveInterviewPrefs(p: InterviewPrefs): Promise<void> {
  await AsyncStorage.setItem(STORAGE_INTERVIEW_PREFS, JSON.stringify(p));
}

function normalizeAiId(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return null;
  // keep aligned with prompts.js safeBasename rules (without .md)
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_\-.]{0,80}$/.test(s)) return null;
  return s;
}

export async function getInterviewAgentPrefs(): Promise<InterviewAgentPrefs> {
  const raw = await AsyncStorage.getItem(STORAGE_INTERVIEW_AGENT_PREFS);
  if (!raw) return { ...DEFAULT_AGENT_PREFS };
  try {
    const o = JSON.parse(raw) as Partial<InterviewAgentPrefs>;
    return {
      primaryAiId: normalizeAiId(o.primaryAiId),
      secondaryAiId: normalizeAiId(o.secondaryAiId),
    };
  } catch {
    return { ...DEFAULT_AGENT_PREFS };
  }
}

export async function saveInterviewAgentPrefs(p: InterviewAgentPrefs): Promise<void> {
  const payload: InterviewAgentPrefs = {
    primaryAiId: normalizeAiId(p.primaryAiId),
    secondaryAiId: normalizeAiId(p.secondaryAiId),
  };
  await AsyncStorage.setItem(STORAGE_INTERVIEW_AGENT_PREFS, JSON.stringify(payload));
}

function normalizeRoleId(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return null;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_\-]{0,80}$/.test(s)) return null;
  return s;
}

export async function getInterviewRolePrefs(): Promise<InterviewRolePrefs> {
  const raw = await AsyncStorage.getItem(STORAGE_INTERVIEW_ROLE_PREFS);
  if (!raw) return { ...DEFAULT_ROLE_PREFS };
  try {
    const o = JSON.parse(raw) as Partial<InterviewRolePrefs>;
    return {
      primaryRoleId: normalizeRoleId(o.primaryRoleId),
      secondaryRoleId: normalizeRoleId(o.secondaryRoleId),
    };
  } catch {
    return { ...DEFAULT_ROLE_PREFS };
  }
}

export async function saveInterviewRolePrefs(p: InterviewRolePrefs): Promise<void> {
  const payload: InterviewRolePrefs = {
    primaryRoleId: normalizeRoleId(p.primaryRoleId),
    secondaryRoleId: normalizeRoleId(p.secondaryRoleId),
  };
  await AsyncStorage.setItem(STORAGE_INTERVIEW_ROLE_PREFS, JSON.stringify(payload));
}

/** 将服务端个人资料写入本地缓存（供离线展示与面试页 userId；字段与 MongoDB User 对齐） */
export async function cacheProfileFromServer(profile: {
  username: string | null | undefined;
  email?: string | null;
  targetRoleId?: string | null;
  interviewPrefs: InterviewPrefs;
  interviewAgentPrefs?: InterviewAgentPrefs | null;
  interviewRolePrefs?: InterviewRolePrefs | null;
  avatar?: string | null;
  motto?: string | null;
  currentTheme?: string | null;
}): Promise<void> {
  const username = safeString(profile.username);
  const email = safeString(profile.email, '');
  const targetRoleId = safeString(profile.targetRoleId, 'java_backend');
  /** AsyncStorage 禁止 value 为 undefined/null，必须写字符串 */
  const pairs: [string, string][] = [
    [STORAGE_USERNAME, username],
    [STORAGE_EMAIL, email],
    [STORAGE_TARGET_ROLE, targetRoleId],
    [STORAGE_INTERVIEW_PREFS, JSON.stringify(profile.interviewPrefs ?? DEFAULT_PREFS)],
  ];
  if (profile.interviewAgentPrefs !== undefined) {
    const prefs: InterviewAgentPrefs = profile.interviewAgentPrefs
      ? {
          primaryAiId: normalizeAiId(profile.interviewAgentPrefs.primaryAiId),
          secondaryAiId: normalizeAiId(profile.interviewAgentPrefs.secondaryAiId),
        }
      : { ...DEFAULT_AGENT_PREFS };
    pairs.push([STORAGE_INTERVIEW_AGENT_PREFS, JSON.stringify(prefs)]);
  }
  if (profile.interviewRolePrefs !== undefined) {
    const prefs: InterviewRolePrefs = profile.interviewRolePrefs
      ? {
          primaryRoleId: normalizeRoleId(profile.interviewRolePrefs.primaryRoleId),
          secondaryRoleId: normalizeRoleId(profile.interviewRolePrefs.secondaryRoleId),
        }
      : { ...DEFAULT_ROLE_PREFS };
    pairs.push([STORAGE_INTERVIEW_ROLE_PREFS, JSON.stringify(prefs)]);
  }
  if (profile.motto !== undefined) {
    const motto = safeString(profile.motto, '');
    if (motto) pairs.push([STORAGE_MOTTO, motto]);
    else await AsyncStorage.removeItem(STORAGE_MOTTO);
  }
  if (profile.currentTheme !== undefined) {
    const currentTheme = safeString(profile.currentTheme, '');
    if (currentTheme) pairs.push([STORAGE_CURRENT_THEME, currentTheme]);
    else await AsyncStorage.removeItem(STORAGE_CURRENT_THEME);
  }
  await AsyncStorage.multiSet(pairs);
  if (profile.avatar !== undefined) {
    await saveAvatarUrl(profile.avatar);
  }
}

export async function clearUsername(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_USERNAME);
}

/** 退出登录：清除本地账号、资料缓存、面试偏好与目标岗位；并清理该用户报告/成长/练习缓存 */
export async function logoutLocal(): Promise<void> {
  const u = await AsyncStorage.getItem(STORAGE_USERNAME);
  if (u) {
    await clearReportCachesForUser(u);
    await clearGrowthCachesForUser(u);
    await clearLearnCachesForUser(u);
  }
  await AsyncStorage.multiRemove([
    STORAGE_USERNAME,
    STORAGE_EMAIL,
    STORAGE_AVATAR_URL,
    STORAGE_MOTTO,
    STORAGE_CURRENT_THEME,
    STORAGE_INTERVIEW_PREFS,
    STORAGE_INTERVIEW_AGENT_PREFS,
    STORAGE_INTERVIEW_ROLE_PREFS,
    STORAGE_TARGET_ROLE,
  ]);
}
