import { getApiBaseUrl } from '@/constants/api';
import type { RoleId } from '@/lib/content/roles';

export type GrowthPoint = {
  conversationId: string;
  date: string;
  score: number | null;
};

/** 四固定维度：技术基础 / 项目表达 / 沟通表达 / 语言流畅 */
export type GrowthDimensionRow = {
  dimension: string;
  whyWeak: string;
  improve: string;
  nextPractice: string;
};

export type GrowthInsight = {
  roleId: string;
  roleName: string;
  points: GrowthPoint[];
  /** 近若干场有分数时的算术平均 */
  averageScore: number | null;
  /** 最近一场有综合分的得分（用于右侧「综合分数」展示） */
  latestCompositeScore: number | null;
  /** 总述：含综合趋势（上升/下降等） */
  intro: string;
  /** 针对个人特征的重点提升建议 */
  focusAdvice: string;
  dimensionAnalysis: GrowthDimensionRow[];
};

export async function fetchGrowthInsight(
  userId: string,
  roleId: RoleId,
  opts?: { refresh?: boolean },
): Promise<GrowthInsight> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const q = new URLSearchParams({ userId: userId.trim(), roleId });
  if (opts?.refresh) q.set('refresh', '1');
  const url = `${base.replace(/\/$/, '')}/api/interviews/growth-insight?${q.toString()}`;
  const res = await fetch(url);
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || `HTTP ${res.status}`);
  }
  return res.json() as Promise<GrowthInsight>;
}
