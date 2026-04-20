# agent_setting（后端 + AI 调试）

Express + MongoDB + Socket.IO，并集成 **Markdown 提示词**、**RAG（默认同源 Java + ES，可回落本地文件）**、**MCP（stdio）**。

## RAG 知识库

在 `.env` 中设置 **`AI_INTERVIEWER_BASE_URL`**（如 `http://localhost:8080`）后，`lib/knowledge.js`、`/api/knowledge/search`、`/api/ai/*` 的 RAG、MCP `knowledge_search` 均会调用 **`POST /knowledge-document/rag-search`**（查询改写 + ES 混合检索 + MySQL 整篇文档），与 **`/interview-message/chat`** 内检索一致。设置 **`RAG_USE_LOCAL_FILES=true`** 或未配置基址时，仍使用本地 `knowledges/` 关键词；本地模式下若岗位子目录无文件会回退全库扫描。

| 能力 | 说明 |
|------|------|
| **建库** | Java：`POST /knowledge-document/upload-batch`，`file` = `.zip`（内为 `.md`）→ MySQL + ES `markdown_doc` |
| **仅检索（给 Node/MCP 用）** | Java：`POST /knowledge-document/rag-search`，JSON `query` / `limit` / `improveQuery` |
| **流式面试** | Java：`POST /interview-message/chat`（SSE） |
| **本地兜底** | `knowledges/` + `RAG_USE_LOCAL_FILES=true` 或未配置 `AI_INTERVIEWER_BASE_URL` |

端口见 `AI_Interviewer/.../application-dev.yml`（常见 **8080**）。详见 `.env.example`。

## 目录结构

```
agent_setting/
├── index.js              # 主服务入口（REST + Socket.IO）
├── .env                  # 环境变量（勿提交密钥）
├── lib/
│   ├── knowledge.js      # RAG 入口：Java rag-search 或本地关键词
│   ├── java-rag.js       # 调用 AI_Interviewer /knowledge-document/rag-search
│   ├── prompts.js        # 读取 prompts/*.md
│   └── aiContext.js      # 组装 system + RAG 片段
├── prompts/              # 可编辑的系统提示词（.md）
│   └── interview-coach.md
├── knowledges/           # 本地调试用知识原文（默认只索引 .md / .txt；正式库见 Java 上传）
├── mcp/
│   └── interview-knowledge-mcp.js   # MCP stdio 服务
├── scripts/
│   └── check-ai-setup.js # 自检（不启动 MCP）
└── docs/
    └── MCP.md            # Cursor 配置与工具说明
```

## 常用命令

| 命令 | 说明 |
|------|------|
| `npm start` | 启动 HTTP 服务（`PORT`，默认 3000） |
| `npm run mcp` | 启动 MCP（stdio，供 Cursor 子进程挂接；终端会「挂起」属正常） |
| `npm run check:ai` | 检查知识库索引与提示词、`buildInterviewContext` 是否正常 |

## HTTP（调试）

以下为 **Node 服务**（默认 `PORT`，如 3000）。**Elasticsearch / 上传 ZIP** 在 **AI_Interviewer** 中，不在此端口。

- `GET /api/knowledge/stats`
- `POST /api/knowledge/search` — `{ "query": "关键词", "limit": 10 }`
- `GET /api/ai/prompts`（已自动排除 `README.md` 等，见 `PROMPTS_LIST_IGNORE`）
- `GET /api/ai/prompts/interview-coach`
- `POST /api/ai/debug-context` — `{ "userMessage": "...", "promptName": "interview-coach" }` → 返回 `system`、`ragBlock`、`hits`、`userContent`
- `GET /api/ai/llm-config` — 是否已配置密钥与 `LLM_MODEL`（不返回密钥）
- `POST /api/ai/chat` — **端到端**：先 RAG 再调大模型；需在 `.env` 配置 **`api_key` 或 `LLM_API_KEY`** 以及 **`LLM_MODEL`**（方舟控制台推理接入点 ID）
- `POST /api/ai/chat/stream` — 同上 body，**SSE** 流式：`delta`（正文）、`thinking`（**仅当模型在流里返回推理片段时**，如 DeepSeek-R1 类、`delta.reasoning_content`）；普通对话模型通常只有 `delta`，没有「思考过程」。流结束后写入 Mongo 的仍是**实时生成的正文**（不是事先存好的整段），`thinking` 若有则一并入库，历史接口会带回。

示例（**Linux / Git Bash / macOS**）：

```bash
curl -s -X POST http://localhost:3000/api/ai/chat -H "Content-Type: application/json" -d "{\"userMessage\":\"简述 Spring IoC\",\"ragLimit\":5}"
```

**PowerShell** 里 `curl` 是 `Invoke-WebRequest` 的别名，请用：

```powershell
Invoke-RestMethod -Uri "http://localhost:3000/api/ai/chat" -Method POST -ContentType "application/json" -Body '{"userMessage":"什么是 Spring IoC？","ragLimit":5}'
```

或使用真实 `curl.exe`：

```powershell
curl.exe -s -X POST http://localhost:3000/api/ai/chat -H "Content-Type: application/json" -d "{\"userMessage\":\"什么是 Spring IoC？\",\"ragLimit\":5}"
```

## MCP

依赖：`@modelcontextprotocol/sdk`（已写入 `package.json`）。

- **Tools**：`knowledge_search`、`knowledge_stats`、`list_prompts`、`get_prompt`、`build_ai_context`
- **Prompts**：`interview_with_rag`（系统提示词 + **本地** RAG + 候选人陈述拼成一条 user 消息）

详见 **[docs/MCP.md](./docs/MCP.md)**。

## 环境变量（知识库）

见根目录 `.env.example`。`KNOWLEDGE_*` 仅影响 **本地** `knowledges/` 扫描与 MCP/Express 调试 RAG；**生产形态**的向量与全文索引以 Java 上传与 ES 为准。若本地 `knowledges` 体积极大，请缩小 `KNOWLEDGE_EXT` 或单独指定 `KNOWLEDGE_ROOT`。
