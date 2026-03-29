/**
 * 能力成长曲线：近 5 次已完成面试得分 + 大模型四维度（技术基础/项目表达/沟通表达/语言流畅）+ 重点提升建议
 */
const mongoose = require('mongoose');
const llm = require('./llm');

const ROLE_NAMES = {
  java_backend: 'Java 后端工程师',
  web_frontend: 'Web 前端工程师',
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
  const rid = roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  const raw = await InterviewConversation.find({
    userId,
    roleId: rid,
    completed: true,
  })
    .sort({ completedAt: -1, updatedAt: -1 })
    .limit(5)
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
  return `岗位：${name}。\n以下为时间顺序（由早到晚）至多 5 场已完成面试摘要：\n\n${blocks.join('\n\n---\n\n')}`;
}

const DIMENSION_ORDER = ['技术基础', '项目表达', '沟通表达', '语言流畅'];

async function generateDimensionInsight(roleId, contextText) {
  const name = ROLE_NAMES[roleId] || roleId;
  const system = `你是面试辅导专家。根据用户在该岗位下近若干场模拟面试的综合分、备注薄弱点与报告维度反馈，输出「能力成长」分析（仅 JSON，不要 markdown 围栏，不要 JSON 外文字）。

JSON 结构：
{
  "intro": "2-4 句：概括综合得分走势（须明确是上升、下降、波动或数据不足）；并简要说明整体画像。",
  "dimensionAnalysis": [
    {
      "dimension": "技术基础",
      "whyWeak": "结合材料说明该维度为何相对薄弱或不足（无则写「材料中未明显体现」）。",
      "improve": "可操作的改进方向，2-3 句。",
      "nextPractice": "下次模拟面试/自主训练如何针对性练习（具体、可执行，1-3 句）。"
    },
    { "dimension": "项目表达", "whyWeak": "…", "improve": "…", "nextPractice": "…" },
    { "dimension": "沟通表达", "whyWeak": "…", "improve": "…", "nextPractice": "…" },
    { "dimension": "语言流畅", "whyWeak": "…", "improve": "…", "nextPractice": "…" }
  ],
  "focusAdvice": "重点提升建议：针对该用户个人特征与上述四维度，给出 3-5 句可执行建议（可含优先级）。"
}

硬性要求：
- dimensionAnalysis 必须恰好 4 项，且 dimension 字段依次严格为：「技术基础」「项目表达」「沟通表达」「语言流畅」（顺序不可改）。
- 每项必须含 whyWeak、improve、nextPractice 三个字符串字段。
- 若输入数据极少，仍基于常识给出四维度占位式建议，并在 intro 中说明数据不足。
- 岗位上下文：${name}。`;

  const user = contextText;

  const reportModel = String(process.env.INTERVIEW_REPORT_MODEL || '').trim() || undefined;
  const { text } = await llm.chatCompletion({
    model: reportModel || llm.getInterviewChatModel(),
    temperature: 0.35,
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

  const intro = String(parsed.intro || '').trim();
  const focusAdvice = String(parsed.focusAdvice || '').trim();
  const rawDims = Array.isArray(parsed.dimensionAnalysis) ? parsed.dimensionAnalysis : [];
  const dimensionAnalysis = DIMENSION_ORDER.map((label, i) => {
    const x = rawDims[i] || rawDims.find((d) => String(d?.dimension || '').trim() === label) || {};
    return {
      dimension: label,
      whyWeak: String(x.whyWeak || x.why_weak || '').trim(),
      improve: String(x.improve || '').trim(),
      nextPractice: String(x.nextPractice || x.next_practice || '').trim(),
    };
  });

  return { intro, focusAdvice, dimensionAnalysis };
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
  const roleId = opts.roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  const refresh =
    opts.refresh === true || opts.refresh === '1' || String(opts.refresh || '').toLowerCase() === 'true';
  const { points, averageScore, contextText } = await buildPointsAndContext(userId, roleId);

  let intro = '';
  let focusAdvice = '';
  let dimensionAnalysis = [];

  if (points.length === 0) {
    intro =
      '暂无该岗位下已完成的面试记录，完成模拟面试并生成报告后，这里会展示综合得分走势与能力维度拆分。';
  } else {
    let useCache = false;
    if (!refresh) {
      try {
        const u = await getUserModel().findOne({ username: userId }).select('growthInsightLlmByRole').lean();
        const slot = u && u.growthInsightLlmByRole && u.growthInsightLlmByRole[roleId];
        const hasDims = Array.isArray(slot?.dimensionAnalysis) && slot.dimensionAnalysis.length > 0;
        if (slot && (String(slot.intro || '').trim() || hasDims || String(slot.focusAdvice || '').trim())) {
          intro = String(slot.intro || '').trim();
          focusAdvice = String(slot.focusAdvice || '').trim();
          dimensionAnalysis = hasDims ? slot.dimensionAnalysis : [];
          useCache = true;
        }
      } catch (e) {
        console.error('[growth-insight] read cache', e);
      }
    }

    if (!useCache) {
      try {
        const gen = await generateDimensionInsight(roleId, contextText);
        intro = gen.intro || '';
        focusAdvice = gen.focusAdvice || '';
        dimensionAnalysis = gen.dimensionAnalysis || [];
        try {
          await getUserModel().updateOne(
            { username: userId },
            {
              $set: {
                [`growthInsightLlmByRole.${roleId}`]: {
                  intro,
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
        intro = '暂时无法生成能力维度分析，请稍后重试。';
        focusAdvice = '';
        dimensionAnalysis = [];
      }
    }
  }

  return {
    roleId,
    roleName: ROLE_NAMES[roleId] || roleId,
    points,
    averageScore,
    latestCompositeScore: latestCompositeScore(points),
    intro,
    focusAdvice,
    dimensionAnalysis,
  };
}

module.exports = {
  getGrowthInsight,
  ROLE_NAMES,
};
