'use strict';

const aiClient = require('./ai-interviewer-client');

const DEFAULT_PHASE = '开场与背景了解';
const MAX_HISTORY_ROUNDS = 6;
const MAX_CANDIDATE_PROFILE_CHARS = 16000;
const FRONTEND_PHASE_TO_JAVA = {
  awaiting_self_intro: '开场与背景了解',
  project_from_intro: '核心技术考察',
  project_deep: '项目深度挖掘',
  scenario: '综合素质评估',
  practical: '核心技术考察',
  closing_question: '面试总结',
  post_interview: '面试总结',
};

function roleLabel(roleId) {
  const r = String(roleId || '').trim();
  return r === 'web_frontend' ? 'Web前端' : 'Java后端';
}

function normalizeCandidateProfileContext(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  return text.length > MAX_CANDIDATE_PROFILE_CHARS ? text.slice(0, MAX_CANDIDATE_PROFILE_CHARS) : text;
}

/**
 * 将 Node 侧 history + 当前 userMessage 转为 Java ChatMessageRequest。
 * Java 要求：首条 system，末条 user；user 需 emotion，ai 需 phase。
 *
 * @param {{
 *   userMessage: string,
 *   roleId?: string,
 *   history?: { role: string, content: string, interviewPhase?: string }[],
 *   currentInterviewPhase?: string,
 *   candidateProfileContext?: string
 * }} p
 */
function buildJavaChatRequest(p) {
  const msg = String(p.userMessage || '').trim();
  const rid = String(p.roleId || 'java_backend').trim();
  const history = Array.isArray(p.history) ? p.history : [];
  const recentHistory = history.slice(-MAX_HISTORY_ROUNDS * 2);
  const candidateProfileContext = normalizeCandidateProfileContext(p.candidateProfileContext);

  const list = [];
  list.push({
    type: 'system',
    content: buildSystemContent(rid, candidateProfileContext),
  });

  for (const h of recentHistory) {
    const role = h.role === 'assistant' ? 'ai' : 'user';
    if (role === 'user') {
      list.push({
        type: 'user',
        content: String(h.content ?? ''),
        emotion: 'Neutral',
      });
    } else {
      list.push({
        type: 'ai',
        content: String(h.content ?? ''),
        phase: normalizeJavaPhase(h.interviewPhase),
      });
    }
  }

  list.push({
    type: 'user',
    content: msg,
    emotion: 'Neutral',
  });

  return { customChatMessageList: list };
}

function buildSystemContent(roleId, candidateProfileContext) {
  const base = `面试者信息: ${roleLabel(roleId)}面试者`;
  if (!candidateProfileContext) return base;
  return `${base}\n\n候选人补充资料（来自简历/自我介绍文件，请在整场面试中持续参考，不要因滑动窗口遗忘）：\n${candidateProfileContext}`;
}

function normalizeJavaPhase(phase, fallback = DEFAULT_PHASE) {
  const raw = String(phase || '').trim();
  if (!raw) return fallback;
  if (FRONTEND_PHASE_TO_JAVA[raw]) return FRONTEND_PHASE_TO_JAVA[raw];
  if (/^Phase:\s*/i.test(raw)) return raw.replace(/^Phase:\s*/i, 'Phase: ').trim();
  if (
    raw === '开场与背景了解' ||
    raw === '核心技术考察' ||
    raw === '项目深度挖掘' ||
    raw === '综合素质评估' ||
    raw === '面试总结'
  ) {
    return `Phase: ${raw}`;
  }
  return fallback;
}

function normalizeJavaPhaseValue(phase) {
  return String(phase || '')
    .replace(/^Phase:\s*/i, '')
    .trim();
}

function isJavaTerminalPhase(phase) {
  const normalized = normalizeJavaPhaseValue(phase);
  return normalized === FRONTEND_PHASE_TO_JAVA.post_interview;
}

function withInterviewPhase(content, interviewPhase) {
  const text = String(content ?? '');
  const phase = normalizeJavaPhase(interviewPhase, '');
  if (!phase) return text;
  if (/^Interview Phase:/i.test(text) || /^【Interview Phase】/i.test(text)) return text;
  return `Interview Phase: ${phase}\n${text}`;
}

function parseJavaInterviewPayload(raw) {
  const text = String(raw || '').trim();
  if (!text) return { content: '', phase: undefined, raw: '' };
  const unescapeJsonFragment = (src) =>
    String(src || '')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\\//g, '/');
  const pickField = (obj, field) => {
    if (!obj || typeof obj !== 'object') return undefined;
    for (const [k, v] of Object.entries(obj)) {
      const normalized = String(k || '')
        .replace(/\s+/g, '')
        .trim()
        .toLowerCase();
      if (normalized === field && typeof v === 'string') return v;
    }
    return undefined;
  };
  const extractLooseStringField = (src, field) => {
    const keyRe = new RegExp(`"\\s*${field}\\s*"\\s*:\\s*"`, 'is');
    const m = keyRe.exec(src);
    if (!m) return undefined;
    let out = '';
    let escaped = false;
    for (let i = m.index + m[0].length; i < src.length; i += 1) {
      const ch = src[i];
      if (escaped) {
        out += `\\${ch}`;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        return unescapeJsonFragment(out);
      }
      out += ch;
    }
    return unescapeJsonFragment(out);
  };
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed === 'string' && parsed.trim()) {
      return parseJavaInterviewPayload(parsed);
    }
    if (parsed && typeof parsed === 'object') {
      const content =
        pickField(parsed, 'content') ??
        extractLooseStringField(text, 'content') ??
        '';
      const phaseRaw = pickField(parsed, 'phase') ?? extractLooseStringField(text, 'phase');
      const phase = typeof phaseRaw === 'string' && phaseRaw.trim() ? phaseRaw.trim() : undefined;
      return { content, phase, raw: text };
    }
  } catch (_) {
    /* ignore */
  }
  return {
    content: extractLooseStringField(text, 'content') ?? '',
    phase: extractLooseStringField(text, 'phase'),
    raw: text,
  };
}

/**
 * 调用 Java 面试 SSE，并向 Express 响应写入与 Node 面试一致的 SSE 事件形状。
 * @returns {Promise<{ fullText: string, interviewPhase?: string, interviewStatus?: 'ended' }>} 拼接后的完整 AI 正文与阶段
 */
async function streamJavaInterviewToSse(
  res,
  { userMessage, roleId, history, conversationId, userTranscript, currentInterviewPhase, candidateProfileContext },
) {
  const reqBody = buildJavaChatRequest({ userMessage, roleId, history, currentInterviewPhase, candidateProfileContext });
  const upstream = await aiClient.interviewChatSse(reqBody);
  const safeWrite = (obj) => {
    if (res.writableEnded || res.destroyed) return false;
    res.write(`data: ${JSON.stringify(obj)}\n\n`);
    return true;
  };
  const safeEnd = () => {
    if (res.writableEnded || res.destroyed) return;
    res.end();
  };

  if (!upstream.ok || !upstream.body) {
    const t = await upstream.text().catch(() => '');
    res.status(upstream.status || 502);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    safeWrite({ type: 'error', message: t || upstream.statusText || 'Java interview error' });
    safeEnd();
    return { fullText: '', interviewPhase: undefined };
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  let full = '';
  let rawFull = '';
  let interviewPhase;
  let interviewStatus;
  let chunkIndex = 0;
  try {
    for await (const ev of aiClient.parseSseBody(upstream.body)) {
      if (ev.event === 'aiMessage' && ev.data) {
        rawFull += ev.data;
        const parsed = parseJavaInterviewPayload(rawFull);
        if (parsed.phase) interviewPhase = parsed.phase;
        if (isJavaTerminalPhase(parsed.phase)) interviewStatus = 'ended';
        if (parsed.content.length > full.length) {
          const nextText = parsed.content.slice(full.length);
          full = parsed.content;
          chunkIndex += 1;
          safeWrite({
            type: 'delta',
            text: nextText,
            sourceEvent: ev.event,
            chunkIndex,
          });
        }
      } else if (ev.event === 'message' && ev.data) {
        safeWrite({ type: 'info', message: ev.data, sourceEvent: ev.event });
      } else if (ev.event === 'error') {
        safeWrite({ type: 'error', message: ev.data || 'Java error', sourceEvent: ev.event });
        safeEnd();
        return { fullText: full, interviewPhase, ...(interviewStatus ? { interviewStatus } : {}) };
      } else if (ev.event === 'ResponseEnded') {
        const parsed = parseJavaInterviewPayload(rawFull);
        if (parsed.phase) interviewPhase = parsed.phase;
        if (isJavaTerminalPhase(parsed.phase)) interviewStatus = 'ended';
        if (parsed.content.length > full.length) {
          const nextText = parsed.content.slice(full.length);
          full = parsed.content;
          chunkIndex += 1;
          if (nextText) {
            safeWrite({
              type: 'delta',
              text: nextText,
              sourceEvent: 'aiMessage',
              chunkIndex,
            });
          }
        }
        safeWrite({
          type: 'done',
          fullText: full,
          conversationId: conversationId || null,
          hits: [],
          ragIntent: 'follow_up',
          model: 'java-interview-message',
          backend: 'java',
          aiId: 'interview-coach-java',
          ...(interviewPhase ? { interviewPhase } : {}),
          ...(interviewStatus ? { interviewStatus } : {}),
          sourceEvent: ev.event,
          javaChunkCount: chunkIndex,
          ...(userTranscript ? { userTranscript } : {}),
        });
        safeEnd();
        return { fullText: full, interviewPhase, ...(interviewStatus ? { interviewStatus } : {}) };
      }
    }
    safeWrite({
      type: 'done',
      fullText: full,
      conversationId: conversationId || null,
      hits: [],
      model: 'java-interview-message',
      backend: 'java',
      aiId: 'interview-coach-java',
      ...(interviewPhase ? { interviewPhase } : {}),
      ...(interviewStatus ? { interviewStatus } : {}),
      ...(userTranscript ? { userTranscript } : {}),
    });
    safeEnd();
    return { fullText: full, interviewPhase, ...(interviewStatus ? { interviewStatus } : {}) };
  } catch (e) {
    safeWrite({ type: 'error', message: e.message });
    safeEnd();
    return { fullText: full, interviewPhase, ...(interviewStatus ? { interviewStatus } : {}) };
  }
}

module.exports = {
  buildJavaChatRequest,
  isJavaTerminalPhase,
  streamJavaInterviewToSse,
};
