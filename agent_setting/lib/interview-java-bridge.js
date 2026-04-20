'use strict';

const aiClient = require('./ai-interviewer-client');

const DEFAULT_PHASE = 'Phase: 对话';

function roleLabel(roleId) {
  const r = String(roleId || '').trim();
  return r === 'web_frontend' ? 'Web前端' : 'Java后端';
}

/**
 * 将 Node 侧 history + 当前 userMessage 转为 Java ChatMessageRequest。
 * Java 要求：首条 system，末条 user；user 需 emotion，ai 需 phase。
 *
 * @param {{ userMessage: string, roleId?: string, history?: { role: string, content: string }[] }} p
 */
function buildJavaChatRequest(p) {
  const msg = String(p.userMessage || '').trim();
  const rid = String(p.roleId || 'java_backend').trim();
  const history = Array.isArray(p.history) ? p.history : [];

  const list = [];
  list.push({
    type: 'system',
    content: `面试者信息: ${roleLabel(rid)}面试者`,
  });

  for (const h of history) {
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
        phase: DEFAULT_PHASE,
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

/**
 * 解析 Spring SseEmitter 流（event: / data: 行）。
 * @param {ReadableStream<Uint8Array>} body
 * @returns {AsyncGenerator<{ event: string, data: string }>}
 */
async function* parseSseBody(body) {
  if (!body || typeof body.getReader !== 'function') return;
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const chunks = buf.split('\n\n');
    buf = chunks.pop() || '';
    for (const block of chunks) {
      if (!block.trim()) continue;
      let event = 'message';
      const dataLines = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      yield { event, data: dataLines.join('\n') };
    }
  }
}

/**
 * 调用 Java 面试 SSE，并向 Express 响应写入与 Node 面试一致的 SSE 事件形状。
 * @returns {Promise<string>} 拼接后的完整 AI 正文
 */
async function streamJavaInterviewToSse(res, { userMessage, roleId, history, conversationId, userTranscript }) {
  const reqBody = buildJavaChatRequest({ userMessage, roleId, history });
  const upstream = await aiClient.interviewChatSse(reqBody);

  if (!upstream.ok || !upstream.body) {
    const t = await upstream.text().catch(() => '');
    res.status(upstream.status || 502);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.write(`data: ${JSON.stringify({ type: 'error', message: t || upstream.statusText || 'Java interview error' })}\n\n`);
    res.end();
    return '';
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  let full = '';
  try {
    for await (const ev of parseSseBody(upstream.body)) {
      if (ev.event === 'aiMessage' && ev.data) {
        full += ev.data;
        res.write(`data: ${JSON.stringify({ type: 'delta', text: ev.data })}\n\n`);
      } else if (ev.event === 'error') {
        res.write(`data: ${JSON.stringify({ type: 'error', message: ev.data || 'Java error' })}\n\n`);
        res.end();
        return full;
      } else if (ev.event === 'ResponseEnded') {
        res.write(
          `data: ${JSON.stringify({
            type: 'done',
            fullText: full,
            conversationId: conversationId || null,
            hits: [],
            ragIntent: 'follow_up',
            model: 'java-interview-message',
            backend: 'java',
            aiId: 'interview-coach-java',
            ...(userTranscript ? { userTranscript } : {}),
          })}\n\n`,
        );
        res.end();
        return full;
      }
    }
    res.write(
      `data: ${JSON.stringify({
        type: 'done',
        fullText: full,
        conversationId: conversationId || null,
        hits: [],
        model: 'java-interview-message',
        backend: 'java',
        aiId: 'interview-coach-java',
        ...(userTranscript ? { userTranscript } : {}),
      })}\n\n`,
    );
    res.end();
    return full;
  } catch (e) {
    res.write(`data: ${JSON.stringify({ type: 'error', message: e.message })}\n\n`);
    res.end();
    return full;
  }
}

module.exports = {
  buildJavaChatRequest,
  streamJavaInterviewToSse,
};
