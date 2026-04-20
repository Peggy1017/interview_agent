'use strict';

/**
 * 与 AI_Interviewer（Spring）HTTP API 对齐的客户端：rag-search、ZIP 建库、面试 SSE。
 * 基址：环境变量 AI_INTERVIEWER_BASE_URL（与现有 agent_setting 约定一致）。
 */

function getBaseUrl() {
  return String(process.env.AI_INTERVIEWER_BASE_URL || '').trim().replace(/\/$/, '');
}

function isConfigured() {
  return Boolean(getBaseUrl());
}

function useJavaInterview() {
  return isConfigured() && /^(1|true|yes)$/i.test(String(process.env.INTERVIEW_USE_JAVA || '').trim());
}

async function ragSearch({ query, limit = 15, improveQuery = true, timeoutMs } = {}) {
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
    const res = await fetch(`${base}/knowledge-document/rag-search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: String(query || '').trim(),
        limit: Math.min(50, Math.max(1, limit)),
        improveQuery,
      }),
      signal: ac.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`rag-search ${res.status}: ${text.slice(0, 800)}`);
    const data = JSON.parse(text);
    return Array.isArray(data) ? data : [];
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
  ragSearch,
  uploadKnowledgeZip,
  interviewChatSse,
};
