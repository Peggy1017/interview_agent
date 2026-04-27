/**
 * 个性化提升：根据用户已完成面试的得分、薄弱项、多维度报告，生成薄弱点与推荐练习题
 */
const mongoose = require('mongoose');
const llm = require('./llm');

const ROLE_NAMES = {
  java_backend: 'Java 后端工程师',
  web_frontend: 'Web 前端工程师',
  python_algorithm: 'Python 算法工程师',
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
  const rid =
    doc.roleId === 'web_frontend'
      ? 'web_frontend'
      : doc.roleId === 'python_algorithm'
        ? 'python_algorithm'
        : 'java_backend';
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
      '总结：当前尚无已完成模拟面试记录，无法从真实答题数据推断能力结构。',
      '1. 请先完成至少一场模拟面试并生成多维度报告。',
      '2. 系统将综合多场表现在能力雷达与分点薄弱说明中呈现。',
      '3. 有数据后可结合推荐练习逐项巩固并在新面试中验证改进。',
    ].join('\n'),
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
  const context = `以下为该用户多场已完成面试的摘要（含得分、薄弱项与每场报告维度）。请综合**全部场次**判断，单场仅作线索之一：\n\n${blocks}`;

  const system = `你是面试辅导专家。根据候选人多场已完成面试的表现摘要，输出 JSON（**仅输出**合法 JSON：不使用 markdown 代码围栏，不在 JSON 前后加说明文字）。
结构：
{
  "intro": "1-2 句总述，点出当前主要提升方向",
  "weakAnalysisSummary": "「薄弱点分析」弹窗正文（多行纯文本）。第一行必须以「总结：」开头，冒号后为**恰好一句**中文概括多场面试整体结论（该行内不换行、不拆成多句）。换行后按点分析：每条单独一行，以「1.」「2.」「3.」…开头，至少 3 条、至多 6 条；与 weakPoints 各条一一对应或紧密呼应，说明现象、依据（可点名雷达偏低维度）与为何重要；语气专业、具体，与雷达分数自洽。",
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
3）weakAnalysisSummary 必须含首行「总结：」+ 一句，且其后至少有「1.」「2.」「3.」三行分点，至多再到「6.」；分点数量与 weakPoints 条数尽量一致；必须与 weakPoints、雷达分数在结论上自洽。
4）各文本字段少用「（）」「()」做夹注，用完整短句与逻辑承接讲清楚；避免括号套括号。`;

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
      (weakPoints.length >= 1
        ? (() => {
            const head = `总结：综合多场面试表现，建议优先关注${weakPoints[0].title}等相关能力，并与雷达偏低维度对照改进。`;
            const pts = weakPoints.slice(0, 6).map((w, i) => {
              const d = w.detail.length > 220 ? `${w.detail.slice(0, 220)}…` : w.detail;
              return `${i + 1}. ${w.title}：${d}`;
            });
            while (pts.length < 3) {
              pts.push(`${pts.length + 1}. 请结合下方推荐练习巩固，并在后续面试中验证改进效果。`);
            }
            return [head, ...pts].join('\n');
          })()
        : [
            '总结：暂无法从现有数据归纳薄弱点。',
            '1. 请完成至少一场模拟面试并生成多维度报告。',
            '2. 有数据后将自动输出分点分析与雷达估计。',
            '3. 可在此页查看推荐练习与历史记录。',
          ].join('\n')),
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
