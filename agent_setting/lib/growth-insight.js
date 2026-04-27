/**
 * 能力成长曲线：近 4 次已完成面试得分 + 大模型四维度（技术基础/项目表达/沟通表达/语言流畅）+ 重点提升建议
 */
const mongoose = require('mongoose');
const llm = require('./llm');
const promptLoader = require('./prompts');

const ROLE_NAMES = {
  java_backend: 'Java 后端工程师',
  web_frontend: 'Web 前端工程师',
  python_algorithm: 'Python 算法工程师',
};

function getInterviewConversation() {
  return mongoose.model('InterviewConversation');
}

function getUserModel() {
  return mongoose.model('User');
}

function extractJsonObject(text) {
  const s = String(text || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fence ? fence[1] : s;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('模型响应中无有效 JSON');
  }
  return JSON.parse(raw.slice(start, end + 1));
}

function scoreOf(doc) {
  if (typeof doc.score === 'number' && !Number.isNaN(doc.score)) return doc.score;
  const r = doc.interviewReport;
  if (r && typeof r.overallScore === 'number' && !Number.isNaN(r.overallScore)) return r.overallScore;
  return null;
}

function formatShortDate(d) {
  if (!d) return '—';
  try {
    const x = new Date(d);
    const m = String(x.getMonth() + 1).padStart(2, '0');
    const day = String(x.getDate()).padStart(2, '0');
    return `${m}-${day}`;
  } catch {
    return '—';
  }
}

/**
 * @param {string} userId
 * @param {string} roleId java_backend | web_frontend
 */
async function buildPointsAndContext(userId, roleId) {
  const InterviewConversation = getInterviewConversation();
  const rid = String(roleId || '').trim() || 'java_backend';
  const raw = await InterviewConversation.find({
    userId,
    roleId: rid,
    completed: true,
  })
    .sort({ completedAt: -1, updatedAt: -1 })
    .limit(4)
    .lean();

  const chronological = raw.slice().reverse();
  const rich = chronological.map((c) => {
    const when = c.completedAt || c.updatedAt || c.createdAt;
    return {
      conversationId: String(c._id),
      date: formatShortDate(when),
      score: scoreOf(c),
      weaknesses: c.weaknesses && String(c.weaknesses).trim() ? String(c.weaknesses).trim() : null,
      reportSummary: (() => {
        const r = c.interviewReport;
        if (!r || typeof r !== 'object') return null;
        const parts = [];
        if (r.overallSummary) parts.push(`综合：${r.overallSummary}`);
        if (Array.isArray(r.dimensions)) {
          r.dimensions.forEach((d) => {
            if (d && d.label) parts.push(`${d.label}(${d.score})：${d.feedback || ''}`);
          });
        }
        if (r.suggestions) parts.push(`建议摘要：${String(r.suggestions).slice(0, 400)}`);
        return parts.length ? parts.join('\n') : null;
      })(),
    };
  });

  const points = rich.map((p) => ({
    conversationId: p.conversationId,
    date: p.date,
    score: p.score,
  }));

  const numericScores = rich.map((p) => p.score).filter((s) => typeof s === 'number' && !Number.isNaN(s));
  const averageScore =
    numericScores.length > 0
      ? Math.round((numericScores.reduce((a, b) => a + b, 0) / numericScores.length) * 10) / 10
      : null;

  return { roleId: rid, points, averageScore, contextText: buildContextForLlm(rid, rich) };
}

function buildContextForLlm(roleId, points) {
  const name = ROLE_NAMES[roleId] || roleId;
  if (points.length === 0) return `岗位：${name}。暂无已完成面试记录。`;
  const blocks = points.map((p, i) => {
    const lines = [`第 ${i + 1} 场（${p.date}）综合分：${p.score != null ? p.score : '未打分'}`];
    if (p.weaknesses) lines.push(`薄弱项备注：${p.weaknesses}`);
    if (p.reportSummary) lines.push(`报告与维度：${p.reportSummary}`);
    return lines.join('\n');
  });
  return `岗位：${name}。\n以下为时间顺序（由早到晚）至多 4 场已完成面试摘要：\n\n${blocks.join('\n\n---\n\n')}`;
}

const DIMENSION_ORDER = ['技术基础', '项目表达', '沟通表达', '语言流畅'];

/** 去掉模型误写在纯文本里的 ** 加粗标记 */
function stripInlineBoldMarkers(s) {
  return String(s || '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*/g, '')
    .trim();
}

/** 维度内小标题：最多 6 个字（Unicode 码位），超出截断 */
function clampPointSummaryTo6(s) {
  const raw = stripInlineBoldMarkers(s).trim();
  if (!raw) return '说明';
  const chars = Array.from(raw);
  return chars.length <= 6 ? raw : chars.slice(0, 6).join('');
}

/**
 * 统一「能力维度拆分」块：新结构 points[{summary,analysis}]；兼容旧版 whyWeak/improve/nextPractice
 * @returns {{ dimension: string, points: { summary: string, analysis: string }[] }}
 */
function normalizeDimensionBlock(label, raw) {
  const x = raw && typeof raw === 'object' ? raw : {};
  const fromArr = Array.isArray(x.points) ? x.points : [];
  const cleaned = fromArr
    .map((p) => {
      if (!p || typeof p !== 'object') return null;
      const summary = stripInlineBoldMarkers(p.summary || p.title || p.headline || '');
      const analysis = String(p.analysis || p.detail || p.body || '')
        .trim()
        .replace(/\n+/g, ' ');
      if (!summary && !analysis) return null;
      return {
        summary: clampPointSummaryTo6(summary || '说明'),
        analysis: analysis || '—',
      };
    })
    .filter(Boolean);
  if (cleaned.length > 0) {
    return { dimension: label, points: cleaned };
  }
  const legacy = [];
  const w = String(x.whyWeak || x.why_weak || '').trim();
  const im = String(x.improve || '').trim();
  const n = String(x.nextPractice || x.next_practice || '').trim();
  if (w) legacy.push({ summary: '薄弱原因', analysis: w });
  if (im) legacy.push({ summary: '改进方向', analysis: im });
  if (n) legacy.push({ summary: '练习建议', analysis: n });
  if (legacy.length > 0) return { dimension: label, points: legacy };
  return {
    dimension: label,
    points: [{ summary: '暂无依据', analysis: '材料中未明显体现该维度，可继续完成面试以积累反馈。' }],
  };
}

function mapDimensionAnalysisFromRaw(rawDims) {
  const arr = Array.isArray(rawDims) ? rawDims : [];
  return DIMENSION_ORDER.map((label, i) => {
    const x = arr[i] || arr.find((d) => String(d?.dimension || '').trim() === label) || {};
    return normalizeDimensionBlock(label, x);
  });
}

/** 旧版仅含 intro 字符串时的缓存兼容：拆成总结 + 分点 */
function legacyIntroToSummaryAndBullets(intro) {
  const t = String(intro || '').trim();
  if (!t) return { summary: '', analysisBullets: [] };
  const paras = t
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paras.length >= 2) {
    const summary = paras[0];
    const rest = paras.slice(1).join('\n');
    const analysisBullets = rest
      .split(/(?:\n+|。)/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    return { summary, analysisBullets };
  }
  const idx = t.indexOf('\n');
  if (idx > 0) {
    const first = t.slice(0, idx).trim();
    const rest = t.slice(idx + 1).trim();
    if (first.length > 0 && first.length <= 120) {
      const analysisBullets = rest
        .split(/(?:\n+|。)/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      return { summary: first, analysisBullets };
    }
  }
  return { summary: '', analysisBullets: [t] };
}

/** 去掉行首「1.」「2、」等序号，避免与客户端展示的序号重复 */
function stripLeadingOrderPrefix(s) {
  return String(s || '')
    .trim()
    .replace(/^\d+\s*[\.、:：)]\s*/, '');
}

function normalizeAnalysisBullets(raw) {
  if (Array.isArray(raw)) {
    return raw.map((x) => stripLeadingOrderPrefix(x)).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/\n+/)
      .map((s) => stripLeadingOrderPrefix(s.replace(/^\s*[-*•]\s*/, '')))
      .filter(Boolean);
  }
  return [];
}

/** 柱状图下走势句：三选一，由大模型判断；无法解析时按分数做保守回退 */
const SCORE_TREND_CANONICAL = {
  up: '综合得分呈明显上升趋势',
  down: '综合得分呈明显下降趋势',
  vol: '综合得分呈明显波动趋势',
};

/**
 * @param {string} raw
 * @returns {string} 合法三句之一，或空
 */
function normalizeScoreTrendSummary(raw) {
  let s = String(raw || '')
    .trim()
    .replace(/^总结[：:]\s*/i, '')
    .replace(/[。.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  const allowed = [SCORE_TREND_CANONICAL.up, SCORE_TREND_CANONICAL.down, SCORE_TREND_CANONICAL.vol];
  if (allowed.includes(s)) return s;
  // 旧版服务端文案（无「明显」）与宽松匹配
  if (s === '综合得分呈上升趋势' || (s.includes('上升') && !s.includes('下降') && !s.includes('波动')))
    return SCORE_TREND_CANONICAL.up;
  if (s === '综合得分呈下降趋势' || (s.includes('下降') && !s.includes('上升')))
    return SCORE_TREND_CANONICAL.down;
  if (s.includes('波动')) return SCORE_TREND_CANONICAL.vol;
  return '';
}

/**
 * LLM 不可用或返回无效时的回退：时间顺序上的首尾分 + 简单波动（极差/均值）
 */
function fallbackTrendFromPoints(points) {
  const nums = (Array.isArray(points) ? points : [])
    .map((p) => p.score)
    .filter((x) => typeof x === 'number' && !Number.isNaN(x));
  if (nums.length === 0) return '';
  if (nums.length === 1) return SCORE_TREND_CANONICAL.vol;
  const first = nums[0];
  const last = nums[nums.length - 1];
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const spread = max - min;
  if (spread >= 12 && nums.length >= 3) return SCORE_TREND_CANONICAL.vol;
  if (spread >= 8 && Math.abs(last - first) < spread * 0.5) return SCORE_TREND_CANONICAL.vol;
  if (last > first) return SCORE_TREND_CANONICAL.up;
  if (last < first) return SCORE_TREND_CANONICAL.down;
  return SCORE_TREND_CANONICAL.vol;
}

async function generateDimensionInsight(roleId, contextText, points) {
  const name = ROLE_NAMES[roleId] || roleId;
  // prompts: summary/growth-insight (+ per-role growth-insight if present)
  let systemHead = '';
  try {
    systemHead = await promptLoader.getPromptText('summary/growth-insight');
  } catch {
    systemHead = '';
  }
  let systemRole = '';
  try {
    if (roleId === 'java_backend') systemRole = await promptLoader.getPromptText('java/growth-insight');
    else if (roleId === 'web_frontend') systemRole = await promptLoader.getPromptText('web/growth-insight');
    else if (roleId === 'python_algorithm') systemRole = await promptLoader.getPromptText('python/growth-insight');
    else systemRole = await promptLoader.getPromptText(`roles/${roleId}/growth-insight`);
  } catch {
    systemRole = '';
  }

  const system = `${String(systemHead || '').trim()}\n\n---\n\n${String(systemRole || '').trim()}\n\n---\n\n你是面试辅导专家。根据用户在该岗位下近若干场模拟面试的综合分、备注薄弱点与报告维度反馈，输出「能力成长」分析（**仅输出**合法 JSON：不使用 markdown 代码围栏，不在 JSON 前后加说明文字）。

【柱状图下走势句】须结合各场综合分（时间由早到晚）判断整体形态，**仅输出下面三句中的恰好一句**，整句一字不差、无句号、无换行：
- ${SCORE_TREND_CANONICAL.up}
- ${SCORE_TREND_CANONICAL.down}
- ${SCORE_TREND_CANONICAL.vol}
判断要点：明显一路走高选上升；明显一路走低选下降；起伏大、忽高忽低或基本持平选波动。只有一场有分时选波动。

【能力维度拆分 · 行文】适用于 dimensionAnalysis 内全部 points[].summary、points[].analysis；**重点提升建议**见下 focusAdvice 专条。Java / Web 岗位同一口径。
- **points[].summary（小标题）**：**不超过 6 个汉字**（或等价长度），像便签上的词组，例如「缓存用得少」「项目说不清」；**尽量不用**书名号、序号或括号。
- **points[].analysis（说明）**：**1～2 句**，像熟人微信里打字：自然、好懂，有语气但不啰嗦。多用「你这边」「可以先」「说白了」「我注意到」这类口语，把**具体现象 + 为啥要紧 + 可以怎么做**说清楚。**优先**口语化表达；**尽量少用**「综上所述」「从维度来看」「须加强」「该候选人」等报告腔套话；技术词只在必要时点到为止，**避免**堆大词唬人。
- **尽量不用括号**夹半句；用短句拆开来写。JSON 字符串里**无需** markdown 加粗。

【重点提升建议 focusAdvice】
- 输出 **3～5 条**，在**一个字符串**里用换行符 \\n 分隔，**每条独占一行**（**尽量**不要整段粘成一大块）。
- 口吻同上：像朋友给建议，短、实在、好执行；**开头尽量直接说可做的事**，少用「综上所述」「鉴于此」等报告式起句。
- 每条以**可做的事**为主，可以说一句为什么，**篇幅尽量短**，像清单不像论文。

JSON 结构：
{
  "scoreTrendSummary": "${SCORE_TREND_CANONICAL.up}",
  "dimensionAnalysis": [
    {
      "dimension": "技术基础",
      "points": [
        { "summary": "最多六字", "analysis": "口语化一两句，结合材料。" },
        { "summary": "小标题二", "analysis": "像人说话。" },
        { "summary": "小标题三", "analysis": "具体可执行。" }
      ]
    },
    {
      "dimension": "项目表达",
      "points": [
        { "summary": "短标题一", "analysis": "一句分析。" },
        { "summary": "短标题二", "analysis": "一句分析。" },
        { "summary": "短标题三", "analysis": "一句分析。" }
      ]
    },
    {
      "dimension": "沟通表达",
      "points": [
        { "summary": "短标题一", "analysis": "一句分析。" },
        { "summary": "短标题二", "analysis": "一句分析。" },
        { "summary": "短标题三", "analysis": "一句分析。" }
      ]
    },
    {
      "dimension": "语言流畅",
      "points": [
        { "summary": "短标题一", "analysis": "一句分析。" },
        { "summary": "短标题二", "analysis": "一句分析。" },
        { "summary": "短标题三", "analysis": "一句分析。" }
      ]
    }
  ],
  "focusAdvice": "第一条建议写一行\\n第二条一行\\n第三条一行"
}

硬性要求：
- **scoreTrendSummary** 必须是上述三句之一，与 **dimensionAnalysis**、**focusAdvice** 同一 JSON 内输出；**无需**另写 summary、analysis 等其它顶层走势字段。
- dimensionAnalysis 必须恰好 4 项，且 dimension 依次严格为：「技术基础」「项目表达」「沟通表达」「语言流畅」（顺序不可改）。
- **每一项必须含 points 数组，且恰好 3 个对象**；每个对象仅含 **summary** 与 **analysis** 两个字符串字段（指**维度内**分点，与顶层 JSON 的 summary 字段无关）。
- **points[].summary**：**最多 6 个字**的极简小标题（见上「能力维度拆分」）。
- **points[].analysis**：**1～2 句**，口语、自然、具体；**单句内尽量不换行**；两句之间可用一个空格或中文句号分隔在同一字符串里。
- 三个分点分工：其一偏**现象与原因（口语）**；其二偏**怎么改**；其三偏**下次面试或平时怎么练**，须与材料自洽。材料不足时仍写满 3 点，用保守口语并点明数据有限。
- 若输入数据极少，仍基于常识给出四维度占位式建议；**scoreTrendSummary** 仍须三选一（数据少时倾向选波动句）。
- 岗位上下文：${name}。`;

  const user = contextText;

  const reportModel = String(process.env.INTERVIEW_REPORT_MODEL || '').trim() || undefined;
  const { text } = await llm.chatCompletion({
    model: reportModel || llm.getInterviewChatModel(),
    temperature: 0.42,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  });

  let parsed;
  try {
    parsed = extractJsonObject(text);
  } catch {
    const { text: t2 } = await llm.chatCompletion({
      model: reportModel || llm.getInterviewChatModel(),
      temperature: 0.2,
      messages: [
        { role: 'system', content: system + '\n\n务必只输出合法 JSON。' },
        { role: 'user', content: user },
      ],
    });
    parsed = extractJsonObject(t2);
  }

  const focusAdvice = String(parsed.focusAdvice || '').trim();
  const dimensionAnalysis = mapDimensionAnalysisFromRaw(parsed.dimensionAnalysis);

  let summary = normalizeScoreTrendSummary(parsed.scoreTrendSummary);
  if (!summary) summary = fallbackTrendFromPoints(points);

  return { summary, analysisBullets: [], focusAdvice, dimensionAnalysis };
}

function latestCompositeScore(points) {
  for (let i = points.length - 1; i >= 0; i--) {
    const s = points[i].score;
    if (typeof s === 'number' && !Number.isNaN(s)) return s;
  }
  return null;
}

/**
 * @param {{ userId: string, roleId: string, refresh?: boolean }} opts
 */
async function getGrowthInsight(opts) {
  const userId = String(opts.userId || '').trim();
  const roleId = String(opts.roleId || '').trim() || 'java_backend';
  const refresh =
    opts.refresh === true || opts.refresh === '1' || String(opts.refresh || '').toLowerCase() === 'true';
  const { points, averageScore, contextText } = await buildPointsAndContext(userId, roleId);

  let summary = '';
  let analysisBullets = [];
  let focusAdvice = '';
  let dimensionAnalysis = [];

  if (points.length === 0) {
    summary = '';
    analysisBullets = [];
    focusAdvice = '';
    dimensionAnalysis = [];
  } else {
    let useCache = false;
    let cachedSummaryRaw = '';
    if (!refresh) {
      try {
        const u = await getUserModel().findOne({ username: userId }).select('growthInsightLlmByRole').lean();
        const slot = u && u.growthInsightLlmByRole && u.growthInsightLlmByRole[roleId];
        const hasDims = Array.isArray(slot?.dimensionAnalysis) && slot.dimensionAnalysis.length > 0;
        const hasTrend =
          String(slot?.summary || '').trim() ||
          normalizeAnalysisBullets(slot?.analysisBullets).length > 0 ||
          String(slot?.intro || '').trim();
        if (slot && (hasTrend || hasDims || String(slot.focusAdvice || '').trim())) {
          cachedSummaryRaw = String(slot.summary || '').trim();
          focusAdvice = String(slot.focusAdvice || '').trim();
          dimensionAnalysis = hasDims ? mapDimensionAnalysisFromRaw(slot.dimensionAnalysis) : [];
          useCache = true;
        }
      } catch (e) {
        console.error('[growth-insight] read cache', e);
      }
    }

    if (!useCache) {
      try {
        const gen = await generateDimensionInsight(roleId, contextText, points);
        summary = gen.summary || fallbackTrendFromPoints(points);
        focusAdvice = gen.focusAdvice || '';
        dimensionAnalysis = gen.dimensionAnalysis || [];
        analysisBullets = [];
        try {
          await getUserModel().updateOne(
            { username: userId },
            {
              $set: {
                [`growthInsightLlmByRole.${roleId}`]: {
                  summary,
                  analysisBullets: [],
                  focusAdvice,
                  dimensionAnalysis,
                  updatedAt: new Date(),
                },
              },
            },
          );
        } catch (e) {
          console.error('[growth-insight] save cache', e);
        }
      } catch (e) {
        console.error('[growth-insight]', e);
        analysisBullets = [];
        focusAdvice = '';
        dimensionAnalysis = [];
        summary = fallbackTrendFromPoints(points);
      }
    } else {
      summary = normalizeScoreTrendSummary(cachedSummaryRaw) || fallbackTrendFromPoints(points);
      analysisBullets = [];
    }
  }

  return {
    roleId,
    roleName: ROLE_NAMES[roleId] || roleId,
    points,
    averageScore,
    latestCompositeScore: latestCompositeScore(points),
    summary,
    analysisBullets,
    focusAdvice,
    dimensionAnalysis,
  };
}

module.exports = {
  getGrowthInsight,
  ROLE_NAMES,
};
