#!/usr/bin/env node
/**
 * MCP（stdio）：提示词 + 知识检索。若配置了 AI_INTERVIEWER_BASE_URL，knowledge_search 走 Java
 * /interview-message/chat（Java 侧内部检索 + SSE 聚合）；
 * 否则扫描 knowledges/ 关键词。注意：stdio 下勿向 stdout 打日志；调试用 console.error。
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const z = require('zod/v4');

const knowledge = require('../lib/knowledge');
const prompts = require('../lib/prompts');
const { buildInterviewContext } = require('../lib/aiContext');

const server = new McpServer({
  name: 'interview-knowledge',
  version: '1.0.0',
});

server.registerTool(
  'knowledge_search',
  {
    title: '搜索知识库',
    description:
      '已配置 AI_INTERVIEWER_BASE_URL 时调用 Java /interview-message/chat（ES 混合检索）；否则本地 knowledges 关键词。',
    inputSchema: {
      query: z.string().describe('检索关键词或短句'),
      limit: z.number().int().min(1).max(50).optional().describe('返回条数，默认 12'),
    },
  },
  async ({ query, limit }) => {
    const r = await knowledge.searchKnowledge(query, { limit: limit ?? 12 });
    const text = JSON.stringify(
      {
        backend: r.backend,
        root: r.root,
        totalIndexed: r.totalIndexed,
        hits: r.hits,
      },
      null,
      2,
    );
    return { content: [{ type: 'text', text }] };
  },
);

server.registerTool(
  'knowledge_stats',
  {
    title: '知识库索引统计',
    description: 'ragBackend（java|local）、本地文件索引配置与当前本地文件数；Java 模式下本地文件数仅作参考。',
  },
  async () => {
    const cfg = knowledge.getStatsSync();
    const files = await knowledge.getIndexedFiles();
    const text = JSON.stringify(
      { ...cfg, indexedFileCount: files.length },
      null,
      2,
    );
    return { content: [{ type: 'text', text }] };
  },
);

server.registerTool(
  'list_prompts',
  {
    title: '列出提示词文件',
    description: '列出 prompts 目录下所有 .md 提示词文件名。',
  },
  async () => {
    const names = await prompts.listPromptNames();
    return { content: [{ type: 'text', text: names.join('\n') || '(empty)' }] };
  },
);

server.registerTool(
  'get_prompt',
  {
    title: '读取提示词内容',
    description: '按名称读取 prompts 目录中的 markdown 提示词全文。',
    inputSchema: {
      name: z.string().describe('提示词名，如 interview-coach 或 interview-coach.md'),
    },
  },
  async ({ name }) => {
    const text = await prompts.getPromptText(name);
    return { content: [{ type: 'text', text }] };
  },
);

server.registerTool(
  'build_ai_context',
  {
    title: '组装调试上下文',
    description: '合并系统提示词 + 与用户消息相关的本地文件知识库片段，便于对接大模型调试（非 ES RAG）。',
    inputSchema: {
      userMessage: z.string().describe('用户或候选人上一句输入，用于检索知识库'),
      promptName: z.string().optional().describe('提示词名，默认 interview-coach'),
      ragLimit: z.number().int().min(1).max(20).optional(),
    },
  },
  async ({ userMessage, promptName, ragLimit }) => {
    const ctx = await buildInterviewContext({
      userMessage,
      promptName,
      ragLimit,
    });
    const text =
      `## SYSTEM PROMPT\n\n${ctx.system}\n\n## RAG BLOCK\n\n${ctx.ragBlock || '(无检索结果)'}\n\n## USER MESSAGE (for API)\n\n${ctx.userContent || ''}\n`;
    return { content: [{ type: 'text', text }] };
  },
);

/** MCP Prompts：供客户端「插入提示词」时使用（角色仅 user | assistant） */
server.registerPrompt(
  'interview_with_rag',
  {
    title: '模拟面试（含本地知识库检索）',
    description:
      '读取 prompts 中的系统提示词，按候选人陈述检索本地 knowledges，拼成一条 user 消息。生产环境面试+RAG 请对接 Java /interview-message/chat。',
    argsSchema: {
      userMessage: z.string().describe('候选人上一句陈述或你的追问上下文'),
      promptName: z.string().optional().describe('提示词文件名（不含路径），默认 interview-coach'),
      ragLimit: z.number().int().min(1).max(15).optional().describe('知识库片段条数，默认 6'),
    },
  },
  async ({ userMessage, promptName, ragLimit }) => {
    const ctx = await buildInterviewContext({
      userMessage,
      promptName,
      ragLimit,
    });
    const text = `### 系统提示词\n${ctx.system.trim()}\n\n### 知识库与候选人输入\n${ctx.userContent.trim()}`;
    return {
      description: '单条 user（MCP 仅支持 user/assistant）；HTTP /api/ai/chat 会使用标准 system+user',
      messages: [{ role: 'user', content: { type: 'text', text } }],
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(
    '[interview-knowledge-mcp] stdio ready; knowledge root:',
    knowledge.getConfig().root,
  );
}

main().catch((err) => {
  console.error('[interview-knowledge-mcp] fatal:', err);
  process.exit(1);
});
