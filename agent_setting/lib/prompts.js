/**
 * 提示词：放在项目根目录 prompts/ 下，扩展名 .md
 *
 * 2026-04: prompts 允许分目录（java/web/python/summary/shared/roles/...），并兼容旧 key（例如 feedback-web）。
 */
const fs = require('fs').promises;
const path = require('path');

const PROMPTS_DIR = path.join(__dirname, '..', 'prompts');

/** 仅用于列表展示排除（说明文档不算「可执行提示词」） */
const DEFAULT_LIST_IGNORE = new Set(
  (process.env.PROMPTS_LIST_IGNORE || 'README.md,CHANGELOG.md,base_prompt.md')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
);

function normalizeKey(name) {
  return String(name || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
}

function isSafeKey(key) {
  const k = normalizeKey(key);
  if (!k) return false;
  // allow nested paths like web/feedback; disallow '.' and '..' segments
  if (k.split('/').some((seg) => seg === '.' || seg === '..' || seg === '')) return false;
  // segments allow a-zA-Z0-9 _ - .
  return k.split('/').every((seg) => /^[a-zA-Z0-9][a-zA-Z0-9_\-.]*$/.test(seg));
}

const LEGACY_ALIASES = {
  // scoring
  feedback: 'summary/feedback',
  'feedback-fallback-shared': 'summary/feedback-fallback-shared',
  'feedback-java': 'java/feedback',
  'feedback-web': 'web/feedback',
  'feedback-python': 'python/feedback',

  // interview coach
  'interview-coach': 'summary/interview-coach',
  'interview-coach-java': 'java/interview-coach',
  'interview-coach-web': 'web/interview-coach',
  'interview-coach-python': 'python/interview-coach',
  'interview-coach-shared': 'shared/interview-coach-shared',

  // learn practice
  'learn-practice-questions-shared': 'shared/learn-practice-questions-shared',
  'learn-practice-grade-shared': 'shared/learn-practice-grade-shared',
  'learn-practice-formula-shared': 'summary/learn-practice-formula-shared',
  'learn-practice-summary': 'summary/learn-practice-summary',
  'learn-practice-questions-java': 'java/learn-practice-questions',
  'learn-practice-questions-web': 'web/learn-practice-questions',
  'learn-practice-questions-python': 'python/learn-practice-questions',
  'learn-practice-grade-java': 'java/learn-practice-grade',
  'learn-practice-grade-web': 'web/learn-practice-grade',
  'learn-practice-grade-python': 'python/learn-practice-grade',

  // writing guide
  base_prompt: 'summary/base_prompt',
};

function resolveAliasKey(key) {
  const k = normalizeKey(key);
  return LEGACY_ALIASES[k] || k;
}

async function walkMdFiles(dirAbs, baseAbs) {
  const out = [];
  const entries = await fs.readdir(dirAbs, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    const abs = path.join(dirAbs, e.name);
    if (e.isDirectory()) {
      out.push(...(await walkMdFiles(abs, baseAbs)));
    } else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) {
      const rel = path.relative(baseAbs, abs).replace(/\\/g, '/');
      out.push({ abs, rel });
    }
  }
  return out;
}

let cache = null;
async function buildIndex() {
  const files = await walkMdFiles(PROMPTS_DIR, PROMPTS_DIR);
  const byKey = new Map();
  const byStem = new Map();
  for (const f of files) {
    const relNoExt = f.rel.replace(/\.md$/i, '');
    const key = normalizeKey(relNoExt);
    byKey.set(key, f.abs);
    const stem = path.basename(relNoExt);
    if (!byStem.has(stem)) byStem.set(stem, []);
    byStem.get(stem).push(key);
  }
  cache = { byKey, byStem, builtAt: Date.now() };
  return cache;
}

async function getIndex() {
  if (cache) return cache;
  return buildIndex();
}

async function listPromptNames() {
  const idx = await getIndex();
  const keys = Array.from(idx.byKey.keys())
    .filter((k) => {
      const file = `${k}.md`.toLowerCase();
      return !DEFAULT_LIST_IGNORE.has(file);
    })
    .sort();
  // keep legacy names discoverable for UI (best-effort, de-dupe)
  const legacy = Object.keys(LEGACY_ALIASES).filter((k) => !DEFAULT_LIST_IGNORE.has(`${k}.md`.toLowerCase()));
  return Array.from(new Set([...legacy, ...keys])).sort();
}

/**
 * @param {string} name 不含扩展名（如 interview-coach）或完整文件名 interview-coach.md
 */
async function getPromptText(name) {
  const raw = normalizeKey(name);
  if (!raw) throw new Error('Invalid prompt name');

  // resolve legacy aliases first
  const key = resolveAliasKey(raw);

  // support passing "foo.md" or "dir/foo.md"
  const kNoExt = key.toLowerCase().endsWith('.md') ? key.slice(0, -3) : key;
  if (!isSafeKey(kNoExt)) {
    throw new Error('Invalid prompt name');
  }

  const idx = await getIndex();

  // 1) exact key match (dir/key)
  const abs = idx.byKey.get(kNoExt);
  if (abs) return fs.readFile(abs, 'utf8');

  // 2) legacy stem match (single file named <stem>.md) — only if unambiguous
  const stem = path.basename(kNoExt);
  const candidates = idx.byStem.get(stem) || [];
  if (candidates.length === 1) {
    return fs.readFile(idx.byKey.get(candidates[0]), 'utf8');
  }

  throw new Error(`Prompt not found: ${raw}`);
}

module.exports = {
  PROMPTS_DIR,
  listPromptNames,
  getPromptText,
  buildIndex,
};
