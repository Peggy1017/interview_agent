# 连接本机后端（agent_setting）

## 1. 启动后端

```bash
cd ../agent_setting
node index.js
```

## 2. 配置 Expo 环境变量

在 **`interview_agent/.env`**（可复制 `.env.example`）中设置：

```env
EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:3000
```

- **iOS 模拟器 / Web**：`127.0.0.1` 通常可用。  
- **Android 模拟器**：常用 `http://10.0.2.2:3000`。  
- **真机**：改为电脑的 **局域网 IP**，例如 `http://192.168.1.8:3000`（手机与电脑同一 Wi‑Fi；不要用 `localhost`）。

修改 `.env` 后请 **重启** `npx expo start`。

## 3. 行为说明

- 若设置了 `EXPO_PUBLIC_API_BASE_URL`，模拟面试页会调用 **`POST /api/ai/chat`**，并带上 **`userId`**（AsyncStorage 中的用户名，未登录为 `guest`）、**`conversationId`**（续写会话）、**`aiId`**（默认 `EXPO_PUBLIC_AI_ID` 或 `interview-coach`，对应后端 `prompts/*.md`）。
- 服务端会按 **MongoDB 中该会话的历史消息** 拼进大模型上下文，并 **写入本轮 user/assistant**。
- 右上角 **新对话** 会清空本地会话 id，下一轮将创建新的后端会话。
- 若未设置 Base URL，则尝试 `EXPO_PUBLIC_OPENAI_API_KEY` 直连 OpenAI；都没有则使用本地题库引擎的纯规则回复。

## 4. 相关 REST（便于调试）

**面试会话**

- `GET /api/interviews/conversations?userId=用户名`
- `GET /api/interviews/conversations/:id/messages?userId=用户名`

**账号与个人中心（MongoDB `users` 集合）**

- `POST /auth/register` — body: `{ username, email, password, targetRoleId? ('java_backend'|'web_frontend'), interviewPrefs? }`；未传岗位时默认 `java_backend`，未传偏好时使用默认面试偏好并写入 MongoDB；返回与 `User` 文档一致（含 `targetRoleId`、`interviewPrefs` 等）
- `POST /auth/login` — body: `{ username, password }`，返回同上（与 MongoDB 同步）
- `GET /api/users/:username/profile` — 返回完整个人资料（与 `users` 集合字段一致）
- `PATCH /api/users/:username/profile` — body: `{ targetRoleId?, interviewPrefs?, email?, motto?, currentTheme?, avatar? }`（已移除主色调、金币、已拥有主题）；`avatar` 可为 data URL 或 http(s) 图片地址，传 null 清除头像
- `POST /auth/change-password` — body: `{ username, currentPassword, newPassword }`

App 在配置 `EXPO_PUBLIC_API_BASE_URL` 时：**登录 / 注册** 会走上述接口，**个人中心** 会拉取并更新数据库中的资料与偏好。

## 5. 上线 HTTPS

将 `EXPO_PUBLIC_API_BASE_URL` 改为公网 HTTPS 地址即可，例如 `https://api.example.com`。
