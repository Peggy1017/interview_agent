import { getApiBaseUrl } from '@/constants/api';
import type { RoleId } from '@/lib/content/roles';

export type GrowthPoint = {
  conversationId: string;
  date: string;
  score: number | null;
};

/** 单维度下一条：短标题（≤6 字）+ 分析（界面小标题加粗） */
export type GrowthDimensionPoint = {
  summary: string;
  analysis: string;
};

/** 四固定维度：技术基础 / 项目表达 / 沟通表达 / 语言流畅 */
export type GrowthDimensionRow = {
  dimension: string;
  points: GrowthDimensionPoint[];
};

export type GrowthInsight = {
  roleId: string;
  roleName: string;
  points: GrowthPoint[];
  /** 最近 4 场（或更少）有分数时的算术平均 */
  averageScore: number | null;
  /** 最近一场有综合分的得分（用于右侧「综合分数」展示） */
  latestCompositeScore: number | null;
  /** 柱状图下走势：大模型三选一——「综合得分呈明显上升趋势 / 明显下降趋势 / 明显波动趋势」；无效时服务端按分数回退 */
  summary: string;
  /** 已弃用：柱状图下不再展示分点，接口恒为空数组（兼容旧客户端字段） */
  analysisBullets: string[];
  /** @deprecated 旧版接口字段；仅本地缓存可能残留，前端会降级展示 */
  intro?: string;
  /** 针对个人特征的重点提升建议 */
  focusAdvice: string;
  dimensionAnalysis: GrowthDimensionRow[];
};

function clampGrowthPointSummary6(s: string): string {
  const raw = s.trim();
  if (!raw) return '';
  const chars = Array.from(raw);
  return chars.length <= 6 ? raw : chars.slice(0, 6).join('');
}

function normalizeGrowthDimensionPoint(p: unknown): GrowthDimensionPoint | null {
  if (!p || typeof p !== 'object') return null;
  const o = p as Record<string, unknown>;
  let summary = String(o.summary ?? o.title ?? o.headline ?? '').trim();
  let analysis = String(o.analysis ?? o.detail ?? o.body ?? '')
    .trim()
    .replace(/\n+/g, ' ');
  summary = summary.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*/g, '').trim();
  if (!summary && !analysis) return null;
  const sum = clampGrowthPointSummary6(summary || '说明');
  return { summary: sum || '说明', analysis: analysis || '—' };
}

/** 兼容服务端新 points 结构或旧版 whyWeak / improve / nextPractice */
export function normalizeGrowthDimensionRow(r: unknown): GrowthDimensionRow {
  const o = r && typeof r === 'object' ? (r as Record<string, unknown>) : {};
  const dimension = String(o.dimension ?? '');
  if (Array.isArray(o.points)) {
    const points = o.points.map(normalizeGrowthDimensionPoint).filter(Boolean) as GrowthDimensionPoint[];
    if (points.length > 0) return { dimension, points };
  }
  const points: GrowthDimensionPoint[] = [];
  const w = String(o.whyWeak ?? o.why_weak ?? '').trim();
  const im = String(o.improve ?? '').trim();
  const n = String(o.nextPractice ?? o.next_practice ?? '').trim();
  if (w) points.push({ summary: '薄弱原因', analysis: w });
  if (im) points.push({ summary: '改进方向', analysis: im });
  if (n) points.push({ summary: '练习建议', analysis: n });
  if (points.length === 0) {
    points.push({ summary: '暂无依据', analysis: '材料不足，可继续完成面试以积累反馈。' });
  }
  return { dimension, points };
}

/** 本地快照或旧缓存可能仍为 whyWeak 结构，统一为 points */
export function normalizeGrowthInsightData(data: GrowthInsight): GrowthInsight {
  return {
    ...data,
    dimensionAnalysis: Array.isArray(data.dimensionAnalysis)
      ? data.dimensionAnalysis.map((row) => normalizeGrowthDimensionRow(row))
      : [],
  };
}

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
  const raw = (await res.json()) as Partial<GrowthInsight> & { intro?: string };
  const summary = String(raw.summary ?? '').trim();
  const analysisBullets = Array.isArray(raw.analysisBullets)
    ? raw.analysisBullets.map((x) => String(x ?? '').trim()).filter(Boolean)
    : [];
  return {
    roleId: String(raw.roleId ?? ''),
    roleName: String(raw.roleName ?? ''),
    points: Array.isArray(raw.points) ? raw.points : [],
    averageScore: raw.averageScore ?? null,
    latestCompositeScore: raw.latestCompositeScore ?? null,
    summary,
    analysisBullets,
    intro: raw.intro,
    focusAdvice: String(raw.focusAdvice ?? ''),
    dimensionAnalysis: Array.isArray(raw.dimensionAnalysis)
      ? raw.dimensionAnalysis.map((row) => normalizeGrowthDimensionRow(row))
      : [],
  };
}
