/**
 * 提示词：放在项目根目录 prompts/ 下，扩展名 .md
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

function safeBasename(name) {
  const base = path.basename(String(name || ''));
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_\-.]*\.md$/.test(base)) {
    return null;
  }
  return base;
}

async function listPromptNames() {
  const entries = await fs.readdir(PROMPTS_DIR).catch(() => []);
  return entries
    .filter((f) => f.endsWith('.md'))
    .filter((f) => !DEFAULT_LIST_IGNORE.has(f.toLowerCase()))
    .sort();
}

/**
 * @param {string} name 不含扩展名（如 interview-coach）或完整文件名 interview-coach.md
 */
async function getPromptText(name) {
  let file = safeBasename(name);
  if (!file && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(String(name || '').trim())) {
    file = `${String(name).trim()}.md`;
  }
  if (!file) {
    throw new Error('Invalid prompt name');
  }
  const full = path.join(PROMPTS_DIR, file);
  const resolved = path.resolve(full);
  if (!resolved.startsWith(path.resolve(PROMPTS_DIR))) {
    throw new Error('Invalid path');
  }
  return fs.readFile(resolved, 'utf8');
}

module.exports = {
  PROMPTS_DIR,
  listPromptNames,
  getPromptText,
};
