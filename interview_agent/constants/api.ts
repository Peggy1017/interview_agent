/**
 * 后端 API 根地址（不要以 / 结尾）
 *
 * - 模拟器 / Web：可用 `http://127.0.0.1:3000`
 * - 真机：填电脑局域网 IP，例如 `http://192.168.1.8:3000`（不要用 localhost）
 * - Android 模拟器访问本机：常用 `http://10.0.2.2:3000`
 *
 * 在 `interview_agent/.env` 中设置 EXPO_PUBLIC_API_BASE_URL，修改后需重启 Expo。
 */
export function getApiBaseUrl(): string {
  const u = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (typeof u === 'string' && u.trim().length > 0) {
    return u.trim().replace(/\/$/, '');
  }
  return '';
}

export function isBackendConfigured(): boolean {
  return getApiBaseUrl().length > 0;
}

/** 与后端 prompts 文件名一致，默认 interview-coach */
export function getDefaultAiId(): string {
  const v = process.env.EXPO_PUBLIC_AI_ID;
  if (typeof v === 'string' && v.trim().length > 0) return v.trim();
  return 'interview-coach';
}
