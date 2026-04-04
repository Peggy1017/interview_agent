# 面试结果评分（10 道技术题）

## 思路概览

仅改 **提示词** 可以驱动模型在对话中 **即时点评**、在 **收尾阶段输出结构化评分**。更严谨的做法是 **提示词 + 程序规则**（或单独调用模型对全文做评分）。

### 1. 只改提示词（最快）

**综合打分口径（技术五维合计 80%，非技术五维合计 20%）** 已集中在后端 **`agent_setting/prompts/feedback.md`**（Java/Web 专场见 `feedback-java.md` / `feedback-web.md`），并在面试 **收尾轮**（`interviewCompleted`）由服务端自动并入系统提示词。

仍可编辑 `agent_setting/prompts/interview-coach.md` 约定对话行为；即时点评与收尾格式例如：

- 每一轮用户回答后，用固定小节输出：**「即时反馈：亮点 / 待改进」**（可带 0–10 的「本轮表现」主观分）。
- 在完成 **10 道技术题**、进入 **收尾**（本项目中对应引擎 `wrap_up` 阶段）时，输出 **「综合评分」** 块，例如：

```text
【综合评分】
- 技术深度：_/10
- 表达与结构：_/10
- 工程意识：_/10
- 总分：_/30
- 一句话总结：……
```

模型会按提示生成文本；**分数在报告页、统计里若要结构化**，还需要后端解析 JSON 或固定格式（见下）。

### 2. 提示词 + 结构化输出（推荐演进）

在收尾轮要求模型 **只输出一段 JSON**（便于入库与报告页），例如：

```json
{
  "dimensions": {
    "technical_depth": 7,
    "communication": 8,
    "engineering": 6
  },
  "total": 21,
  "summary": "……"
}
```

可在 `POST /api/ai/chat` 之后增加 **解析步骤**，把 `reply` 中的 JSON 写入 Mongo（需新字段或 `InterviewReport` 集合）。

### 3. 独立评分接口（最稳）

会话结束后，把 **完整 messages** 再 `POST` 到 `/api/ai/score`（可新建），system 提示词里放 **Rubric + 10 题采分点**，让模型专门打分；与聊天提示词解耦，便于调参。

---

## 与本项目引擎的关系

- 本地引擎在约 **10 轮** 后进入 **`wrap_up`**（见 `lib/interview/engine.ts`）。
- 前端在收尾轮请求里会带 **`interviewCompleted: true`**，后端把会话标为 **已完成**（`completed` / `completedAt`），历史页可区分 **已完成 / 未完成**。
- **评分内容**仍主要由 **`interview-coach.md`（及后续专用评分提示词）** 控制；改提示词即可改变评分维度与输出格式。
