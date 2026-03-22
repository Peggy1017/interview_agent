export type ChatRole = 'user' | 'assistant' | 'system';

export type ChatMessage = {
  id: string;
  role: Exclude<ChatRole, 'system'>;
  content: string;
  /** 流式推理/思考过程（部分模型在 SSE 中返回，仅 assistant 展示用） */
  thinking?: string;
  createdAt: number;
};

export type LlmMessage = {
  role: ChatRole;
  content: string;
};

