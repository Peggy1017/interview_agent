import AsyncStorage from '@react-native-async-storage/async-storage';

import type { GrowthInsight } from '@/lib/api/growth';
import type { RoleId } from '@/lib/content/roles';

/** v2：走势句改为三选一「明显上升/下降/波动」，与 analysisBullets 柱状图分点解耦 */
const PREFIX = '@growth_insight_snapshot_v2_';

function key(userId: string, roleId: RoleId) {
  return `${PREFIX}${userId.trim()}_${roleId}`;
}

/**
 * 本地快照：非刷新加载成功后的成长曲线数据；退出登录时清除。
 */
export async function saveGrowthSnapshot(userId: string, roleId: RoleId, data: GrowthInsight): Promise<void> {
  const uid = userId.trim();
  if (!uid) return;
  await AsyncStorage.setItem(
    key(uid, roleId),
    JSON.stringify({ data, savedAt: Date.now() }),
  );
}

export async function getGrowthSnapshot(userId: string, roleId: RoleId): Promise<GrowthInsight | null> {
  const uid = userId.trim();
  if (!uid) return null;
  const raw = await AsyncStorage.getItem(key(uid, roleId));
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { data?: GrowthInsight };
    return o?.data ?? null;
  } catch {
    return null;
  }
}

export async function clearGrowthCachesForUser(userId: string): Promise<void> {
  const uid = userId.trim();
  if (!uid) return;
  await AsyncStorage.multiRemove([key(uid, 'java_backend'), key(uid, 'web_frontend')]);
}
