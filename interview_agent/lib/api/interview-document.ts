/**
 * 面试聊天：上传 PDF / Word，由服务端提取正文。
 * POST /api/ai/interview/document-extract（另有 /api/ai/document-extract 备用），multipart 字段名 document。
 */

import { Platform } from 'react-native';

import { getApiBaseUrl } from '@/constants/api';

const DOCUMENT_EXTRACT_PATHS = ['/api/ai/interview/document-extract', '/api/ai/document-extract'] as const;

function guessMimeFromName(name: string): string {
  const n = name.toLowerCase();
  if (n.endsWith('.pdf')) return 'application/pdf';
  if (n.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (n.endsWith('.doc')) return 'application/msword';
  return 'application/pdf';
}

export type ExtractInterviewDocumentResult = {
  text: string;
  fileName: string;
  truncated?: boolean;
};

function parseDocumentExtractError(raw: string, status: number): Error {
  const snippet = raw.replace(/\s+/g, ' ').trim().slice(0, 280);
  try {
    const j = JSON.parse(raw) as { error?: string };
    if (j.error) return new Error(j.error);
  } catch {
    /* HTML 如 Cannot POST /xxx */
  }
  if (snippet && !snippet.startsWith('<')) return new Error(snippet);
  return new Error(
    status === 404
      ? '文档解析接口未找到，请确认后端已部署并重启 agent_setting，且地址为「主机:端口」不要多写 /api/ai'
      : `文档上传失败 HTTP ${status}`,
  );
}

export async function extractInterviewDocument(params: {
  /** 默认用 getApiBaseUrl()，与 env 一致并去掉误写的 /api 后缀 */
  apiBase?: string;
  uri: string;
  name: string;
  mimeType?: string | null;
}): Promise<ExtractInterviewDocumentResult> {
  const configured = getApiBaseUrl();
  const base = (params.apiBase ?? configured).replace(/\/$/, '');
  if (!base) {
    throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  }
  const mime =
    params.mimeType && String(params.mimeType).trim().length > 0
      ? String(params.mimeType).trim()
      : guessMimeFromName(params.name);

  const buildForm = () => {
    const form = new FormData();
    if (Platform.OS === 'web') {
      return (async () => {
        const blobRes = await fetch(params.uri);
        const blob = await blobRes.blob();
        const file = new File([blob], params.name || 'document.pdf', { type: mime });
        form.append('document', file);
        return form;
      })();
    }
    form.append('document', {
      uri: params.uri,
      name: params.name || 'document.pdf',
      type: mime,
    } as any);
    return Promise.resolve(form);
  };

  let lastErr: Error | null = null;
  for (const path of DOCUMENT_EXTRACT_PATHS) {
    const form = await buildForm();
    const url = `${base}${path}`;
    const res = await fetch(url, { method: 'POST', body: form });
    const raw = await res.text();
    let json: {
      ok?: boolean;
      text?: string;
      fileName?: string;
      truncated?: boolean;
      error?: string;
    };
    try {
      json = JSON.parse(raw) as typeof json;
    } catch {
      if (res.status === 404) {
        lastErr = parseDocumentExtractError(raw, res.status);
        continue;
      }
      throw parseDocumentExtractError(raw, res.status);
    }

    if (!res.ok) {
      if (res.status === 404) {
        lastErr = new Error(json.error || `HTTP ${res.status}`);
        continue;
      }
      throw new Error(json.error || `HTTP ${res.status}`);
    }

    const text = String(json.text || '').trim();
    if (!text) {
      throw new Error(json.error || '服务器未返回文档正文');
    }

    return {
      text,
      fileName: String(json.fileName || params.name || 'document').trim(),
      ...(json.truncated ? { truncated: true } : {}),
    };
  }

  throw lastErr ?? new Error('文档解析接口不可用');
}
