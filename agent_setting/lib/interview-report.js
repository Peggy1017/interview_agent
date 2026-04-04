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

  const system = `你是资深技术面试官与人才评估专家。请仅根据给定整场模拟面试对话，结合岗位特点，输出一个 JSON 对象。
输出约束：响应体必须**仅为**该 JSON，不要使用 markdown 代码围栏，不要在 JSON 前后增加任何说明文字。

JSON 结构：
{
  "overallScore": 整数 0-100,
  "overallSummary": "一句话总结候选人本场表现",
  "dimensions": [
    { "label": "维度中文名", "score": 0-100 整数, "feedback": "基于对话证据的简短反馈，1-3 句" }
  ],
  "suggestions": "改进建议：一个字符串内用换行组织，格式见下文「suggestions 排版」"
}

【dimensions 每条 feedback 的行文】Java 与 Web 岗位通用：
- 不要用全角「（）」或半角「()」把半句解释挂在主句后面，也不要写成「主句，（再说明）」。
- 先写你从对话里观察到的现象或表现，再依次说明依据和结论：多用「因为」「所以」「具体来看」「原因在于」「因此」等承接，让读者能顺着一句话读到下一句话，像当面点评，而不是关键词堆砌。
- 需要多句时在字符串内用 \\n 换行。仅当代码符号、类名、版本号等技术上必须保留括号时才可使用括号。

overallSummary 保持一句话即可。

【suggestions 排版】须便于 App 解析并分条展示：
- 输出 3 至 6 条建议。每条建议固定两行：第一行以「总结：」开头，冒号后写恰好一句概括，可点出技术点或行为点；第二行以「分析：」开头，冒号后写 1 至 3 句，须结合本场对话与得分，依次写清「问题是什么、为何重要、可如何改进」，同样用承接词串起来，**不要用括号夹注**。
- 多条建议之间用空行分隔，即连续两个换行 \\n\\n。「总结：」只作为每条建议第一行的行首标记，不要在正文中间再插入以「总结：」开头的行。
- 每条建议严格为「总结：」一行加「分析：」一行；不要用「1. 2.」编号或行首「- 」代替这一结构。

硬性要求：dimensions 必须恰好 5 项；dimensions[].label 为简短中文主题名，贴合「${roleName}」岗位，可以是技术栈模块或能力侧面，便于列表展示。评分与反馈须有对话依据，客观公正。
overallScore 为整场 0 至 100 分，须与收尾【综合评分】口径一致：技术侧五维合计占 80%，维度名为准确、回答结构、深度、问题拆解、联想；非技术侧五维合计占 20%，维度名为语言流畅、理解力、逻辑、互动、自信。`;

  const userParts = [`岗位：${roleName}`, `roleId：${roleId}`];
  if (opts.existingScore != null && !Number.isNaN(Number(opts.existingScore))) {
    userParts.push(`可参考的综合分：${opts.existingScore}。该分数须与对话证据一致，可在此基础上微调。`);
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
