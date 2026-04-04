export type ChatRole = 'user' | 'assistant' | 'system';

export type ChatMessage = {
  id: string;
  role: Exclude<ChatRole, 'system'>;
  content: string;
  /** 流式推理/思考过程（部分模型在 SSE 中返回，仅 assistant 展示用） */
  thinking?: string;
  /** 用户语音消息：本地文件 URI，点击可播放（识别完成后仍保留，类似微信语音条） */
  voice?: { uri: string; durationMs?: number };
  /**
   * 用户上传的 PDF/Word：本地 URI 仅本会话有效；点击可系统预览。
   * 历史消息若未带回此字段，则仅展示 content 全文。
   */
  attachment?: { kind: 'document'; uri: string; name: string; mimeType?: string };
  createdAt: number;
};

export type LlmMessage = {
  role: ChatRole;
  content: string;
};

