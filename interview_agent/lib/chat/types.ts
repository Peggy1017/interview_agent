export type ChatRole = 'user' | 'assistant' | 'system';

export type ChatMessage = {
  id: string;
  role: Exclude<ChatRole, 'system'>;
  content: string;
  /** 流式推理/思考过程（部分模型在 SSE 中返回，仅 assistant 展示用） */
  thinking?: string;
  /** 用户语音消息：本地文件 URI，点击可播放（识别完成后仍保留，类似微信语音条） */
  voice?: { uri: string; durationMs?: number };
  createdAt: number;
};

export type LlmMessage = {
  role: ChatRole;
  content: string;
};

