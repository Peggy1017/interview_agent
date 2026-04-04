import { Platform } from 'react-native';

import { getApiBaseUrl, getDefaultAiId } from '@/constants/api';

import type { ChatMessage, LlmMessage } from '@/lib/chat/types';

import type { RoleId } from '@/lib/content/roles';

import {
  toLlmMessagesForInterview,
  type InterviewFeedbackMode,
  type InterviewLanguage,
} from '@/lib/interview/engine';

import { chatWithAgent } from '@/lib/agent/openai';

/** 与后端 `POST /api/ai/interview/voice-stream` 一致（单词为 interview，勿写成 interivew） */
const INTERVIEW_VOICE_STREAM_PATH = '/api/ai/interview/voice-stream';

export type InterviewAssistantParams = {

  roleId: RoleId;

  messages: ChatMessage[];

  deterministicFallback: string;

  signal?: AbortSignal;

  /** 登录用户名，与后端 userId 对应；未登录可用 guest */

  userId: string;

  /** 当前会话 id，新对话为 null */

  conversationId: string | null;

  /** 与后端 prompts / aiId 一致 */

  aiId?: string;

  /** 本场面试是否已结束（如进入收尾轮），用于后端标记 completed */

  interviewCompleted?: boolean;

  /** 与个人中心「面试偏好」一致；summary 时对话中不做逐轮分析 */

  feedbackMode?: InterviewFeedbackMode;

  /** 与 engine 阶段一致，后端追加到 system（如 project_deep、closing_question） */

  interviewPhase?: string;

  /** 可选：覆盖 RAG 用途 question | follow_up | evaluate；不传则由后端按阶段推断 */

  ragIntent?: 'question' | 'follow_up' | 'evaluate';

  /**
   * 可选：覆盖发给后端的 userMessage（用于前端本地 RAG 拼接等）。
   * 注意：后端入库也会记录该 userMessage。
   */
  userMessageOverride?: string;

  /** 与个人中心「使用语言」一致，驱动后端面试输出语言与作答语言检查 */
  interviewLanguage?: InterviewLanguage;

  /** 与个人中心「面试轮次」一致；无后端时用于本地 OpenAI 兜底 system 文案 */
  mainRoundLimit?: number;

};



export type InterviewAssistantResult = {

  text: string;

  /** 后端返回的会话 id，首轮后需保存以便续写 */

  conversationId?: string;

  /** 语音接口 /api/ai/interview/voice-stream 在 done 中带上的识别文本 */

  userTranscript?: string;

  /** 模型在回复末尾 JSON 中声明的面试阶段（与引擎对齐） */

  interviewPhase?: string;

  /** ongoing | ended — 防止模型「忘记」是否已结案 */

  interviewStatus?: 'ongoing' | 'ended';

  /** 模型判断本轮用户输入是否切题；用于客户端累计答非所问次数 */

  answerRelevance?: 'on_topic' | 'off_topic';

};



function buildChatRequestBody(params: InterviewAssistantParams): Record<string, unknown> {

  const lastUser = [...params.messages].reverse().find((m) => m.role === 'user');

  const userMessage =
    (typeof params.userMessageOverride === 'string' && params.userMessageOverride.trim()
      ? params.userMessageOverride.trim()
      : (lastUser?.content ?? '').trim()) || '（候选人尚未发言）';

  const aiId = params.aiId ?? getDefaultAiId();

  const feedbackMode = params.feedbackMode ?? 'per_turn';

  const interviewLanguage = params.interviewLanguage === 'en' ? 'en' : 'zh';

  const body: Record<string, unknown> = {

    userMessage,

    userId: params.userId,

    aiId,

    roleId: params.roleId,

    ragLimit: 8,

    feedbackMode,

    interviewLanguage,

  };

  if (params.conversationId) {

    body.conversationId = params.conversationId;

  }

  if (params.interviewCompleted === true) {

    body.interviewCompleted = true;

  }

  if (params.interviewPhase && String(params.interviewPhase).trim()) {

    body.interviewPhase = String(params.interviewPhase).trim();

  }

  if (params.ragIntent === 'question' || params.ragIntent === 'follow_up' || params.ragIntent === 'evaluate') {

    body.ragIntent = params.ragIntent;

  }

  return body;

}



/**

 * 优先本机后端（多轮入库 + RAG）；否则 OpenAI；再失败用 deterministicFallback。

 */

export async function getInterviewAssistantReply(params: InterviewAssistantParams): Promise<InterviewAssistantResult> {

  const base = getApiBaseUrl();

  const aiId = params.aiId ?? getDefaultAiId();

  const feedbackMode = params.feedbackMode ?? 'per_turn';



  if (base) {

    const url = `${base}/api/ai/chat`;

    const res = await fetch(url, {

      method: 'POST',

      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },

      body: JSON.stringify(buildChatRequestBody(params)),

      signal: params.signal,

    });

    const textBody = await res.text();

    if (!res.ok) {

      throw new Error(`Backend ${res.status}: ${textBody.slice(0, 200)}`);

    }

    let json: {
      reply?: string;
      conversationId?: string;
      interviewPhase?: string;
      interviewStatus?: string;
      answerRelevance?: string;
    };

    try {

      json = JSON.parse(textBody) as typeof json;

    } catch {

      throw new Error('Backend returned non-JSON');

    }

    if (typeof json.reply === 'string' && json.reply.trim().length > 0) {

      const st = json.interviewStatus;
      return {

        text: json.reply.trim(),

        conversationId: json.conversationId,

        ...(typeof json.interviewPhase === 'string' && json.interviewPhase.trim()
          ? { interviewPhase: json.interviewPhase.trim() }
          : {}),

        ...(st === 'ended' || st === 'ongoing' ? { interviewStatus: st } : {}),

        ...(json.answerRelevance === 'off_topic' || json.answerRelevance === 'on_topic'
          ? { answerRelevance: json.answerRelevance }
          : {}),

      };

    }

    throw new Error('Backend returned empty reply');

  }



  const withPlaceholder: ChatMessage[] = [

    ...params.messages,

    {

      id: 'tmp-assistant',

      role: 'assistant',

      content: params.deterministicFallback,

      createdAt: Date.now(),

    },

  ];



  const llmMessages: LlmMessage[] = toLlmMessagesForInterview({

    roleId: params.roleId,

    messages: withPlaceholder,

    feedbackMode,

    mainRoundLimit: params.mainRoundLimit,

  });



  try {

    const llm = await chatWithAgent({ messages: llmMessages, signal: params.signal });

    return { text: llm.text };

  } catch {

    return { text: params.deterministicFallback };

  }

}



export type StreamInterviewHandlers = {

  onDelta: (chunk: string) => void;

  /** 模型若返回 reasoning 类增量（依赖后端/供应商） */

  onThinking?: (chunk: string) => void;

};

type SseEvt = {

  type?: string;

  text?: string;

  fullText?: string;

  conversationId?: string;

  message?: string;

  userTranscript?: string;

  interviewPhase?: string;

  interviewStatus?: 'ongoing' | 'ended';

  answerRelevance?: 'on_topic' | 'off_topic';

};

function streamSseViaXhr(opts: {
  url: string;
  jsonBody: unknown;
  handlers: StreamInterviewHandlers;
  signal?: AbortSignal;
}): Promise<InterviewAssistantResult> {
  return new Promise((resolve, reject) => {
    let done = false;
    let buffer = '';
    let full = '';
    let conversationId: string | undefined;
    let userTranscript: string | undefined;
    let interviewPhase: string | undefined;
    let interviewStatus: 'ongoing' | 'ended' | undefined;
    let answerRelevance: 'on_topic' | 'off_topic' | undefined;
    let lastIdx = 0;

    const dispatch = (evt: SseEvt) => {
      if (evt.type === 'delta' && evt.text) {
        full += evt.text;
        opts.handlers.onDelta(evt.text);
      }
      if (evt.type === 'thinking' && evt.text) {
        opts.handlers.onThinking?.(evt.text);
      }
      if (evt.type === 'done') {
        if (typeof evt.fullText === 'string' && evt.fullText.length > 0) full = evt.fullText;
        if (evt.conversationId) conversationId = evt.conversationId;
        if (typeof evt.userTranscript === 'string' && evt.userTranscript.length > 0) userTranscript = evt.userTranscript;
        if (typeof evt.interviewPhase === 'string' && evt.interviewPhase.trim()) interviewPhase = evt.interviewPhase.trim();
        if (evt.interviewStatus === 'ended' || evt.interviewStatus === 'ongoing') interviewStatus = evt.interviewStatus;
        if (evt.answerRelevance === 'off_topic' || evt.answerRelevance === 'on_topic') answerRelevance = evt.answerRelevance;
        done = true;
      }
      if (evt.type === 'error') {
        throw new Error(evt.message ?? 'Stream error');
      }
    };

    const pumpText = (text: string) => {
      if (!text) return;
      buffer += text;
      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const line = block
          .split('\n')
          .map((l) => l.trim())
          .find((l) => l.startsWith('data:'));
        if (!line) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        try {
          dispatch(JSON.parse(jsonStr) as SseEvt);
        } catch (e) {
          if (e instanceof SyntaxError) continue;
          throw e;
        }
      }
    };

    const xhr = new XMLHttpRequest();
    xhr.open('POST', opts.url, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Accept', 'text/event-stream');

    const abort = () => {
      try {
        xhr.abort();
      } catch {
        /* ignore */
      }
    };
    if (opts.signal) {
      if (opts.signal.aborted) abort();
      else opts.signal.addEventListener('abort', abort, { once: true });
    }

    xhr.onprogress = () => {
      try {
        const rt = xhr.responseText || '';
        const next = rt.slice(lastIdx);
        lastIdx = rt.length;
        pumpText(next);
      } catch (e) {
        abort();
        reject(e);
      }
    };

    xhr.onerror = () => {
      reject(new Error('XHR stream error'));
    };

    xhr.onreadystatechange = () => {
      if (xhr.readyState !== 4) return;
      try {
        const rt = xhr.responseText || '';
        const next = rt.slice(lastIdx);
        lastIdx = rt.length;
        pumpText(next);
        // 尝试处理尾部残留（可能没有以 \n\n 结尾）
        if (buffer.trim()) {
          const line = buffer
            .trim()
            .split('\n')
            .map((l) => l.trim())
            .find((l) => l.startsWith('data:'));
          if (line) {
            const jsonStr = line.slice(5).trim();
            if (jsonStr) {
              try {
                dispatch(JSON.parse(jsonStr) as SseEvt);
              } catch {
                /* ignore */
              }
            }
          }
        }
        if (xhr.status >= 400) {
          return reject(new Error(`Backend stream ${xhr.status}: ${(xhr.responseText || '').slice(0, 200)}`));
        }
        resolve({
          text: full.trim(),
          conversationId,
          userTranscript,
          ...(interviewPhase ? { interviewPhase } : {}),
          ...(interviewStatus ? { interviewStatus } : {}),
          ...(answerRelevance ? { answerRelevance } : {}),
        });
      } catch (e) {
        reject(e);
      }
    };

    try {
      xhr.send(JSON.stringify(opts.jsonBody ?? {}));
    } catch (e) {
      reject(e);
    }
  });
}

/**

 * 解析单次 /api/ai/chat/stream 返回的完整 SSE 文本（与 ReadableStream 逐块解析逻辑一致）。

 * 用于 RN 等环境 res.body.getReader 不可用的情况：**禁止**再请求 /api/ai/chat，否则会重复建会话。

 */

function parseInterviewSseBody(sseText: string, handlers: StreamInterviewHandlers): InterviewAssistantResult {

  let buffer = sseText;

  let full = '';

  let conversationId: string | undefined;

  let userTranscriptOut: string | undefined;

  let interviewPhaseOut: string | undefined;

  let interviewStatusOut: 'ongoing' | 'ended' | undefined;

  let answerRelevanceOut: 'on_topic' | 'off_topic' | undefined;

  let sep: number;

  const dispatch = (evt: SseEvt) => {

    if (evt.type === 'delta' && evt.text) {

      full += evt.text;

      handlers.onDelta(evt.text);

    }

    if (evt.type === 'thinking' && evt.text) {

      handlers.onThinking?.(evt.text);

    }

    if (evt.type === 'done') {

      if (typeof evt.fullText === 'string' && evt.fullText.length > 0) {

        full = evt.fullText;

      }

      if (evt.conversationId) {

        conversationId = evt.conversationId;

      }

      if (typeof evt.userTranscript === 'string' && evt.userTranscript.length > 0) {

        userTranscriptOut = evt.userTranscript;

      }

      if (typeof evt.interviewPhase === 'string' && evt.interviewPhase.trim()) {

        interviewPhaseOut = evt.interviewPhase.trim();

      }

      if (evt.interviewStatus === 'ended' || evt.interviewStatus === 'ongoing') {

        interviewStatusOut = evt.interviewStatus;

      }

      if (evt.answerRelevance === 'off_topic' || evt.answerRelevance === 'on_topic') {

        answerRelevanceOut = evt.answerRelevance;

      }

    }

    if (evt.type === 'error') {

      throw new Error(evt.message ?? 'Stream error');

    }

  };

  while ((sep = buffer.indexOf('\n\n')) >= 0) {

    const block = buffer.slice(0, sep);

    buffer = buffer.slice(sep + 2);

    const line = block

      .split('\n')

      .map((l) => l.trim())

      .find((l) => l.startsWith('data:'));

    if (!line) continue;

    const jsonStr = line.slice(5).trim();

    if (!jsonStr) continue;

    try {

      dispatch(JSON.parse(jsonStr) as SseEvt);

    } catch (e) {

      if (e instanceof SyntaxError) continue;

      throw e;

    }

  }

  if (buffer.trim()) {

    const line = buffer

      .trim()

      .split('\n')

      .map((l) => l.trim())

      .find((l) => l.startsWith('data:'));

    if (line) {

      const jsonStr = line.slice(5).trim();

      try {

        dispatch(JSON.parse(jsonStr) as SseEvt);

      } catch (e) {

        if (e instanceof SyntaxError) {

          /* ignore */

        } else {

          throw e;

        }

      }

    }

  }

  return {
    text: full.trim(),
    conversationId,
    userTranscript: userTranscriptOut,
    ...(interviewPhaseOut ? { interviewPhase: interviewPhaseOut } : {}),
    ...(interviewStatusOut ? { interviewStatus: interviewStatusOut } : {}),
    ...(answerRelevanceOut ? { answerRelevance: answerRelevanceOut } : {}),
  };

}



/**

 * 后端 SSE（/api/ai/chat/stream）流式输出。

 * 无 ReadableStream 时对**同一次**响应体整段解析，不再请求 /api/ai/chat（否则会重复入库两条会话）。

 */

export async function streamInterviewAssistantReply(

  params: InterviewAssistantParams,

  handlers: StreamInterviewHandlers,

): Promise<InterviewAssistantResult> {

  const base = getApiBaseUrl();

  const feedbackMode = params.feedbackMode ?? 'per_turn';



  if (!base) {

    const r = await getInterviewAssistantReply(params);

    if (r.text) handlers.onDelta(r.text);

    return r;

  }



  const url = `${base.replace(/\/$/, '')}/api/ai/chat/stream`;

  const res = await fetch(url, {

    method: 'POST',

    headers: {

      'Content-Type': 'application/json',

      Accept: 'text/event-stream',

    },

    body: JSON.stringify(buildChatRequestBody(params)),

    signal: params.signal,

  });



  if (!res.ok) {

    const t = await res.text().catch(() => '');

    throw new Error(`Backend stream ${res.status}: ${t.slice(0, 200)}`);

  }



  const reader = res.body?.getReader?.();

  if (!reader) {
    // RN/Expo 部分环境 fetch 不支持 ReadableStream：改用 XHR 真流式读取
    return streamSseViaXhr({
      url,
      jsonBody: buildChatRequestBody(params),
      handlers,
      signal: params.signal,
    });

  }



  const decoder = new TextDecoder();

  let buffer = '';

  let full = '';

  let conversationId: string | undefined;

  let userTranscript: string | undefined;

  let interviewPhase: string | undefined;

  let interviewStatus: 'ongoing' | 'ended' | undefined;

  let answerRelevance: 'on_topic' | 'off_topic' | undefined;

  while (true) {

    const { done, value } = await reader.read();

    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    let sep;

    while ((sep = buffer.indexOf('\n\n')) >= 0) {

      const block = buffer.slice(0, sep);

      buffer = buffer.slice(sep + 2);

      const line = block

        .split('\n')

        .map((l) => l.trim())

        .find((l) => l.startsWith('data:'));

      if (!line) continue;

      const jsonStr = line.slice(5).trim();

      if (!jsonStr) continue;

      let evt: SseEvt;

      try {

        evt = JSON.parse(jsonStr) as SseEvt;

      } catch {

        continue;

      }

      if (evt.type === 'delta' && evt.text) {

        full += evt.text;

        handlers.onDelta(evt.text);

      }

      if (evt.type === 'thinking' && evt.text) {

        handlers.onThinking?.(evt.text);

      }

      if (evt.type === 'done') {

        if (typeof evt.fullText === 'string' && evt.fullText.length > 0) {

          full = evt.fullText;

        }

        if (evt.conversationId) {

          conversationId = evt.conversationId;

        }

        if (typeof evt.userTranscript === 'string' && evt.userTranscript.length > 0) {

          userTranscript = evt.userTranscript;

        }

        if (typeof evt.interviewPhase === 'string' && evt.interviewPhase.trim()) {

          interviewPhase = evt.interviewPhase.trim();

        }

        if (evt.interviewStatus === 'ended' || evt.interviewStatus === 'ongoing') {

          interviewStatus = evt.interviewStatus;

        }

        if (evt.answerRelevance === 'off_topic' || evt.answerRelevance === 'on_topic') {

          answerRelevance = evt.answerRelevance;

        }

      }

      if (evt.type === 'error') {

        throw new Error(evt.message ?? 'Stream error');

      }

    }

  }

  if (buffer.trim()) {

    const line = buffer

      .trim()

      .split('\n')

      .map((l) => l.trim())

      .find((l) => l.startsWith('data:'));

    if (line) {

      const jsonStr = line.slice(5).trim();

      try {

        const evt = JSON.parse(jsonStr) as SseEvt;

        if (evt.type === 'done') {

          if (typeof evt.fullText === 'string' && evt.fullText.length > 0) full = evt.fullText;

          if (evt.conversationId) conversationId = evt.conversationId;

          if (typeof evt.userTranscript === 'string' && evt.userTranscript.length > 0) userTranscript = evt.userTranscript;

          if (typeof evt.interviewPhase === 'string' && evt.interviewPhase.trim()) interviewPhase = evt.interviewPhase.trim();

          if (evt.interviewStatus === 'ended' || evt.interviewStatus === 'ongoing') interviewStatus = evt.interviewStatus;

          if (evt.answerRelevance === 'off_topic' || evt.answerRelevance === 'on_topic') answerRelevance = evt.answerRelevance;

        }

      } catch {

        /* ignore */

      }

    }

  }

  return {
    text: full.trim(),
    conversationId,
    userTranscript,
    ...(interviewPhase ? { interviewPhase } : {}),
    ...(interviewStatus ? { interviewStatus } : {}),
    ...(answerRelevance ? { answerRelevance } : {}),
  };

}



export type VoiceStreamInterviewParams = {

  audioUri: string;

  audioName?: string;

  audioType?: string;

  userId: string;

  conversationId: string | null;

  roleId: RoleId;

  aiId?: string;

  interviewCompleted?: boolean;

  feedbackMode?: InterviewFeedbackMode;

  interviewPhase?: string;

  ragIntent?: 'question' | 'follow_up' | 'evaluate';

  signal?: AbortSignal;

  interviewLanguage?: InterviewLanguage;

};



/**

 * 上传录音到后端：ASR（qwen3-asr-flash-filetrans / 回退 flash）+ 与 /api/ai/chat/stream 相同流式回复

 */

export async function streamInterviewVoiceReply(

  params: VoiceStreamInterviewParams,

  handlers: StreamInterviewHandlers,

): Promise<InterviewAssistantResult> {

  const base = getApiBaseUrl();

  if (!base) {

    throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL，无法使用服务端语音识别');

  }

  const form = new FormData();

  if (Platform.OS === 'web') {
    const resp = await fetch(params.audioUri);
    const blob = await resp.blob();
    const name =
      params.audioName ??
      (blob.type.includes('webm')
        ? 'recording.webm'
        : blob.type.includes('mp4')
          ? 'recording.mp4'
          : 'recording.m4a');
    form.append('audio', blob, name);
  } else {
    form.append(
      'audio',
      {
        uri: params.audioUri,
        name: params.audioName ?? 'audio.m4a',
        type: params.audioType ?? 'audio/m4a',
      } as unknown as Blob,
    );
  }

  form.append('userId', params.userId);

  if (params.conversationId) {

    form.append('conversationId', params.conversationId);

  }

  form.append('roleId', params.roleId);

  form.append('aiId', params.aiId ?? getDefaultAiId());

  form.append('feedbackMode', params.feedbackMode ?? 'per_turn');

  form.append('interviewLanguage', params.interviewLanguage === 'en' ? 'en' : 'zh');

  if (params.interviewCompleted === true) {

    form.append('interviewCompleted', 'true');

  }

  if (params.interviewPhase && String(params.interviewPhase).trim()) {

    form.append('interviewPhase', String(params.interviewPhase).trim());

  }

  if (params.ragIntent === 'question' || params.ragIntent === 'follow_up' || params.ragIntent === 'evaluate') {

    form.append('ragIntent', params.ragIntent);

  }

  const url = `${base.replace(/\/$/, '')}${INTERVIEW_VOICE_STREAM_PATH}`;

  const res = await fetch(url, {

    method: 'POST',

    body: form,

    headers: { Accept: 'text/event-stream' },

    signal: params.signal,

  });

  if (!res.ok) {

    const t = await res.text().catch(() => '');

    throw new Error(`Voice stream ${res.status}: ${t.slice(0, 400)}`);

  }

  const reader = res.body?.getReader?.();

  if (!reader) {

    const bodyText = await res.text();

    return parseInterviewSseBody(bodyText, handlers);

  }

  const decoder = new TextDecoder();

  let buffer = '';

  let full = '';

  let conversationId: string | undefined;

  let userTranscript: string | undefined;

  let interviewPhase: string | undefined;

  let interviewStatus: 'ongoing' | 'ended' | undefined;

  let answerRelevance: 'on_topic' | 'off_topic' | undefined;

  while (true) {

    const { done, value } = await reader.read();

    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    let sep: number;

    while ((sep = buffer.indexOf('\n\n')) >= 0) {

      const block = buffer.slice(0, sep);

      buffer = buffer.slice(sep + 2);

      const line = block

        .split('\n')

        .map((l) => l.trim())

        .find((l) => l.startsWith('data:'));

      if (!line) continue;

      const jsonStr = line.slice(5).trim();

      if (!jsonStr) continue;

      let evt: SseEvt;

      try {

        evt = JSON.parse(jsonStr) as SseEvt;

      } catch {

        continue;

      }

      if (evt.type === 'delta' && evt.text) {

        full += evt.text;

        handlers.onDelta(evt.text);

      }

      if (evt.type === 'thinking' && evt.text) {

        handlers.onThinking?.(evt.text);

      }

      if (evt.type === 'done') {

        if (typeof evt.fullText === 'string' && evt.fullText.length > 0) full = evt.fullText;

        if (evt.conversationId) conversationId = evt.conversationId;

        if (typeof evt.userTranscript === 'string' && evt.userTranscript.length > 0) userTranscript = evt.userTranscript;

        if (typeof evt.interviewPhase === 'string' && evt.interviewPhase.trim()) interviewPhase = evt.interviewPhase.trim();

        if (evt.interviewStatus === 'ended' || evt.interviewStatus === 'ongoing') interviewStatus = evt.interviewStatus;

        if (evt.answerRelevance === 'off_topic' || evt.answerRelevance === 'on_topic') answerRelevance = evt.answerRelevance;

      }

      if (evt.type === 'error') {

        throw new Error(evt.message ?? 'Stream error');

      }

    }

  }

  if (buffer.trim()) {

    const line = buffer

      .trim()

      .split('\n')

      .map((l) => l.trim())

      .find((l) => l.startsWith('data:'));

    if (line) {

      const jsonStr = line.slice(5).trim();

      try {

        const evt = JSON.parse(jsonStr) as SseEvt;

        if (evt.type === 'done') {

          if (typeof evt.fullText === 'string' && evt.fullText.length > 0) full = evt.fullText;

          if (evt.conversationId) conversationId = evt.conversationId;

          if (typeof evt.userTranscript === 'string' && evt.userTranscript.length > 0) userTranscript = evt.userTranscript;

          if (typeof evt.interviewPhase === 'string' && evt.interviewPhase.trim()) interviewPhase = evt.interviewPhase.trim();

          if (evt.interviewStatus === 'ended' || evt.interviewStatus === 'ongoing') interviewStatus = evt.interviewStatus;

          if (evt.answerRelevance === 'off_topic' || evt.answerRelevance === 'on_topic') answerRelevance = evt.answerRelevance;

        }

      } catch {

        /* ignore */

      }

    }

  }

  return {
    text: full.trim(),
    conversationId,
    userTranscript,
    ...(interviewPhase ? { interviewPhase } : {}),
    ...(interviewStatus ? { interviewStatus } : {}),
    ...(answerRelevance ? { answerRelevance } : {}),
  };

}


