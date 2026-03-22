/**
 * 本地知识库：从 knowledges/ 目录扫描文本类文件，供 RAG 检索与 MCP 调试。
 * 默认只索引 .md / .txt，避免把整个 Spring 源码树当作文本扫入（可通过环境变量扩展）。
 */
const fs = require('fs').promises;
const path = require('path');

function getConfig() {
  const root =
    process.env.KNOWLEDGE_ROOT && String(process.env.KNOWLEDGE_ROOT).trim()
      ? path.resolve(process.env.KNOWLEDGE_ROOT)
      : path.join(__dirname, '..', 'knowledges');

  const extensions = (process.env.KNOWLEDGE_EXT || '.md,.txt')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const ignoreDirs = new Set(
    (process.env.KNOWLEDGE_IGNORE_DIRS ||
      'node_modules,.git,target,build,.gradle,gradle,.idea,out,bin,obj')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

  return {
    root,
    extensions,
    maxFiles: Math.max(1, parseInt(process.env.KNOWLEDGE_MAX_FILES || '2000', 10)),
    maxFileKb: Math.max(1, parseInt(process.env.KNOWLEDGE_MAX_FILE_KB || '256', 10)),
    ignoreDirs,
    cacheTtlMs: Math.max(0, parseInt(process.env.KNOWLEDGE_CACHE_TTL_MS || '120000', 10)),
  };
}

let fileListCache = null;
let cacheTime = 0;

/**
 * 递归收集符合扩展名、大小限制的文件路径（相对 knowledge root）
 */
async function buildFileList() {
  const cfg = getConfig();
  const files = [];
  let count = 0;

  async function walk(dir, depth) {
    if (depth > 48 || count >= cfg.maxFiles) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (count >= cfg.maxFiles) break;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (cfg.ignoreDirs.has(ent.name)) continue;
        await walk(full, depth + 1);
      } else if (ent.isFile()) {
        const ext = path.extname(ent.name).toLowerCase();
        if (!cfg.extensions.includes(ext)) continue;
        let stat;
        try {
          stat = await fs.stat(full);
        } catch {
          continue;
        }
        if (stat.size > cfg.maxFileKb * 1024) continue;
        files.push({
          abs: full,
          rel: path.relative(cfg.root, full).replace(/\\/g, '/'),
        });
        count++;
      }
    }
  }

  await walk(cfg.root, 0);
  return files;
}

async function getIndexedFiles() {
  const cfg = getConfig();
  const now = Date.now();
  if (fileListCache && cfg.cacheTtlMs > 0 && now - cacheTime < cfg.cacheTtlMs) {
    return fileListCache;
  }
  fileListCache = await buildFileList();
  cacheTime = now;
  return fileListCache;
}

function invalidateCache() {
  fileListCache = null;
  cacheTime = 0;
}

/**
 * 简单关键词检索：路径命中加权 + 正文子串命中；返回截断片段。
 * @param {string} query
 * @param {{ limit?: number, snippetChars?: number }} opts
 */
async function searchKnowledge(query, opts = {}) {
  const limit = Math.min(50, Math.max(1, opts.limit ?? 15));
  const snippetChars = Math.min(4000, Math.max(200, opts.snippetChars ?? 600));
  const q = String(query || '').trim().toLowerCase();
  const files = await getIndexedFiles();

  if (!q) {
    return { hits: [], totalIndexed: files.length, root: getConfig().root };
  }

  const terms = q.split(/\s+/).filter((t) => t.length >= 2);
  if (terms.length === 0) {
    return { hits: [], totalIndexed: files.length, root: getConfig().root };
  }

  const scored = [];

  for (const { abs, rel } of files) {
    let content;
    try {
      content = await fs.readFile(abs, 'utf8');
    } catch {
      continue;
    }
    const lower = content.toLowerCase();
    const relLower = rel.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (relLower.includes(t)) score += 4;
      if (lower.includes(t)) score += 2;
    }
    if (score <= 0) continue;

    let pos = -1;
    for (const t of terms) {
      const i = lower.indexOf(t);
      if (i !== -1 && (pos === -1 || i < pos)) pos = i;
    }
    if (pos < 0) pos = 0;
    const snippet = content.slice(pos, pos + snippetChars).replace(/\s+/g, ' ').trim();
    scored.push({ path: rel, score, snippet });
  }

  scored.sort((a, b) => b.score - a.score);
  return {
    hits: scored.slice(0, limit),
    totalIndexed: files.length,
    root: getConfig().root,
  };
}

function getStatsSync() {
  const c = getConfig();
  return {
    root: c.root,
    extensions: c.extensions,
    maxFiles: c.maxFiles,
    maxFileKb: c.maxFileKb,
  };
}

module.exports = {
  getConfig,
  getIndexedFiles,
  searchKnowledge,
  invalidateCache,
  getStatsSync,
};
