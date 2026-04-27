'use strict';

/**
 * RAG 走 Java 时的入口（供 knowledge.js 使用）。逻辑在 ai-interviewer-client。
 */
const client = require('./ai-interviewer-client');

function useJavaRag() {
  const forceLocal = /^(1|true|yes)$/i.test(String(process.env.RAG_USE_LOCAL_FILES || '').trim());
  if (forceLocal) return false;
  return client.isConfigured();
}

function getJavaBaseUrl() {
  return client.getBaseUrl();
}

async function ragSearchFromJava(query, opts = {}) {
  return client.ragSearch({
    query,
    limit: opts.limit ?? 15,
    improveQuery: opts.improveQuery !== false,
    timeoutMs: opts.timeoutMs,
    roleId: opts.roleId,
  });
}

function documentsToHits(docs, snippetChars) {
  const cap = Math.min(16000, Math.max(200, snippetChars ?? 600));
  return (Array.isArray(docs) ? docs : []).map((d, i) => {
    const title = d.title != null ? String(d.title) : `document-${i + 1}`;
    const content = d.content != null ? String(d.content) : '';
    const flat = content.replace(/\s+/g, ' ').trim();
    const snippet = flat.length > cap ? `${flat.slice(0, cap)}…` : flat;
    return { path: title, score: 1000 - i, snippet, source: 'java-es' };
  });
}

module.exports = {
  useJavaRag,
  getJavaBaseUrl,
  ragSearchFromJava,
  documentsToHits,
};
