/**
 * 语音识别：阿里云百炼 Qwen-ASR
 * - 默认 qwen3-asr-flash-filetrans：异步文件识别（需公网可访问的 file_url，见 PUBLIC_BASE_URL）
 * - 无公网 URL 时自动回退 qwen3-asr-flash（OpenAI 兼容，base64 短音频）
 *
 * 密钥与 LLM 共用：DASHSCOPE_API_KEY / LLM_API_KEY
 */
const fs = require('fs').promises;
const path = require('path');
const crypto = require('crypto');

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
    process.env.DASHSCOPE_API_KEY ||
      process.env.LLM_API_KEY ||
      process.env.api_key ||
      process.env.ARK_API_KEY ||
      '',
  );
}

/** OpenAI 兼容模式（北京） */
function getCompatibleChatUrl() {
  const base =
    stripQuotes(process.env.DASHSCOPE_COMPATIBLE_BASE_URL || '') ||
    'https://dashscope.aliyuncs.com/compatible-mode/v1';
  return `${base.replace(/\/$/, '')}/chat/completions`;
}

/** 异步语音识别提交与任务查询（北京地域，与文档一致可改为 intl） */
function getAsrServiceHost() {
  return stripQuotes(process.env.DASHSCOPE_API_HOST || 'https://dashscope.aliyuncs.com').replace(/\/$/, '');
}

function getAsrModel() {
  return stripQuotes(process.env.ASR_MODEL || 'qwen3-asr-flash-filetrans');
}

function getSyncFallbackModel() {
  return stripQuotes(process.env.ASR_SYNC_FALLBACK_MODEL || 'qwen3-asr-flash');
}

function getPublicBaseUrl() {
  return stripQuotes(process.env.PUBLIC_BASE_URL || '');
}

function extFromMime(mime, originalName) {
  if (originalName && path.extname(originalName)) return path.extname(originalName);
  if (mime && mime.includes('webm')) return '.webm';
  if (mime && mime.includes('mp4')) return '.m4a';
  if (mime && mime.includes('wav')) return '.wav';
  if (mime && mime.includes('mpeg')) return '.mp3';
  return '.m4a';
}

function parseMessageContent(content) {
  if (content == null) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => {
        if (typeof p === 'string') return p;
        if (p && typeof p.text === 'string') return p.text;
        return '';
      })
      .join('');
  }
  return String(content);
}

/**
 * 短音频：OpenAI 兼容 + input_audio base64（qwen3-asr-flash）
 */
/** 过短或空 buffer 会导致阿里云返回 InvalidParameter: The audio is empty */
const MIN_AUDIO_BYTES = 80;

function assertNonEmptyAudio(buffer, context = 'sync') {
  const n = buffer && Buffer.isBuffer(buffer) ? buffer.length : 0;
  if (n < MIN_AUDIO_BYTES) {
    const err = new Error(
      `音频数据过短或为空（${n} 字节），请长按录音稍久再松手；若持续失败请检查麦克风权限与网络`,
    );
    err.code = 'ASR_EMPTY_AUDIO';
    err.bytes = n;
    err.context = context;
    throw err;
  }
}

async function transcribeSyncFlash(buffer, mimeType) {
  assertNonEmptyAudio(buffer, 'transcribeSyncFlash');
  const apiKey = getApiKey();
  if (!apiKey) {
    const err = new Error('未配置 DASHSCOPE_API_KEY 或 LLM_API_KEY，无法调用语音识别');
    err.code = 'NO_ASR_KEY';
    throw err;
  }
  const model = getSyncFallbackModel();
  const mt = mimeType && mimeType.length > 0 ? mimeType : 'audio/m4a';
  const dataUrl = `data:${mt};base64,${buffer.toString('base64')}`;

  const res = await fetch(getCompatibleChatUrl(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'user',
          content: [{ type: 'input_audio', input_audio: { data: dataUrl } }],
        },
      ],
    }),
  });

  const raw = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = raw.error?.message || raw.message || JSON.stringify(raw);
    const err = new Error(`ASR sync HTTP ${res.status}: ${msg}`);
    err.code = 'ASR_HTTP_ERROR';
    err.raw = raw;
    throw err;
  }

  const text = parseMessageContent(raw.choices?.[0]?.message?.content).trim();
  if (!text) {
    const err = new Error('ASR 返回空文本');
    err.code = 'ASR_EMPTY';
    err.raw = raw;
    throw err;
  }
  return { text, model: 'sync:' + model };
}

function extractTaskText(taskJson) {
  const o = taskJson.output || taskJson;
  if (typeof o.text === 'string' && o.text.trim()) return o.text.trim();
  if (typeof o.transcription === 'string' && o.transcription.trim()) return o.transcription.trim();
  if (o.result && typeof o.result.text === 'string') return o.result.text.trim();
  if (Array.isArray(o.results) && o.results[0]) {
    const r = o.results[0];
    if (typeof r.text === 'string') return r.text.trim();
    if (r.transcription && typeof r.transcription.text === 'string') return r.transcription.text.trim();
  }
  if (o.sentences && Array.isArray(o.sentences)) {
    return o.sentences.map((s) => s.text || '').join('');
  }
  return '';
}

/**
 * qwen3-asr-flash-filetrans：先写盘，通过 PUBLIC_BASE_URL/asr-temp/xxx 提供 file_url，再异步轮询
 */
async function transcribeFiletransAsync(buffer, mimeType, originalName) {
  assertNonEmptyAudio(buffer, 'filetrans');
  const apiKey = getApiKey();
  if (!apiKey) {
    const err = new Error('未配置 DASHSCOPE_API_KEY 或 LLM_API_KEY');
    err.code = 'NO_ASR_KEY';
    throw err;
  }
  const publicBase = getPublicBaseUrl();
  if (!publicBase) {
    console.warn(
      '[asr] PUBLIC_BASE_URL 未设置，阿里云无法拉取音频；已回退为 qwen3-asr-flash 同步识别。若需 filetrans，请设置公网可访问的服务器地址（如 https://xxx.ngrok.io）',
    );
    return transcribeSyncFlash(buffer, mimeType);
  }

  const ext = extFromMime(mimeType, originalName);
  const id = crypto.randomUUID();
  const fname = `${id}${ext}`;
  const dir = path.join(__dirname, '..', 'public', 'asr-temp');
  await fs.mkdir(dir, { recursive: true });
  const fpath = path.join(dir, fname);
  await fs.writeFile(fpath, buffer);

  const fileUrl = `${publicBase.replace(/\/$/, '')}/asr-temp/${fname}`;
  const host = getAsrServiceHost();
  const submitUrl = `${host}/api/v1/services/audio/asr/transcription`;

  const submitRes = await fetch(submitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-DashScope-Async': 'enable',
    },
    body: JSON.stringify({
      model: 'qwen3-asr-flash-filetrans',
      input: { file_url: fileUrl },
      parameters: {
        enable_itn: true,
      },
    }),
  });

  const submitJson = await submitRes.json().catch(() => ({}));
  if (!submitRes.ok) {
    await fs.unlink(fpath).catch(() => {});
    const msg = submitJson.message || submitJson.error?.message || JSON.stringify(submitJson);
    const err = new Error(`ASR filetrans 提交失败 ${submitRes.status}: ${msg}`);
    err.code = 'ASR_SUBMIT_ERROR';
    err.raw = submitJson;
    throw err;
  }

  const taskId = submitJson.output?.task_id || submitJson.task_id;
  if (!taskId) {
    await fs.unlink(fpath).catch(() => {});
    const err = new Error('ASR 未返回 task_id: ' + JSON.stringify(submitJson));
    err.code = 'ASR_NO_TASK';
    throw err;
  }

  const taskUrl = `${host}/api/v1/tasks/${taskId}`;
  const deadline = Date.now() + 10 * 60 * 1000;
  let last = null;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 800));
    const tr = await fetch(taskUrl, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    last = await tr.json().catch(() => ({}));
    const st = last.output?.task_status || last.task_status;
    if (st === 'SUCCEEDED' || st === 'SUCCESS') {
      const text = extractTaskText(last);
      await fs.unlink(fpath).catch(() => {});
      if (!text) {
        const err = new Error('ASR 完成但无文本: ' + JSON.stringify(last).slice(0, 500));
        err.code = 'ASR_EMPTY';
        err.raw = last;
        throw err;
      }
      return { text, model: 'qwen3-asr-flash-filetrans' };
    }
    if (st === 'FAILED' || st === 'UNKNOWN') {
      await fs.unlink(fpath).catch(() => {});
      const err = new Error(last.output?.message || last.message || 'ASR 任务失败');
      err.code = 'ASR_TASK_FAILED';
      err.raw = last;
      throw err;
    }
  }

  await fs.unlink(fpath).catch(() => {});
  const err = new Error('ASR 任务超时');
  err.code = 'ASR_TIMEOUT';
  err.raw = last;
  throw err;
}

/**
 * @param {Buffer} buffer
 * @param {string} [mimeType]
 * @param {string} [originalName]
 * @returns {Promise<{ text: string, model?: string }>}
 */
async function transcribe(buffer, mimeType, originalName) {
  const model = getAsrModel();
  if (model.includes('filetrans')) {
    try {
      return await transcribeFiletransAsync(buffer, mimeType, originalName);
    } catch (e) {
      if (e.code === 'ASR_SUBMIT_ERROR' || e.code === 'ASR_NO_TASK') {
        console.warn('[asr] filetrans 失败，回退 sync:', e.message);
        return transcribeSyncFlash(buffer, mimeType);
      }
      throw e;
    }
  }
  return transcribeSyncFlash(buffer, mimeType);
}

module.exports = {
  transcribe,
  transcribeSyncFlash,
  getApiKey,
};
