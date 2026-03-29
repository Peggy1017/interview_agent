import AsyncStorage from '@react-native-async-storage/async-storage';

import type { InterviewReportPayload } from '@/lib/api/interviews';
import type { RoleId } from '@/lib/content/roles';

const PREFIX = '@interview_report_snapshot_v1_';

function key(userId: string, roleId: RoleId) {
  return `${PREFIX}${userId.trim()}_${roleId}`;
}

export type CachedReportSnapshot = {
  conversationId: string;
  report: InterviewReportPayload;
  savedAt: number;
};

/**
 * 本地缓存：登录用户在某岗位下「非刷新」加载成功的报告；换设备无效。
 * 退出登录时应 clearReportCachesForUser。
 */
export async function saveReportSnapshot(
  userId: string,
  roleId: RoleId,
  conversationId: string,
  report: InterviewReportPayload,
): Promise<void> {
  const uid = userId.trim();
  if (!uid) return;
  const snap: CachedReportSnapshot = {
    conversationId,
    report,
    savedAt: Date.now(),
  };
  await AsyncStorage.setItem(key(uid, roleId), JSON.stringify(snap));
}

export async function getReportSnapshot(userId: string, roleId: RoleId): Promise<CachedReportSnapshot | null> {
  const uid = userId.trim();
  if (!uid) return null;
  const raw = await AsyncStorage.getItem(key(uid, roleId));
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as CachedReportSnapshot;
    if (!o?.conversationId || !o?.report) return null;
    return o;
  } catch {
    return null;
  }
}

export async function clearReportCachesForUser(userId: string): Promise<void> {
  const uid = userId.trim();
  if (!uid) return;
  await AsyncStorage.multiRemove([key(uid, 'java_backend'), key(uid, 'web_frontend')]);
}
