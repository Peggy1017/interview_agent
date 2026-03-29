import AsyncStorage from '@react-native-async-storage/async-storage';

import type { LearnPlanPayload } from '@/lib/api/learn-plan';

const PREFIX = '@learn_plan_snapshot_v3_';

function key(userId: string) {
  return `${PREFIX}${userId.trim()}`;
}

export async function saveLearnSnapshot(userId: string, data: LearnPlanPayload): Promise<void> {
  const uid = userId.trim();
  if (!uid) return;
  await AsyncStorage.setItem(key(uid), JSON.stringify({ data, savedAt: Date.now() }));
}

export async function getLearnSnapshot(userId: string): Promise<LearnPlanPayload | null> {
  const uid = userId.trim();
  if (!uid) return null;
  const raw = await AsyncStorage.getItem(key(uid));
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { data?: LearnPlanPayload };
    return o?.data ?? null;
  } catch {
    return null;
  }
}

export async function clearLearnCachesForUser(userId: string): Promise<void> {
  const uid = userId.trim();
  if (!uid) return;
  await AsyncStorage.removeItem(key(uid));
}
