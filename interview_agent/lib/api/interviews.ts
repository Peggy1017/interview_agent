import { getApiBaseUrl } from '@/constants/api';

export type ServerConversation = {
  id: string;
  userId: string;
  aiId: string;
  roleId: string;
  title: string;
  completed?: boolean;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
};

export type ServerMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
};

export async function fetchInterviewConversations(userId: string): Promise<ServerConversation[]> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const url = `${base}/api/interviews/conversations?userId=${encodeURIComponent(userId)}`;
  const res = await fetch(url);
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || `HTTP ${res.status}`);
  }
  const json = (await res.json()) as { conversations?: ServerConversation[] };
  return json.conversations ?? [];
}

export async function fetchInterviewMessages(
  userId: string,
  conversationId: string,
): Promise<{ messages: ServerMessage[]; roleId?: string; aiId?: string }> {
  const base = getApiBaseUrl();
  if (!base) throw new Error('未配置 EXPO_PUBLIC_API_BASE_URL');
  const url = `${base}/api/interviews/conversations/${encodeURIComponent(conversationId)}/messages?userId=${encodeURIComponent(userId)}`;
  const res = await fetch(url);
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || `HTTP ${res.status}`);
  }
  return res.json() as Promise<{ messages: ServerMessage[]; roleId?: string; aiId?: string }>;
}
