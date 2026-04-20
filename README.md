# interview_agent

面试陪练应用：前端为 **Expo / React Native**（`interview_agent/`），后端为 **Express + MongoDB + Socket.IO**（`agent_setting/`），含本地知识库与 AI 对话能力。

更完整的“开源代码与组件使用情况说明 / 作品安装说明 / 设计思路 / 重点难点”见：

- [`docs/PROJECT_OVERVIEW.md`](docs/PROJECT_OVERVIEW.md)

## 环境要求

- [Node.js](https://nodejs.org/)（建议 **LTS**，如 20.x）
- **npm**（随 Node 安装）
- **MongoDB**：本地实例或 [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) 连接串
- 大模型：支持 **OpenAI 兼容接口**（如阿里云 DashScope、火山方舟等），需在环境变量中配置密钥与模型名

可选：真机调试时需与电脑同一局域网；Android 模拟器访问本机后端常用 `http://10.0.2.2:3000`。

## 仓库结构

| 目录 | 说明 |
|------|------|
| `interview_agent/` | Expo 客户端（`npm start` 启动） |
| `agent_setting/` | Node 后端（`npm start`，默认端口 `3000`） |
| `AI_Interviewer/AI_Interviewer/` | Java（Spring Boot）RAG：建库（zip→Mongo+ES）、统一检索、面试 SSE（可选但推荐） |

## 安装与运行

### 1. 后端 `agent_setting`

```powershell
cd D:\Desktop\interview_agent\agent_setting
copy .env.example .env
# 用编辑器打开 .env，填写 MONGODB_URI、端口、以及 api_key / LLM_API_KEY、LLM_BASE_URL、LLM_MODEL 等
npm install
npm start
```

自检（可选）：

```powershell
npm run check:ai
```

详细 API、MCP、知识库变量见 [`agent_setting/README.md`](agent_setting/README.md)。

### 2. 前端 `interview_agent`

```powershell
cd D:\Desktop\interview_agent\interview_agent
copy .env.example .env
# 设置 EXPO_PUBLIC_API_BASE_URL 为后端地址，例如 http://你的电脑局域网IP:3000
npm install
npm start
```

在终端按 `w` 打开 Web，或用手机 Expo Go 扫描二维码（需与电脑网络可达）。

### 3. （可选但推荐）Java RAG + Elasticsearch：`AI_Interviewer`

当你希望获得更好的检索效果（BM25 + 向量 + RRF 融合）并让面试与检索“同源一致”时，建议启用该服务。

- 准备：JDK 17、Elasticsearch、以及 Java 的 `application-dev.yml` 中对应的 MongoDB/ES/大模型配置（或用环境变量覆盖）。
- 启动（示例）：

```powershell
cd D:\Desktop\interview_agent\AI_Interviewer\AI_Interviewer
mvn spring-boot:run
```

然后在 `agent_setting/.env` 中设置：

```text
AI_INTERVIEWER_BASE_URL=http://localhost:8080
```

启用后：

- Node 的知识库检索会调用 `POST /knowledge-document/rag-search`
- 可通过 Node 转发 `POST /api/knowledge/upload-zip`（multipart 字段名 `file`）调用 Java `upload-batch` 建库

### 3. 不要提交的文件

- 任意目录下的 **`.env`**（仅保留并提交 **`.env.example`**）
- **`node_modules/`**、**`.expo/`** 等（已在根目录 `.gitignore` 中忽略）
- **`agent_setting/knowledges/`**：本地知识库原文**不随仓库上传**；clone 或换电脑后请在本机自行创建该目录并放入 `.md` / `.txt` 等（或从你自己的备份拷贝），否则 RAG 检索内容为空。

### 4. 若 `knowledges` 曾被加入过 Git（改为忽略后需从索引移除）

在仓库根目录执行一次：

```powershell
cd D:\Desktop\interview_agent
git rm -r --cached agent_setting/knowledges
git add .gitignore
git commit -m "Stop tracking agent_setting/knowledges"
```

## Windows：`git add` 报 Filename too long

若除 `knowledges` 外仍有超长路径报错，可在仓库根目录执行：`git config core.longpaths true`（或加 `--global`）。仍失败时可开启 Windows **开发人员模式**后再试。

## 推送到 GitHub（首次）

在仓库根目录执行（将远程改为你自己的仓库 URL）：

```powershell
cd D:\Desktop\interview_agent
git init
git add .
git commit -m "Initial commit: Expo client + Express backend"
git branch -M main
git remote add origin https://github.com/Peggy1017/interview_agent.git
git push -u origin main
```

若已登录 GitHub CLI 或已配置凭据，推送会提示输入或使用已保存的令牌。若仓库已有 README 等非空内容，可能需要先 `git pull origin main --allow-unrelated-histories` 再推送。
