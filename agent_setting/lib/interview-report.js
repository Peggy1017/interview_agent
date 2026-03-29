/**
 * 基于整场面试对话与岗位，调用大模型生成多维度评分与改进建议（JSON）。
 */
const llm = require('./llm');

const ROLE_NAMES = {
  java_backend: 'Java 后端工程师',
  web_frontend: 'Web 前端工程师',
};

function buildTranscript(messages) {
  return messages
    .map((t) => {
      const role = t.role === 'user' ? '候选人' : '面试官';
      const body = String(t.content || '').trim();
      return `${role}：${body}`;
    })
    .join('\n');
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

function clampScore(n) {
  const x = Math.round(Number(n));
  if (Number.isNaN(x)) return 0;
  return Math.min(100, Math.max(0, x));
}

function normalizeReport(parsed, roleId) {
  const overallScore = clampScore(parsed.overallScore);
  const overallSummary = String(parsed.overallSummary || '').trim() || '暂无摘要';
  const dims = Array.isArray(parsed.dimensions) ? parsed.dimensions : [];
  const dimensions = dims.slice(0, 8).map((d) => ({
    label: String(d.label || '维度').slice(0, 40),
    score: clampScore(d.score),
    feedback: String(d.feedback || '').trim() || '—',
  }));
  while (dimensions.length < 5) {
    dimensions.push({ label: '综合表现', score: overallScore, feedback: '—' });
  }
  const suggestions = String(parsed.suggestions || '').trim() || '暂无具体建议';
  return {
    overallScore,
    overallSummary,
    dimensions: dimensions.slice(0, 5),
    suggestions,
    roleId: roleId || 'java_backend',
    generatedAt: new Date().toISOString(),
  };
}

/**
 * @param {{ roleId: string, messages: { role: string, content: string }[], existingScore: number | null, weaknesses: string }} opts
 */
async function generateInterviewReportPayload(opts) {
  const roleId = opts.roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
  const roleName = ROLE_NAMES[roleId] || roleId;
  const transcript = buildTranscript(opts.messages || []);
  const truncated = transcript.length > 14000 ? transcript.slice(-14000) : transcript;

  const system = `你是资深技术面试官与人才评估专家。请仅根据给定整场模拟面试对话，结合岗位特点，输出一个 JSON 对象（不要 markdown 代码围栏，不要任何 JSON 以外的文字）。
JSON 结构：
{
  "overallScore": 整数 0-100,
  "overallSummary": "一句话总结候选人本场表现",
  "dimensions": [
    { "label": "维度中文名", "score": 0-100 整数, "feedback": "基于对话证据的简短反馈，1-3 句" }
  ],
  "suggestions": "改进建议，多条用换行符分隔，3-6 条，针对本场表现"
}
排版要求（必遵守）：每个 dimensions[].feedback 若有多句，在字符串内用 \\n 换行，避免一长句；suggestions 中每条建议单独一行（字符串内 \\n），行首可用「- 」或「1. 」；overallSummary 保持一句话即可。
要求：dimensions 必须恰好 5 项；维度名称与打分须贴合「${roleName}」岗位；评分与反馈必须有对话依据，客观公正。`;

  const userParts = [`岗位：${roleName}（roleId=${roleId}）`];
  if (opts.existingScore != null && !Number.isNaN(Number(opts.existingScore))) {
    userParts.push(`可参考的综合分：${opts.existingScore}（须与对话一致，可微调）`);
  }
  if (opts.weaknesses && String(opts.weaknesses).trim()) {
    userParts.push(`已有薄弱项备注：${String(opts.weaknesses).trim()}`);
  }
  userParts.push('', '面试对话：', truncated);
  const user = userParts.join('\n');

  const reportModel = String(process.env.INTERVIEW_REPORT_MODEL || '').trim() || undefined;

  const runOnce = (temp) =>
    llm.chatCompletion({
      model: reportModel || llm.getInterviewChatModel(),
      temperature: temp,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    });

  let parsed;
  try {
    const { text } = await runOnce(0.35);
    parsed = extractJsonObject(text);
  } catch (firstErr) {
    try {
      const { text } = await runOnce(0.2);
      parsed = extractJsonObject(text);
    } catch (e) {
      const msg = firstErr && firstErr.message ? firstErr.message : String(firstErr);
      const err = new Error(msg || '报告生成失败');
      err.cause = e;
      throw err;
    }
  }

  return normalizeReport(parsed, roleId);
}

module.exports = {
  ROLE_NAMES,
  generateInterviewReportPayload,
};
