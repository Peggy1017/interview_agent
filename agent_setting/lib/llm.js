/**
 * 大模型 HTTP 调用（OpenAI 兼容接口：火山方舟、阿里云 DashScope、OpenAI 等）
 *
 * 密钥（任选其一）：
 * - api_key / LLM_API_KEY / ARK_API_KEY / DASHSCOPE_API_KEY
 *
 * 必填：
 * - LLM_MODEL：模型名或接入点 ID（如 qwen-plus、ep-xxxx）
 *
 * Base URL（任选其一，未设则默认火山方舟）：
 * - LLM_BASE_URL（推荐）
 * - base_url / BASE_URL / OPENAI_BASE_URL（兼容常见 .env 写法）
 */
function stripQuotes(s) {
  const t = String(s || '').trim();
  if (
    (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith("'") && t.endsWith("'"))
  ) {
    return t.slice(1, -1).trim();
  }
  return t;
}

function getApiKey() {
  return stripQuotes(
    process.env.LLM_API_KEY ||
      process.env.api_key ||
      process.env.ARK_API_KEY ||
      process.env.DASHSCOPE_API_KEY ||
      '',
  );
}

function getBaseUrl() {
  const raw =
    process.env.LLM_BASE_URL ||
    process.env.base_url ||
    process.env.BASE_URL ||
    process.env.OPENAI_BASE_URL ||
    'https://ark.cn-beijing.volces.com/api/v3';
  return stripQuotes(raw).replace(/\/$/, '');
}

function getModel() {
  return stripQuotes(
    process.env.LLM_MODEL || process.env.DOUBAO_MODEL || '',
  );
}

/**
 * 面试多轮对话（含语音转写后的文字回复）。
 * 默认 qwen-plus；可用 INTERVIEW_LLM_MODEL 覆盖；未设置时再回退到 LLM_MODEL。
 */
function getInterviewChatModel() {
  const explicit = stripQuotes(process.env.INTERVIEW_LLM_MODEL || '');
  if (explicit) return explicit;
  const fallback = getModel();
  if (fallback) return fallback;
  return 'qwen-plus';
}

/**
 * @param {{ messages: { role: string, content: string }[], temperature?: number, model?: string }} opts
 * @returns {Promise<{ text: string, raw: object }>}
 */
async function chatCompletion(opts) {
  const apiKey = getApiKey();
  const model = opts.model ?? getInterviewChatModel();
  if (!apiKey) {
    const err = new Error('未配置 API 密钥：请在 .env 中设置 api_key 或 LLM_API_KEY');
    err.code = 'NO_API_KEY';
    throw err;
  }
  if (!model) {
    const err = new Error(
      '未配置面试对话模型：请设置 INTERVIEW_LLM_MODEL 或 LLM_MODEL（如 qwen-plus）',
    );
    err.code = 'NO_MODEL';
    throw err;
  }

  const url = `${getBaseUrl()}/chat/completions`;
  const temperature =
    opts.temperature != null
      ? Number(opts.temperature)
      : process.env.LLM_TEMPERATURE != null
        ? Number(process.env.LLM_TEMPERATURE)
        : 0.6;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: opts.messages,
      temperature,
    }),
  });

  const raw = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = raw.error?.message || raw.message || JSON.stringify(raw);
    const err = new Error(`LLM HTTP ${res.status}: ${msg}`);
    err.code = 'LLM_HTTP_ERROR';
    err.raw = raw;
    throw err;
  }

  const text = raw.choices?.[0]?.message?.content ?? '';
  return { text, raw };
}

/**
 * 流式补全（OpenAI 兼容 SSE：choices[0].delta）
 * @param {{ messages: unknown[], temperature?: number, model?: string }} opts
 * @yields {{ kind: 'text' | 'thinking', text: string }}
 */
async function* chatCompletionStream(opts) {
  const apiKey = getApiKey();
  const model = opts.model ?? getInterviewChatModel();
  if (!apiKey) {
    const err = new Error('未配置 API 密钥：请在 .env 中设置 api_key 或 LLM_API_KEY');
    err.code = 'NO_API_KEY';
    throw err;
  }
  if (!model) {
    const err = new Error(
      '未配置面试对话模型：请设置 INTERVIEW_LLM_MODEL 或 LLM_MODEL（如 qwen-plus）',
    );
    err.code = 'NO_MODEL';
    throw err;
  }

  const url = `${getBaseUrl()}/chat/completions`;
  const temperature =
    opts.temperature != null
      ? Number(opts.temperature)
      : process.env.LLM_TEMPERATURE != null
        ? Number(process.env.LLM_TEMPERATURE)
        : 0.6;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: opts.messages,
      temperature,
      stream: true,
    }),
  });

  if (!res.ok) {
    const raw = await res.json().catch(() => ({}));
    const msg = raw.error?.message || raw.message || JSON.stringify(raw);
    const err = new Error(`LLM HTTP ${res.status}: ${msg}`);
    err.code = 'LLM_HTTP_ERROR';
    err.raw = raw;
    throw err;
  }

  if (!res.body || typeof res.body.getReader !== 'function') {
    const err = new Error('当前运行环境不支持流式响应体（需 fetch + ReadableStream）');
    err.code = 'NO_STREAM_BODY';
    throw err;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let lineBuf = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    lineBuf += decoder.decode(value, { stream: true });
    const lines = lineBuf.split('\n');
    lineBuf = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith(':')) continue;
      if (!trimmed.startsWith('data:')) continue;
      const data = trimmed.slice(5).trim();
      if (data === '[DONE]') return;

      let json;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }

      const choice0 = json.choices?.[0];
      if (!choice0) continue;

      const delta =
        choice0.delta && typeof choice0.delta === 'object' ? choice0.delta : null;

      /** 推理/思考：多数厂商在 delta；少数在 message（或混用） */
      let reasoning = null;
      if (delta) {
        if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
          reasoning = delta.reasoning_content;
        } else if (typeof delta.reasoning === 'string' && delta.reasoning) {
          reasoning = delta.reasoning;
        } else if (typeof delta.thinking === 'string' && delta.thinking) {
          reasoning = delta.thinking;
        }
      }
      const msg = choice0.message && typeof choice0.message === 'object' ? choice0.message : null;
      if (!reasoning && msg) {
        if (typeof msg.reasoning_content === 'string' && msg.reasoning_content) {
          reasoning = msg.reasoning_content;
        } else if (typeof msg.reasoning === 'string' && msg.reasoning) {
          reasoning = msg.reasoning;
        }
      }
      if (reasoning) {
        yield { kind: 'thinking', text: reasoning };
      }

      const content = delta && delta.content != null ? delta.content : null;
      if (content != null && String(content).length > 0) {
        yield { kind: 'text', text: String(content) };
      }
    }
  }
}

module.exports = {
  getApiKey,
  getBaseUrl,
  getModel,
  getInterviewChatModel,
  chatCompletion,
  chatCompletionStream,
};
