/**
 * 后端 API 根地址（不要以 / 结尾）
 *
 * - 模拟器 / Web：可用 `http://127.0.0.1:3000`
 * - 真机：填电脑局域网 IP，例如 `http://192.168.1.8:3000`（不要用 localhost）
 * - Android 模拟器访问本机：常用 `http://10.0.2.2:3000`
 *
 * 在 `interview_agent/.env` 中设置 EXPO_PUBLIC_API_BASE_URL，修改后需重启 Expo。
 */
/**
 * 根地址应为 `http://主机:端口`，不要带 `/api`。
 * 若误写成 `.../api`、`.../api/ai`、`.../api/ai/interview`，会逐级去掉后缀，避免拼出 `/api/ai/interview/api/ai/...` 或误 POST 到错误路径。
 */
export function getApiBaseUrl(): string {
  const u = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (typeof u !== 'string' || u.trim().length === 0) {
    return '';
  }
  let s = u.trim().replace(/\/$/, '');
  /** 较长后缀优先，避免误写 …/api/interviews 时再拼 /api/interviews/... 重复 */
  const suffixes = ['/api/ai/interview', '/api/interviews', '/api/ai', '/api'];
  for (let i = 0; i < 8; i++) {
    const lower = s.toLowerCase();
    let cut = false;
    for (const suf of suffixes) {
      if (lower.endsWith(suf.toLowerCase())) {
        s = s.slice(0, s.length - suf.length).replace(/\/$/, '');
        cut = true;
        break;
      }
    }
    if (!cut) break;
  }
  return s.replace(/\/$/, '');
}

export function isBackendConfigured(): boolean {
  return getApiBaseUrl().length > 0;
}

/**
 * 拼接 `GET /api/interviews/...` 的完整 URL（path 不要带前导斜杠，如 `learn-plan`、`conversations`）。
 */
export function getInterviewApiUrl(path: string, searchParams?: Record<string, string>): string {
  const base = getApiBaseUrl();
  if (!base) return '';
  const seg = path.replace(/^\//, '').replace(/\/$/, '');
  const q =
    searchParams && Object.keys(searchParams).length > 0
      ? `?${new URLSearchParams(searchParams).toString()}`
      : '';
  return `${base}/api/interviews/${seg}${q}`;
}

/** 与后端 prompts 文件名一致，默认 interview-coach */
export function getDefaultAiId(): string {
  const v = process.env.EXPO_PUBLIC_AI_ID;
  if (typeof v === 'string' && v.trim().length > 0) return v.trim();
  return 'interview-coach';
}
