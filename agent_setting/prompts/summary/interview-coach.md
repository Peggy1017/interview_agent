# 模拟面试教练（兼容入口）

**业务已按岗位拆分提示词；本文件仅作入口说明。** 默认流程下 **`aiContext.js`** 会加载 **`interview-coach-web.md` / `interview-coach-java.md`** 后 **追加** **`interview-coach-shared.md`**（共通条款，避免两岗重复）；再在每轮 **finalize** 时追加 **【本场岗位锁定】**、**【阶段】**、**【行文习惯】**、**【输出约定】** 等。收尾轮（`interviewCompleted`）优先并入 **feedback.md**，再按岗位追加一句技术分落点；缺文件时用 `feedback-web.md` / `feedback-java.md` 备用。行末 JSON 的 `phase` 须与【阶段】一致。

- **Java 后端** → **`interview-coach-java.md`** + **`interview-coach-shared.md`**（默认 `aiId=interview-coach` 且 `roleId=java_backend`）。
- **Web 前端** → **`interview-coach-web.md`** + **`interview-coach-shared.md`**（`roleId=web_frontend`）。

**Node / Express 路径**：知识库 RAG（`aiContext.js`）仅检索本地 `knowledges/` 下对应子目录：

- 后端：`knowledges/java_backend/`
- 前端：`knowledges/web_frontend/`

若面试走 **AI_Interviewer**，检索来自 **Elasticsearch**（由 **`POST /knowledge-document/upload-batch`** 上传 ZIP 建库），与上述目录无自动同步。

若直接指定其它 `aiId`（自定义文件名），则不再自动按岗位切换，仍以你指定的提示词为准。

