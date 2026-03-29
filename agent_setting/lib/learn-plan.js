/**
 * 个性化提升：根据用户已完成面试的得分、薄弱项、多维度报告，生成薄弱点与推荐练习题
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

function oneLineSummary(doc) {
  const parts = [];
  const rid = doc.roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  parts.push(`岗位：${ROLE_NAMES[rid] || rid}`);
  const s = scoreOf(doc);
  if (s != null) parts.push(`综合分：${s}`);
  const w = doc.weaknesses && String(doc.weaknesses).trim();
  if (w) parts.push(`薄弱项备注：${w}`);
  const r = doc.interviewReport;
  if (r && typeof r === 'object') {
    if (r.overallSummary) parts.push(`报告摘要：${r.overallSummary}`);
    if (Array.isArray(r.dimensions)) {
      r.dimensions.forEach((d) => {
        if (d && d.label) parts.push(`${d.label}(${d.score})：${(d.feedback || '').slice(0, 200)}`);
      });
    }
    if (r.suggestions) parts.push(`改进建议摘录：${String(r.suggestions).slice(0, 500)}`);
  }
  return parts.join('\n');
}

/** 技术维度（雷达图轴名须与提示词一致） */
const RADAR_TECH_LABELS = ['准确', '深度', '联想', '问题拆解', '回答结构'];
/** 非技术维度 */
const RADAR_SOFT_LABELS = ['语言流畅', '逻辑', '自信', '互动', '理解力'];

function clampScore(n) {
  const x = Math.round(Number(n));
  if (Number.isNaN(x)) return 0;
  return Math.min(100, Math.max(0, x));
}

/**
 * 将模型返回的数组对齐到固定轴名；缺项用已给出分的均值填充，全无则 50。
 * @param {unknown} arr
 * @param {string[]} fixedLabels
 */
function normalizeRadarAxes(arr, fixedLabels) {
  const byLabel = new Map();
  const nums = [];
  if (Array.isArray(arr)) {
    arr.forEach((x) => {
      if (!x || typeof x !== 'object') return;
      const label = String(x.label || '').trim();
      if (!label || !fixedLabels.includes(label)) return;
      const sc = clampScore(x.score);
      byLabel.set(label, sc);
      nums.push(sc);
    });
  }
  const fallback =
    nums.length > 0 ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : 50;
  return fixedLabels.map((label) => ({
    label,
    score: byLabel.has(label) ? byLabel.get(label) : fallback,
  }));
}

function emptyRadarPayload(intro) {
  const z = (labels) => labels.map((label) => ({ label, score: 0 }));
  return {
    intro,
    weakAnalysisSummary: [
      '你目前还没有已完成的模拟面试记录。',
      '请先完成至少一场模拟面试并生成多维度报告。',
      '完成后，系统会综合你多场面试的表现生成薄弱项分析。',
      '该分析在首页固定为五句话，便于快速把握改进方向。',
      '下方的能力雷达与推荐练习也将在有数据后自动展示。',
    ].join(''),
    weakPoints: [],
    practiceItems: [],
    radarDataAvailable: false,
    radarTechnical: z(RADAR_TECH_LABELS),
    radarSoft: z(RADAR_SOFT_LABELS),
  };
}

/**
 * @param {string} userId
 */
async function getLearnPlan(userId) {
  const InterviewConversation = getInterviewConversation();
  const list = await InterviewConversation.find({ userId, completed: true })
    .sort({ completedAt: -1, updatedAt: -1 })
    .limit(40)
    .lean();

  if (list.length === 0) {
    return emptyRadarPayload(
      '暂无已完成面试。完成模拟面试并生成多维度报告后，这里会根据你的表现生成薄弱项分析与针对性练习题。',
    );
  }

  const blocks = list.map((doc, i) => `--- 第 ${i + 1} 场 ---\n${oneLineSummary(doc)}`).join('\n\n');
  const context = `以下为该用户多场已完成面试的摘要（含得分、薄弱项与每场报告维度）。请综合全部场次的表现进行判断，不要只依据单场：\n\n${blocks}`;

  const system = `你是面试辅导专家。根据候选人多场已完成面试的表现摘要，输出 JSON（不要 markdown 围栏，不要 JSON 外文字）。
结构：
{
  "intro": "1-2 句总述，点出当前主要提升方向",
  "weakAnalysisSummary": "专门用于首页第一张卡片的「薄弱项分析」正文：必须恰好五句话（五句完整中文，以。！？结尾计数），综合所有场次的表现，点出主要薄弱方向与改进意义，语气简洁有力",
  "weakPoints": [ { "title": "薄弱点标题（简短）", "detail": "结合上述数据的具体说明与为何重要，2-4 句" } ],
  "practiceItems": [ { "title": "练习题标题", "prompt": "可直接用于自测或口述的完整题目或场景描述，1-3 句" } ],
  "radarTechnical": [
    { "label": "准确", "score": 0-100 整数 },
    { "label": "深度", "score": 0-100 整数 },
    { "label": "联想", "score": 0-100 整数 },
    { "label": "问题拆解", "score": 0-100 整数 },
    { "label": "回答结构", "score": 0-100 整数 }
  ],
  "radarSoft": [
    { "label": "语言流畅", "score": 0-100 整数 },
    { "label": "逻辑", "score": 0-100 整数 },
    { "label": "自信", "score": 0-100 整数 },
    { "label": "互动", "score": 0-100 整数 },
    { "label": "理解力", "score": 0-100 整数 }
  ]
}
要求：
1）weakPoints 至少 3 条、至多 6 条；practiceItems 至少 4 条、至多 8 条；题目须与摘要中的岗位与薄弱项对应。
2）radarTechnical / radarSoft 必须各恰好 5 项，label 必须与上面中文完全一致；score 为 0-100 整数，须综合「全部场次」的整体表现估计，反映候选人在该技术/非技术维度上的稳定水平。
3）weakAnalysisSummary 必须与 weakPoints、雷达分数在结论上自洽；且必须恰好五句话，不得多也不得少。`;

  const reportModel = String(process.env.INTERVIEW_REPORT_MODEL || '').trim() || undefined;

  const run = (temp) =>
    llm.chatCompletion({
      model: reportModel || llm.getInterviewChatModel(),
      temperature: 0.35,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: context },
      ],
    });

  let parsed;
  try {
    const { text } = await run(0.35);
    parsed = extractJsonObject(text);
  } catch (e) {
    const { text } = await run(0.2);
    parsed = extractJsonObject(text);
  }

  const intro = String(parsed.intro || '').trim();
  const weakAnalysisSummary = String(parsed.weakAnalysisSummary || '').trim();
  const weakPoints = Array.isArray(parsed.weakPoints)
    ? parsed.weakPoints
        .map((x) => ({
          title: String(x.title || '').trim().slice(0, 80),
          detail: String(x.detail || '').trim(),
        }))
        .filter((x) => x.title && x.detail)
    : [];

  const practiceItems = Array.isArray(parsed.practiceItems)
    ? parsed.practiceItems
        .map((x) => ({
          title: String(x.title || '').trim().slice(0, 100),
          prompt: String(x.prompt || '').trim(),
        }))
        .filter((x) => x.title && x.prompt)
    : [];

  const radarTechnical = normalizeRadarAxes(parsed.radarTechnical, RADAR_TECH_LABELS);
  const radarSoft = normalizeRadarAxes(parsed.radarSoft, RADAR_SOFT_LABELS);

  return {
    intro: intro || '根据你近期的面试表现，建议从下列薄弱点着手，并完成推荐练习。',
    weakAnalysisSummary:
      weakAnalysisSummary ||
      (weakPoints[0]
        ? `${weakPoints[0].title}：${weakPoints[0].detail.slice(0, 200)}`
        : '请结合下方薄弱点列表查看详细分析。'),
    weakPoints,
    practiceItems,
    radarDataAvailable: true,
    radarTechnical,
    radarSoft,
  };
}

module.exports = {
  getLearnPlan,
  RADAR_TECH_LABELS,
  RADAR_SOFT_LABELS,
};
