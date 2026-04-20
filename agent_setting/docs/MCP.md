# MCP 调试（知识库 + 提示词）

已在项目中安装 `@modelcontextprotocol/sdk`，并提供 **stdio MCP 服务**：`mcp/interview-knowledge-mcp.js`。

## 与 AI_Interviewer（Java）的关系

- **建库**：`POST /knowledge-document/upload-batch` 上传 `.zip`（内为 `.md`）→ MySQL + Elasticsearch。
- **统一检索 API**：`POST /knowledge-document/rag-search`（JSON：`query`、`limit`、`improveQuery`）— 与面试链路相同的 **查询改写 + ES 混合检索**。
- **MCP `knowledge_search`**：在 `agent_setting/.env` 中配置 **`AI_INTERVIEWER_BASE_URL`** 时，会调用上述 **rag-search**；配置 **`RAG_USE_LOCAL_FILES=true`** 或未配置基址时，才使用本地 `knowledges/` **关键词** 扫描。
- **`knowledge_stats`**：返回 `ragBackend`（`java` \| `local`）、本地目录配置与本地已索引文件数；Java 模式下本地文件数仅供参考。

## 工具一览（Tools）

| 工具名 | 作用 |
|--------|------|
| `knowledge_search` | Java 模式：rag-search；本地模式：`knowledges/` 关键词 |
| `knowledge_stats` | `ragBackend`、本地根目录与 `indexedFileCount` 等 |
| `list_prompts` | 列出 `prompts/*.md` |
| `get_prompt` | 读取指定提示词全文 |
| `build_ai_context` | 系统提示词 + RAG（与 `knowledge_search` 同源：Java 或本地） |

## 提示词模板（MCP Prompts）

协议中 Prompt 消息仅支持 `user` / `assistant` 角色，因此 `interview_with_rag` 将 **系统提示 + 知识库 + 候选人陈述** 合并为 **一条 `user` 消息**，便于在客户端里一键插入对话。

| Prompt 名 | 参数 | 说明 |
|-----------|------|------|
| `interview_with_rag` | `userMessage`（必填）, `promptName?`, `ragLimit?` | 检索并组装单条 user（Java 或本地，取决于 `.env`） |

## 自检（不挂 MCP）

在 `agent_setting` 目录执行：

```bash
npm run check:ai
```

会打印 `ragBackend`、本地索引数量、提示词列表，并试跑 `buildInterviewContext`。

## Cursor 中配置

在 Cursor **Settings → MCP**（或编辑用户级 `mcp.json`）中增加：

```json
{
  "mcpServers": {
    "interview-knowledge": {
      "command": "node",
      "args": ["D:/Desktop/interview_agent/agent_setting/mcp/interview-knowledge-mcp.js"],
      "cwd": "D:/Desktop/interview_agent/agent_setting"
    }
  }
}
```

将路径改为你本机 `agent_setting` 的绝对路径。保存后重启 MCP 或 Cursor。

## 环境变量（可选）

在 `agent_setting/.env` 中可配置：

| 变量 | 说明 |
|------|------|
| `AI_INTERVIEWER_BASE_URL` | 若设置（如 `http://localhost:8080`），MCP/Express RAG 调用 **`/knowledge-document/rag-search`** |
| `RAG_USE_LOCAL_FILES` | 设为 `true` 强制本地关键词，不调用 Java |
| `RAG_JAVA_TIMEOUT_MS` | Java 请求超时（毫秒），默认 `120000` |
| `RAG_JAVA_IMPROVE_QUERY` | `true`/`false`，是否先改写查询（与 Java 面试一致），默认 `true` |
| `KNOWLEDGE_ROOT` | **本地**知识库根目录，默认 `agent_setting/knowledges` |
| `KNOWLEDGE_EXT` | 索引扩展名，默认 `.md,.txt` |
| `KNOWLEDGE_MAX_FILES` | 最多索引文件数，默认 `2000` |
| `KNOWLEDGE_MAX_FILE_KB` | 单文件最大 KB，默认 `256` |
| `KNOWLEDGE_IGNORE_DIRS` | 忽略的目录名，逗号分隔 |
| `KNOWLEDGE_CACHE_TTL_MS` | 文件列表缓存毫秒，默认 `120000` |

> 若 `knowledges` 下包含大型源码树（如完整 Spring），请 **仅扩展 `.md,.txt`** 或把精修文档放到单独子目录并设置 `KNOWLEDGE_ROOT`，避免索引过慢。

## HTTP 调试（Express）

以下为 **Node**（默认端口见 `PORT`）。**ZIP 上传与 ES 面试**在 **AI_Interviewer**，不在此列表。

服务启动后（默认端口见 `PORT`）：

- `GET /api/knowledge/stats`
- `POST /api/knowledge/search` — JSON `{ "query": "Spring Bean", "limit": 10 }`（已配置 `AI_INTERVIEWER_BASE_URL` 时走 Java，响应含 `backend` 字段）
- `GET /api/ai/prompts`
- `GET /api/ai/prompts/interview-coach`
- `POST /api/ai/debug-context` — JSON `{ "userMessage": "什么是 IoC", "promptName": "interview-coach" }`
- `GET /api/ai/llm-config` — 检查是否可调用大模型
- `POST /api/ai/chat` — 完整链路（需配置 `LLM_MODEL` + `api_key`）

提示词列表默认 **不包含** `README.md`（可用环境变量 `PROMPTS_LIST_IGNORE` 调整）。

## 命令行验证 MCP 进程

```bash
cd agent_setting
npm run mcp
```

无报错即表示进程已起（stdio 会等待客户端连接，终端看似「卡住」属正常）。
