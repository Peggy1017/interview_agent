import { getApiBaseUrl, getInterviewApiUrl } from '@/constants/api';

export type LearnWeakPoint = {
  title: string;
  detail: string;
};

export type LearnPracticeItem = {
  title: string;
  prompt: string;
};

/** 与后端固定轴名一致 */
export type LearnRadarAxis = {
  label: string;
  score: number;
};

export type LearnPlanPayload = {
  intro: string;
  /** 大模型生成的「薄弱点分析」弹窗正文：首行「总结：」+ 一句概括，换行后 1.2.3… 分点（至少 3 点） */
  weakAnalysisSummary?: string;
  weakPoints: LearnWeakPoint[];
  practiceItems: LearnPracticeItem[];
  /** 是否有足够面试数据支撑雷达（无完成面试时为 false） */
  radarDataAvailable?: boolean;
  /** 技术向五维：准确 / 深度 / 联想 / 问题拆解 / 回答结构 */
  radarTechnical?: LearnRadarAxis[];
  /** 非技术五维：语言流畅 / 逻辑 / 自信 / 互动 / 理解力 */
  radarSoft?: LearnRadarAxis[];
};

function learnPlanHttpError(res: Response, bodyText: string, url: string): string {
  const t = bodyText.trim();
  if (res.status === 404 || /cannot get/i.test(t)) {
    return [
      '无法访问个性化提升接口（404）。请确认：',
      '① 已在项目根目录启动 agent_setting（node index.js 或 npm run dev），并保存代码后重启进程；',
      '② interview_agent/.env 中 EXPO_PUBLIC_API_BASE_URL 指向该后端根地址（如 http://127.0.0.1:3000），',
      '不要用 Expo / Metro 的端口；修改 .env 后需重启 Expo。',
      `请求：${url}`,
    ].join('\n');
  }
  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      const j = JSON.parse(t) as { error?: string };
      if (j?.error) return j.error;
    } catch {
      /* ignore */
    }
  }
  return t || `HTTP ${res.status}`;
}

export async function fetchLearnPlan(userId: string): Promise<LearnPlanPayload> {
  if (!getApiBaseUrl()) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const url = getInterviewApiUrl('learn-plan', { userId: userId.trim() });
  if (!url) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const res = await fetch(url);
  if (!res.ok) {
    const bodyText = await res.text();
    throw new Error(learnPlanHttpError(res, bodyText, url));
  }
  return res.json() as Promise<LearnPlanPayload>;
}
