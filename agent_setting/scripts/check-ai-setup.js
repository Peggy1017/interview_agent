#!/usr/bin/env node
/**
 * 不启动 stdio，仅检查知识库索引与 prompts 是否可读。
 * 用法: node scripts/check-ai-setup.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const knowledge = require('../lib/knowledge');
const prompts = require('../lib/prompts');
const { buildInterviewContext } = require('../lib/aiContext');
const llm = require('../lib/llm');

const REQUIRED_PROMPTS = [
  'interview-coach-shared',
  'interview-coach-web',
  'interview-coach-java',
  'feedback',
  'feedback-fallback-shared',
  'feedback-web',
  'feedback-java',
  'learn-practice-formula-shared',
  'learn-practice-grade-shared',
  'learn-practice-grade-web',
  'learn-practice-grade-java',
  'learn-practice-questions-shared',
  'learn-practice-questions-web',
  'learn-practice-questions-java',
  'learn-practice-summary',
];

(async () => {
  try {
    const cfg = knowledge.getStatsSync();
    const files = await knowledge.getIndexedFiles();
    const names = await prompts.listPromptNames();
    const nameSet = new Set(names.map((f) => f.replace(/\.md$/i, '')));
    const missing = REQUIRED_PROMPTS.filter((n) => !nameSet.has(n));
    if (missing.length) {
      throw new Error(`缺少必选提示词: ${missing.join(', ')}`);
    }
    console.log('[knowledge]', { root: cfg.root, indexed: files.length, extensions: cfg.extensions });
    console.log('[prompts]', names.length ? names.join(', ') : '(none)');
    const ctx = await buildInterviewContext({
      userMessage: 'Spring IoC 是什么',
      ragLimit: 3,
    });
    console.log('[aiContext] system chars:', ctx.system.length, 'rag hits:', ctx.hits.length, 'userContent chars:', ctx.userContent.length);
    console.log('[llm]', {
      hasApiKey: Boolean(llm.getApiKey()),
      llmModel: llm.getModel() || '(empty)',
      interviewChatModel: llm.getInterviewChatModel(),
      baseUrl: llm.getBaseUrl(),
    });
    if (!llm.getApiKey()) {
      console.log('[hint] 配置 DASHSCOPE_API_KEY 或 LLM_API_KEY；面试回复使用 getInterviewChatModel()（默认 qwen-plus）');
    }
    console.log('OK');
  } catch (e) {
    console.error('FAIL', e);
    process.exit(1);
  }
})();
