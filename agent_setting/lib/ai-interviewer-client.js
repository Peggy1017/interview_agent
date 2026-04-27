'use strict';

/**
 * 与 AI_Interviewer（Spring）HTTP API 对齐的客户端：ZIP 建库、知识检索、面试 SSE。
 * 基址：环境变量 AI_INTERVIEWER_BASE_URL（与现有 agent_setting 约定一致）。
 */

function roleLabel(roleId) {
  const rid = String(roleId || '').trim();
  return rid === 'web_frontend' ? 'Web前端' : 'Java后端';
}

function buildInterviewMessageRequest({ query, roleId } = {}) {
  const content = String(query || '').trim();
  return {
    customChatMessageList: [
      {
        type: 'system',
        content: `面试者信息: ${roleLabel(roleId)}面试者`,
      },
      {
        type: 'user',
        content,
        emotion: 'Neutral',
      },
    ],
  };
}

function getBaseUrl() {
  return String(process.env.AI_INTERVIEWER_BASE_URL || '').trim().replace(/\/$/, '');
}

function isConfigured() {
  return Boolean(getBaseUrl());
}

function useJavaInterview() {
  return isConfigured() && /^(1|true|yes)$/i.test(String(process.env.INTERVIEW_USE_JAVA || '').trim());
}

async function* parseSseBody(body) {
  if (!body || typeof body.getReader !== 'function') return;
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const normalized = buf.replace(/\r\n/g, '\n');
    const chunks = normalized.split('\n\n');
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

async function inspectInterviewSse(body, opts = {}) {
  const maxEvents = Math.max(1, parseInt(String(opts.maxEvents ?? 12), 10) || 12);
  const maxDataChars = Math.max(40, parseInt(String(opts.maxDataChars ?? 180), 10) || 180);
  const events = [];
  let fullText = '';
  for await (const ev of parseSseBody(body)) {
    if (ev.event === 'aiMessage' && ev.data) fullText += ev.data;
    events.push({
      event: ev.event,
      dataPreview: ev.data.length > maxDataChars ? `${ev.data.slice(0, maxDataChars)}...` : ev.data,
      dataChars: ev.data.length,
    });
    if (events.length >= maxEvents) break;
  }
  return { events, fullText };
}

async function readInterviewSseText(body) {
  let full = '';
  for await (const ev of parseSseBody(body)) {
    if (ev.event === 'aiMessage' && ev.data) {
      full += ev.data;
    } else if (ev.event === 'error') {
      throw new Error(ev.data || 'Java interview error');
    } else if (ev.event === 'ResponseEnded') {
      return full;
    }
  }
  return full;
}

function normalizeJavaRagDoc(doc, index) {
  if (!doc || typeof doc !== 'object') return null;
  const title =
    doc.title != null
      ? String(doc.title).trim()
      : doc.TITLE != null
        ? String(doc.TITLE).trim()
        : `document-${index + 1}`;
  const content =
    doc.content != null
      ? String(doc.content).trim()
      : doc.CONTENT != null
        ? String(doc.CONTENT).trim()
        : '';
  if (!content) return null;
  return { title, content };
}

function parseLegacyJavaRagText(raw) {
  const text = String(raw || '').trim();
  if (!text || text === '[]') return [];
  const body = text.replace(/^\s*\[/, '').replace(/\]\s*$/, '');
  if (!body) return [];

  return body
    .split(/\},\s*\{/)
    .map((chunk, index) => {
      const row = chunk.replace(/^\{/, '').replace(/\}$/, '').trim();
      if (!row) return null;

      const titlePos = row.indexOf('title=');
      const contentPos = row.indexOf('content=');
      let title = `document-${index + 1}`;
      let content = row;

      if (titlePos !== -1 && contentPos !== -1) {
        if (titlePos < contentPos) {
          title = row
            .slice(titlePos + 'title='.length, contentPos)
            .replace(/,\s*$/, '')
            .trim();
          content = row.slice(contentPos + 'content='.length).trim();
        } else {
          content = row
            .slice(contentPos + 'content='.length, titlePos)
            .replace(/,\s*$/, '')
            .trim();
          title = row.slice(titlePos + 'title='.length).trim();
        }
      } else if (contentPos !== -1) {
        content = row.slice(contentPos + 'content='.length).trim();
      }

      if (!content) return null;
      return { title, content };
    })
    .filter(Boolean);
}

function parseJavaRagResponse(raw) {
  const text = String(raw || '').trim();
  if (!text) return [];

  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) {
      return parsed.map((doc, index) => normalizeJavaRagDoc(doc, index)).filter(Boolean);
    }
    if (parsed && Array.isArray(parsed.data)) {
      return parsed.data.map((doc, index) => normalizeJavaRagDoc(doc, index)).filter(Boolean);
    }
  } catch {
    // Fall back to parsing the Java List<Map<...>> toString() output.
  }

  const legacyDocs = parseLegacyJavaRagText(text);
  if (legacyDocs.length > 0) return legacyDocs;
  return [{ title: 'rag-search', content: text }];
}

async function ragSearch({ query, limit = 15, improveQuery = true, timeoutMs, roleId } = {}) {
  const base = getBaseUrl();
  if (!base) throw new Error('AI_INTERVIEWER_BASE_URL is not set');
  const timeoutRaw =
    timeoutMs != null && timeoutMs !== ''
      ? String(timeoutMs)
      : String(process.env.RAG_JAVA_TIMEOUT_MS || '120000');
  const t = Math.max(5000, parseInt(timeoutRaw, 10) || 120000);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), t);
  try {
    const form = new URLSearchParams();
    form.set('query', String(query || '').trim());

    const res = await fetch(`${base}/knowledge-document/rag-search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json, text/plain, */*',
      },
      body: form.toString(),
      signal: ac.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`knowledge-document/rag-search ${res.status}: ${text.slice(0, 800)}`);
    }
    const text = await res.text();
    const docs = parseJavaRagResponse(text);
    return docs.slice(0, Math.min(50, Math.max(1, limit))).map((doc, index) => ({
      title: doc.title || `rag-search:${roleLabel(roleId)}:${index + 1}`,
      content: String(doc.content || '').trim(),
      source: 'java-rag-search',
      meta: {
        limit: Math.min(50, Math.max(1, limit)),
        improveQuery: improveQuery !== false,
      },
    }));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {Buffer} fileBuffer
 * @param {string} [originalname] zip 文件名
 */
async function uploadKnowledgeZip(fileBuffer, originalname = 'upload.zip') {
  const base = getBaseUrl();
  if (!base) throw new Error('AI_INTERVIEWER_BASE_URL is not set');
  const name = originalname.endsWith('.zip') ? originalname : `${originalname}.zip`;
  const form = new FormData();
  const blob = new Blob([fileBuffer], { type: 'application/zip' });
  form.append('file', blob, name);
  const res = await fetch(`${base}/knowledge-document/upload-batch`, {
    method: 'POST',
    body: form,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`upload-batch ${res.status}: ${text.slice(0, 500)}`);
  return text;
}

/**
 * POST /interview-message/chat ，返回 fetch Response（body 为 SSE 流）。
 * @param {object} chatMessageRequest { customChatMessageList: [...] }
 */
async function interviewChatSse(chatMessageRequest, timeoutMs = 180000) {
  const base = getBaseUrl();
  if (!base) throw new Error('AI_INTERVIEWER_BASE_URL is not set');
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/interview-message/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(chatMessageRequest),
      signal: ac.signal,
    });
    clearTimeout(timer);
    return res;
  } catch (e) {
    clearTimeout(timer);
    throw e;
  }
}

module.exports = {
  getBaseUrl,
  isConfigured,
  useJavaInterview,
  buildInterviewMessageRequest,
  parseSseBody,
  inspectInterviewSse,
  readInterviewSseText,
  ragSearch,
  uploadKnowledgeZip,
  interviewChatSse,
};
