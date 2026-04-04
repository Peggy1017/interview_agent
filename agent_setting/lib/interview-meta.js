/**
 * 面试助手回复末尾 JSON 元数据：strip 后入库与下发；防止模型「忘记」阶段/是否结案。
 * 约定：最后一行单独为 {"phase":"...","status":"ongoing"|"ended","answerRelevance":"on_topic"|"off_topic"}
 */

/**
 * @param {string} full
 * @returns {{ text: string, phase?: string, status?: 'ongoing'|'ended', answerRelevance?: 'on_topic'|'off_topic' }}
 */
function stripInterviewMetaFromText(full) {
  const s = String(full ?? '');
  const trimmed = s.trimEnd();
  const lines = trimmed.split('\n');
  if (lines.length < 1) return { text: s };
  const lastLine = lines[lines.length - 1].trim();
  if (!lastLine.startsWith('{')) return { text: s };
  try {
    const j = JSON.parse(lastLine);
    if (
      j &&
      typeof j === 'object' &&
      (j.phase != null || j.status != null || j.answerRelevance != null)
    ) {
      const phase = typeof j.phase === 'string' ? j.phase.trim() : undefined;
      const status = j.status === 'ended' || j.status === 'ongoing' ? j.status : undefined;
      const answerRelevance =
        j.answerRelevance === 'off_topic' || j.answerRelevance === 'on_topic' ? j.answerRelevance : undefined;
      const rest = lines.slice(0, -1).join('\n').trimEnd();
      return { text: rest, phase, status, answerRelevance };
    }
  } catch (_) {
    /* ignore */
  }
  return { text: s };
}

/**
 * 非收尾请求：模型误标 ended / post_interview 会让客户端误判整场已结束。
 * @param {{ text: string, phase?: string, status?: string, answerRelevance?: string }} stripped
 * @param {boolean} interviewCompleted
 */
function sanitizeInterviewMetaForClient(stripped, interviewCompleted) {
  const out = { ...stripped };
  if (!interviewCompleted) {
    if (out.status === 'ended') {
      out.status = 'ongoing';
    }
    if (out.phase === 'post_interview') {
      delete out.phase;
    }
  }
  return out;
}

module.exports = {
  stripInterviewMetaFromText,
  sanitizeInterviewMetaForClient,
};
