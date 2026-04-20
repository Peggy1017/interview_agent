# 项目开源代码与组件使用说明

本仓库是一个「面试陪练 / 个人成长」应用的完整实现，采用 **三层架构**：

- **移动端/网页端**：`interview_agent/`（Expo / React Native / expo-router）
- **业务后端**：`agent_setting/`（Node.js / Express / MongoDB / Socket.IO / SSE）
- **知识库与检索后端（可选但推荐）**：`AI_Interviewer/AI_Interviewer/`（Spring Boot / LangChain4j / Elasticsearch，负责建库、混合检索与面试 SSE）

---

## 开源代码结构概览

- **`interview_agent/`**：App 客户端（Expo Router 路由在 `interview_agent/app/`）
  - 典型页面：模拟面试、历史记录、报告、个性化提升（雷达图/薄弱点/岗位练习）、个人中心、角色选择等
  - 典型组件：`components/app/app-header.tsx`（统一顶部栏）、`components/ui/*`（按钮/卡片/图标等）、`components/learn/*`（雷达图等）

- **`agent_setting/`**：Node 业务后端（主要入口 `agent_setting/index.js`）
  - **用户与会话**：MongoDB（`mongoose`）存储用户、面试会话 `InterviewConversation`、轮次 `InterviewTurn`、岗位练习 `LearnPracticeSession`、Todo 等
  - **AI 与知识库**：`lib/aiContext.js` + `lib/knowledge.js` + `lib/llm.js` 组装提示词/RAG/对话
  - **流式返回**：SSE（`/api/ai/chat/stream`、`/api/ai/interview/voice-stream`）
  - **实时聊天**：Socket.IO（私信、在线用户）
  - **MCP（stdio）**：`mcp/interview-knowledge-mcp.js`（供 Cursor/Agent 调试知识库与提示词）

- **`AI_Interviewer/AI_Interviewer/`**：Java RAG 与面试服务（Spring Boot 3）
  - **建库**：`POST /knowledge-document/upload-batch`（上传 `.zip`，递归扫描 `.md`，MongoDB 存全文，ES 存切片+向量）
  - **统一检索**：`POST /knowledge-document/rag-search`（可做查询改写 + ES 混合检索 + 回表取整篇文档）
  - **面试流式**：`POST /interview-message/chat`（SSE；在流中先检索再调用大模型）

---

## 组件 / 依赖使用情况（按端划分）

### 前端（`interview_agent/`）

- **核心框架**：Expo、React、React Native、TypeScript
- **路由**：`expo-router`（文件路由）
- **导航**：`@react-navigation/*`
- **常用能力**：
  - `@react-native-async-storage/async-storage`：本地存储（如登录态/缓存）
  - `expo-av`：音频（录音/播放相关）
  - `expo-document-picker`、`expo-image-picker`：选择文件/图片
  - `react-native-svg`：矢量图（雷达图等可视化）

### Node 后端（`agent_setting/`）

- **Web 框架**：Express（REST API）
- **数据库**：MongoDB + Mongoose（用户、会话、练习记录等）
- **实时通信**：Socket.IO（在线用户/私信）
- **流式**：SSE（服务端分片推送 `delta`/`thinking`/`done` 事件）
- **文件处理**：
  - `multer`：multipart 上传（语音、简历文档、知识库 zip 转发等）
  - `pdf-parse` / `mammoth` / `word-extractor`：PDF/Word 文本抽取
- **MCP**：`@modelcontextprotocol/sdk`（stdio MCP server）
- **配置**：`dotenv`

### Java RAG（`AI_Interviewer/AI_Interviewer/`）

- **框架**：Spring Boot 3（Web / Validation）
- **数据库**：Spring Data MongoDB（知识文档全文、配置亦可与 Node 共用 URI）
- **搜索与向量**：Elasticsearch Java Client（KNN + BM25 + RRF 融合）
- **LLM/RAG 框架**：LangChain4j（含 DashScope/Ollama starter 等）
- **工具库**：
  - Hutool / Commons-IO：zip 解压、文件遍历等
  - Fastjson：JSON 工具（项目中存在依赖）

---

## 作品安装与运行说明

### 1) 最小可运行（前端 + Node）

- **准备环境**
  - Node.js（建议 LTS，如 20.x）
  - MongoDB（本地或 Atlas）

- **启动后端（Node）**

```bash
cd agent_setting
cp .env.example .env
# 编辑 .env：至少填 MONGODB_URI，按需填 LLM_* / api_key / DASHSCOPE_API_KEY
npm install
npm start
```

- **启动前端（Expo）**

```bash
cd interview_agent
cp .env.example .env
# 编辑 .env：EXPO_PUBLIC_API_BASE_URL 指向后端，例如 http://192.168.x.x:3000
npm install
npm start
```

> 真机调试要求手机与电脑网络可达；Android 模拟器访问本机后端常用 `http://10.0.2.2:3000`。

### 2) 推荐形态（前端 + Node + Java + Elasticsearch）

在“最小可运行”的基础上，再启用 Java RAG：

- **准备环境**
  - JDK 17
  - Elasticsearch（8/9 皆可；项目依赖为 `elasticsearch-java` 9.x 客户端）

- **启动 Java 服务**

```bash
cd AI_Interviewer/AI_Interviewer
# 方式 A：用 IDE 直接运行 Spring Boot
# 方式 B：mvn spring-boot:run（确保本机有 Maven）
mvn spring-boot:run
```

然后在 `agent_setting/.env` 中设置：

- `AI_INTERVIEWER_BASE_URL=http://localhost:8080`

此时 Node 的 `lib/knowledge.js` 会自动切到 **Java rag-search（ES 混合检索）**，并且当 Node 配置为使用 Java 面试时，会把面试 SSE 转发到 Java（实现“检索与面试同源”）。

### 3) 知识库导入（Java 建库）

将你的 Markdown 文档打包为 `.zip`（可包含任意子目录结构、图片引用），上传到：

- `POST /knowledge-document/upload-batch`（Java）

或通过 Node 转发接口（需要先配置 `AI_INTERVIEWER_BASE_URL`）：

- `POST /api/knowledge/upload-zip`（Node，multipart 字段名 `file`）

---

## 设计思路（架构与数据流）

### 总体目标

- **业务体验**：提供“模拟面试 → 多轮对话 → 结束报告 → 成长分析/薄弱项 → 岗位练习”的闭环
- **工程目标**：在不依赖重型云服务的前提下，支持本地快速跑通；同时提供可扩展的 RAG/ES 方案

### 核心数据流（简化）

- **客户端** 发起对话（文本或语音）
- **Node 后端**：
  - 读取用户偏好（轮数/语言/反馈模式）
  - 组装提示词与历史上下文
  - 调用 RAG（优先 Java/ES；否则本地文件关键词兜底）
  - 调用大模型并 **SSE 流式**返回
  - 将对话轮次落库（MongoDB），用于历史/报告/成长分析
- **Java（可选）**：
  - 建库：Markdown（含图片）→ 图文转换 → 标题切片 → 向量化 → ES 索引
  - 检索：查询改写 → BM25 + KNN → RRF 融合 → 回表取整篇文档/片段
  - 面试：在 SSE 链路中内置检索，将检索结果作为上下文注入模型

---

## 设计重点与难点（以及解决方式）

### 1) RAG “同源一致性”与“双后端兜底”

- **难点**：开发期希望“无 ES 也能跑”，上线/展示又希望“检索效果更好、与面试链路一致”
- **方案**：
  - `agent_setting/lib/knowledge.js` 统一入口：优先 Java `rag-search`，否则本地 `knowledges/` 关键词检索
  - 本地检索做了 **路径加权 + 内容子串命中**，并提供可控的 `KNOWLEDGE_*` 限制，避免扫描过大目录

### 2) 混合检索融合（BM25 + 向量）与可解释排序

- **难点**：仅全文检索容易错过语义相近内容，仅向量检索又可能带来“语义近但不精确”的片段
- **方案**：Java `ElasticService` 采用 **RRF（Reciprocal Rank Fusion）** 融合两路结果，并设置：
  - 相似度阈值（过滤低质量向量命中）
  - 最大候选数与返回条数（控制延迟与召回质量）

### 3) Markdown 知识库建库：图片引用、切片边界、结构污染

- **难点**：Markdown 中常有架构图/流程图；如果不处理，RAG 上下文会缺关键信息  
  另外，把图片描述“原样”插回 Markdown 时可能引入 `#` 标题，破坏后续按标题切片的层级栈
- **方案**：`MarkdownProcessorService`
  - 先做 **图文转换**（本地图片或 URL → 视觉模型描述）
  - 再按标题层级做 **结构化切片**
  - 对图片描述做 **降级清洗**（移除行首 `#`），避免切片结构被污染

### 4) zip 上传兼容（Windows GBK vs UTF-8）

- **难点**：Windows 系统压缩包常见 GBK 文件名编码，Linux/macOS 常用 UTF-8，直接解压易乱码或失败
- **方案**：Java `safeUnzip` 先尝试 UTF-8，失败后回退 GBK，并将 multipart 流落到临时文件避免“流只能读一次”

### 5) SSE 流式输出与“thinking”兼容

- **难点**：不同 OpenAI-兼容模型的流式字段差异大；推理模型可能返回 reasoning/thinking，普通模型没有
- **方案**：Node SSE 协议统一抽象为三类事件：
  - `delta`：正文片段
  - `thinking`：推理片段（若模型提供则透传并可入库）
  - `done`：收尾（fullText、conversationId、hits、ragIntent 等）

### 6) MCP（stdio）调试的工程约束

- **难点**：stdio 模式 stdout 是协议通道，不能随意打日志；同时希望在 Cursor 内可快速调试提示词与检索
- **方案**：`mcp/interview-knowledge-mcp.js` 严格将调试日志打到 `stderr`，并提供工具：
  - `knowledge_search / knowledge_stats / list_prompts / get_prompt / build_ai_context`

---

## 进一步阅读

- 根 `README.md`：快速启动（前端 + Node）
- `agent_setting/README.md`：后端 API、RAG/MCP 细节
- `agent_setting/docs/MCP.md`：Cursor MCP 配置与工具说明

