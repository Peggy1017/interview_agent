# 提示词目录

- 将 **系统提示词** 保存为 `*.md` 文件，例如：`interview-coach.md`。
- 在代码或 MCP 中通过 **文件名（可带或不带 `.md`）** 加载。
- 修改后 **无需重启** Express（下次读取即可）；MCP 进程若已缓存，需重启 MCP 客户端连接。
- **列表 API**（`/api/ai/prompts`、MCP 列表）默认忽略 `README.md`、`CHANGELOG.md`、`base_prompt.md`。环境变量 `PROMPTS_LIST_IGNORE`（逗号分隔）若 **未设置** 则用上述默认；若 **已设置** 则只忽略所列文件（请自行把仍需排除的文档一并写上）。`base_prompt.md` 可 **`getPromptText('base_prompt')` 单独读取**，但不出现在列表里，避免误选为面试模板。
- **语法检查**（Windows PowerShell 5.x）：请分行执行，例如 `node --check lib/aiContext.js`；或使用 `cmd /c "node --check a.js && node --check b.js"`。

推荐文件：

| 文件 | 用途 |
|------|------|
| `interview-coach-java.md` / `interview-coach-web.md` | 各岗 **专条**；运行时由 `aiContext.js` 再追加 **`interview-coach-shared.md`** |
| `interview-coach-shared.md` | 模拟面试 **共通** 条款（追问节奏、阶段 JSON、收尾等） |
| `interview-coach.md` | 说明入口，指向上述文件与加载顺序 |
| `learn-practice-formula-shared.md` | 练习 **八维与 0.8/0.2 合成**（单题评分与练习总结共用） |
| `learn-practice-grade-*-*.md` + `formula` + `learn-practice-grade-shared.md` | 练习 **单题评分**：专条 + 公式 + 0 分规则与 JSON |
| `learn-practice-summary.md` + `learn-practice-formula-shared.md` | 练习 **总评** |
| `learn-practice-questions-*-*.md` + `learn-practice-questions-shared.md` | 练习 **出题**：专条 + 共通 |
| `feedback.md` | 收尾综合评分主文件；再按岗追加短句；缺省时加载 `feedback-web.md` / `feedback-java.md`（**专条**）并追加 **`feedback-fallback-shared.md`**（雷达与评分模板） |

**本地调试**：知识库可放入 `knowledges/java_backend/` 与 `knowledges/web_frontend/`，由 `aiContext.js` 按岗位路径前缀做关键词 RAG。

**正式环境**：与 **AI_Interviewer** 对齐时，用 **`POST /knowledge-document/upload-batch`** 上传含 `.md` 的 **ZIP** 写入 **MySQL + Elasticsearch**；App 侧模拟面试流式回复走 **`POST /interview-message/chat`**（SSE），检索为 ES **全文 + 向量混合**，与上述本地目录无自动同步。

`base_prompt.md` 为编写/审阅其它 prompts 时的风格约定，**不**由服务端自动加载。
