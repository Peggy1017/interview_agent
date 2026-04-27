/**
 * 知识库检索：默认在设置 `AI_INTERVIEWER_BASE_URL` 时走
 * **AI_Interviewer /knowledge-document/rag-search**；
 * 设置 `RAG_USE_LOCAL_FILES=true` 或未配置基址时走本地 `knowledges/` 关键词扫描。
 */
const fs = require('fs').promises;
const path = require('path');
const javaRag = require('./java-rag');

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
 * @param {string} query
 * @param {{ limit?: number, snippetChars?: number, pathPrefix?: string, pathIncludeAny?: string[], roleId?: string }} opts
 */
async function searchKnowledgeJava(query, opts = {}) {
  const limit = Math.min(50, Math.max(1, opts.limit ?? 15));
  const snippetChars = Math.min(16000, Math.max(200, opts.snippetChars ?? 600));
  const q = String(query || '').trim();
  if (!q) {
    return {
      hits: [],
      totalIndexed: 0,
      root: javaRag.getJavaBaseUrl(),
      pathPrefix: null,
      backend: 'java',
    };
  }
  const improveQuery = !/^(0|false|no)$/i.test(String(process.env.RAG_JAVA_IMPROVE_QUERY ?? 'true').trim());
  const docs = await javaRag.ragSearchFromJava(q, {
    limit,
    improveQuery,
    timeoutMs: parseInt(process.env.RAG_JAVA_TIMEOUT_MS || '120000', 10),
    roleId: opts.roleId,
  });
  const hits = javaRag.documentsToHits(docs, snippetChars).slice(0, limit);
  return {
    hits,
    totalIndexed: docs.length,
    root: javaRag.getJavaBaseUrl(),
    pathPrefix: null,
    backend: 'java',
  };
}

/**
 * 本地关键词检索（路径命中加权 + 正文子串）。
 * @param {string} query
 * @param {{ limit?: number, snippetChars?: number, pathPrefix?: string, pathIncludeAny?: string[] }} opts
 */
async function searchKnowledgeLocal(query, opts = {}) {
  const limit = Math.min(50, Math.max(1, opts.limit ?? 15));
  const snippetChars = Math.min(4000, Math.max(200, opts.snippetChars ?? 600));
  const q = String(query || '').trim().toLowerCase();
  const pathPrefix = opts.pathPrefix ? String(opts.pathPrefix).trim().replace(/\\/g, '/') : '';
  const pathIncludeAny = Array.isArray(opts.pathIncludeAny)
    ? opts.pathIncludeAny.map((s) => String(s).trim()).filter(Boolean)
    : [];
  let files = await getIndexedFiles();
  if (pathPrefix) {
    const p = pathPrefix.endsWith('/') ? pathPrefix : `${pathPrefix}/`;
    files = files.filter(({ rel }) => {
      const r = rel.replace(/\\/g, '/');
      return r === p.slice(0, -1) || r.startsWith(p);
    });
  }
  if (pathIncludeAny.length > 0) {
    const needles = pathIncludeAny.map((s) => s.toLowerCase());
    files = files.filter(({ rel }) => {
      const r = rel.replace(/\\/g, '/').toLowerCase();
      return needles.some((n) => r.includes(n));
    });
  }

  if (!q) {
    return {
      hits: [],
      totalIndexed: files.length,
      root: getConfig().root,
      pathPrefix: pathPrefix || null,
      backend: 'local',
    };
  }

  const terms = q.split(/\s+/).filter((t) => t.length >= 2);
  if (terms.length === 0) {
    return {
      hits: [],
      totalIndexed: files.length,
      root: getConfig().root,
      pathPrefix: pathPrefix || null,
      backend: 'local',
    };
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
    pathPrefix: pathPrefix || null,
    backend: 'local',
  };
}

/**
 * 统一入口：Java ES RAG 或本地文件（见文件头说明）。
 * Java 模式下忽略 `pathPrefix` / `pathIncludeAny`，当前仅透传 `roleId`
 * 供上层保留岗位上下文。
 */
async function searchKnowledge(query, opts = {}) {
  if (javaRag.useJavaRag()) {
    return searchKnowledgeJava(query, opts);
  }
  return searchKnowledgeLocal(query, opts);
}

function getStatsSync() {
  const c = getConfig();
  const useJava = javaRag.useJavaRag();
  return {
    root: c.root,
    extensions: c.extensions,
    maxFiles: c.maxFiles,
    maxFileKb: c.maxFileKb,
    ragBackend: useJava ? 'java' : 'local',
    javaBaseUrl: useJava ? javaRag.getJavaBaseUrl() : null,
  };
}

module.exports = {
  getConfig,
  getIndexedFiles,
  searchKnowledge,
  searchKnowledgeLocal,
  invalidateCache,
  getStatsSync,
  useJavaRag: javaRag.useJavaRag,
};
