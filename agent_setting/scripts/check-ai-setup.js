#!/usr/bin/env node
/**
 * 不启动 stdio：检查 prompts、LLM 配置；若已配置 AI_INTERVIEWER_BASE_URL，
 * 则通过 Java /interview-message/chat 做一次请求格式与 SSE 冒烟验证。
 * 用法: node scripts/check-ai-setup.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const aiClient = require('../lib/ai-interviewer-client');
const knowledge = require('../lib/knowledge');
const prompts = require('../lib/prompts');
const { buildInterviewContext, resolveInterviewKnowledgePathPrefix } = require('../lib/aiContext');
const { buildJavaChatRequest } = require('../lib/interview-java-bridge');
const llm = require('../lib/llm');

/** 与 aiContext.knowledgePathPrefixForRole 一致：检索只扫对应子目录 */
function countUnderPrefix(files, prefix) {
  const p = `${prefix.replace(/\/$/, '')}/`;
  return files.filter(({ rel }) => {
    const r = rel.replace(/\\/g, '/');
    return r === prefix || r.startsWith(p);
  }).length;
}

function pickSmokeTestRoleId(files) {
  const jb = countUnderPrefix(files, 'java_backend');
  const wf = countUnderPrefix(files, 'web_frontend');
  if (jb > 0) return { roleId: 'java_backend', jb, wf };
  if (wf > 0) return { roleId: 'web_frontend', jb, wf };
  return { roleId: 'java_backend', jb, wf };
}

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

async function smokeTestJavaInterview(userMessage, roleId) {
  const reqBody = buildJavaChatRequest({
    userMessage,
    roleId,
    history: [{ role: 'assistant', content: '欢迎参加今天的面试，请做一个简短的自我介绍。' }],
  });
  const upstream = await aiClient.interviewChatSse(reqBody, parseInt(process.env.RAG_JAVA_TIMEOUT_MS || '120000', 10));
  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text().catch(() => '');
    throw new Error(`interview-message/chat ${upstream.status}: ${text.slice(0, 800)}`);
  }
  const inspected = await aiClient.inspectInterviewSse(upstream.body, { maxEvents: 16, maxDataChars: 220 });
  return {
    requestMessages: reqBody.customChatMessageList,
    fullText: inspected.fullText,
    events: inspected.events,
  };
}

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
    const { roleId: smokeRole, jb: nJava, wf: nWeb } = pickSmokeTestRoleId(files);
    const ragPrefix = await resolveInterviewKnowledgePathPrefix(smokeRole);
    console.log('[knowledge]', {
      ragBackend: cfg.ragBackend,
      javaBaseUrl: cfg.javaBaseUrl || null,
      root: cfg.root,
      indexedLocalFiles: files.length,
      extensions: cfg.extensions,
      underJavaBackend: nJava,
      underWebFrontend: nWeb,
      interviewRagPathPrefix: knowledge.useJavaRag() ? '(Java ES，忽略本地路径前缀)' : ragPrefix || '(无子目录文件，已回退全库)',
    });
    console.log('[hint] Java：/interview-message/chat（内部检索 + SSE）/ upload-batch（ZIP）');
    console.log('[prompts]', names.length ? names.join(', ') : '(none)');
    const userMsg = smokeRole === 'web_frontend' ? 'React 组件生命周期' : 'Spring IoC 是什么';
    if (knowledge.useJavaRag()) {
      const javaSmoke = await smokeTestJavaInterview(userMsg, smokeRole);
      console.log('[javaInterview]', {
        requestCount: javaSmoke.requestMessages.length,
        firstType: javaSmoke.requestMessages[0]?.type || null,
        lastType: javaSmoke.requestMessages[javaSmoke.requestMessages.length - 1]?.type || null,
        responseChars: javaSmoke.fullText.length,
      });
      console.log('[javaInterview.requestSample]', JSON.stringify(javaSmoke.requestMessages, null, 2));
      console.log('[javaInterview.eventSample]', JSON.stringify(javaSmoke.events, null, 2));
      console.log('[javaInterview.responsePreview]', javaSmoke.fullText.slice(0, 500));
    }
    const ctx = await buildInterviewContext({
      userMessage: userMsg,
      ragLimit: 3,
      roleId: smokeRole,
    });
    let ragHint = '';
    if (ctx.hits.length === 0) {
      ragHint = knowledge.useJavaRag()
        ? '（Java /interview-message/chat 无返回：确认服务已起、SSE 正常、ES 可检索）'
        : files.length > 0
          ? '（本地关键词未命中；可换 query 或检查 KNOWLEDGE_ROOT）'
          : '';
    }
    console.log(
      '[aiContext]',
      'roleId:',
      smokeRole,
      'query:',
      JSON.stringify(userMsg),
      'system chars:',
      ctx.system.length,
      'rag hits:',
      ctx.hits.length,
      'userContent chars:',
      ctx.userContent.length,
      ragHint,
    );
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
