# 模拟面试教练（兼容入口）

**业务已按岗位拆分提示词，请勿在本文件中堆砌混合岗位指令。** 正式流程（自我介绍→项目延伸→深挖→场景→实战→收尾）写在各岗文件中；服务端还会按轮次追加简短「阶段」提醒。

- **Java 后端** → **`interview-coach-java.md`**（默认 `aiId=interview-coach` 且 `roleId=java_backend`）。
- **Web 前端** → **`interview-coach-web.md`**（`roleId=web_frontend`）。

知识库 RAG 仅检索对应子目录：

- 后端：`knowledges/java_backend/`
- 前端：`knowledges/web_frontend/`

若直接指定其它 `aiId`（自定义文件名），则不再自动按岗位切换，仍以你指定的提示词为准。
