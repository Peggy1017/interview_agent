import { KNOWLEDGE_BASE, type KnowledgeChunk } from '@/lib/content/knowledge-base';
import type { RoleId } from '@/lib/content/roles';

function tokenize(q: string): string[] {
  return String(q || '')
    .toLowerCase()
    .split(/[\s，。、“”"'.!?！？:：;；()（）[\]{}<>《》/\\|-]+/g)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function scoreChunk(tokens: string[], c: KnowledgeChunk): number {
  const title = c.title.toLowerCase();
  const content = c.content.toLowerCase();
  const tags = c.tags.map((t) => t.toLowerCase());
  let score = 0;
  for (const t of tokens) {
    if (tags.some((x) => x.includes(t))) score += 6;
    if (title.includes(t)) score += 4;
    if (content.includes(t)) score += 1;
  }
  return score;
}

export function searchLocalKnowledge(roleId: RoleId, query: string, limit = 4): KnowledgeChunk[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];
  const rows = KNOWLEDGE_BASE.filter((c) => c.roleId === roleId)
    .map((c) => ({ c, s: scoreChunk(tokens, c) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, Math.max(1, Math.min(8, limit)))
    .map((x) => x.c);
  return rows;
}

export function buildUserMessageWithLocalRag(opts: { roleId: RoleId; userMessage: string; ragLimit?: number }): string {
  const userMessage = String(opts.userMessage || '').trim();
  const ragLimit = opts.ragLimit ?? 4;
  const hits = searchLocalKnowledge(opts.roleId, userMessage, ragLimit);
  if (hits.length === 0) return userMessage;
  const ragBlock = hits
    .map((h, i) => `【片段 ${i + 1}】${h.title}\n${h.content}`)
    .join('\n\n');
  return [
    '【知识库检索（前端本地）】',
    ragBlock,
    '',
    '【候选人输入】',
    userMessage,
  ].join('\n');
}

