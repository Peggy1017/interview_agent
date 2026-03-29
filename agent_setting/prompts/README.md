# 提示词目录

- 将 **系统提示词** 保存为 `*.md` 文件，例如：`interview-coach.md`。
- 在代码或 MCP 中通过 **文件名（可带或不带 `.md`）** 加载。
- 修改后 **无需重启** Express（下次读取即可）；MCP 进程若已缓存，需重启 MCP 客户端连接。

推荐文件：

| 文件 | 用途 |
|------|------|
| `interview-coach-java.md` | **Java 后端** 模拟面试（`roleId=java_backend`，默认 `aiId=interview-coach` 时选用） |
| `interview-coach-web.md` | **Web 前端** 模拟面试（`roleId=web_frontend`） |
| `interview-coach.md` | 说明入口，指向上述两份 |
| `feedback-java.md` / `feedback-web.md` | 收尾打分（各岗位）；缺省时回退 `feedback.md` |

知识库请放入 `knowledges/java_backend/` 与 `knowledges/web_frontend/`，RAG 按岗位隔离检索。
