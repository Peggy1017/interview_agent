import { getApiBaseUrl } from '@/constants/api';
import { fetchGrowthInsight } from '@/lib/api/growth';
import { fetchLearnPlan } from '@/lib/api/learn-plan';
import {
  fetchInterviewConversations,
  fetchInterviewReport,
  pickLatestCompletedConversationForRole,
} from '@/lib/api/interviews';
import { ROLES } from '@/lib/content/roles';
import { saveGrowthSnapshot } from '@/lib/growth-cache';
import { saveLearnSnapshot } from '@/lib/learn-cache';
import { saveReportSnapshot } from '@/lib/report-cache';

const COOLDOWN_MS = 90_000;

let inFlight: Promise<void> | null = null;
let lastUid = '';
let lastEndAt = 0;

/**
 * 登录后或首页后台预取：能力总评、多维度报告、个性化提升。
 * 不阻塞 UI；失败静默忽略。同用户约 90s 内不重复拉取；并发仅保留一轮 in-flight。
 */
export function prefetchInsightCaches(userId: string): void {
  const uid = userId.trim();
  if (!uid) return;
  if (!getApiBaseUrl()) return;
  const now = Date.now();
  if (uid === lastUid && now - lastEndAt < COOLDOWN_MS) return;
  if (inFlight) return;

  inFlight = (async () => {
    try {
      await prefetchInsightCachesInternal(uid);
    } catch {
      /* 预取失败不影响使用 */
    } finally {
      lastUid = uid;
      lastEndAt = Date.now();
      inFlight = null;
    }
  })();
}

async function prefetchInsightCachesInternal(uid: string): Promise<void> {
  const growthTasks = ROLES.map((r) =>
    fetchGrowthInsight(uid, r.id, { refresh: false })
      .then((data) => saveGrowthSnapshot(uid, r.id, data))
      .catch(() => {}),
  );

  const reportTask = fetchInterviewConversations(uid)
    .then(async (list) => {
      await Promise.all(
        ROLES.map(async (r) => {
          const latest = pickLatestCompletedConversationForRole(list, r.id);
          const cid = latest?.id;
          if (!cid) return;
          try {
            const report = await fetchInterviewReport(uid, cid, { refresh: false });
            await saveReportSnapshot(uid, r.id, cid, report);
          } catch {
            /* 无报告或网络错误 */
          }
        }),
      );
    })
    .catch(() => {});

  const learnTask = fetchLearnPlan(uid)
    .then((data) => saveLearnSnapshot(uid, data))
    .catch(() => {});

  await Promise.all([...growthTasks, reportTask, learnTask]);
}
