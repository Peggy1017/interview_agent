/**
 * 助手气泡：去掉常见 markdown，保留 **关键词** 用于加粗展示。
 */

function stripPlainSegment(s: string): string {
  let t = s;
  t = t.replace(/```[\s\S]*?```/g, (block) => block.replace(/```/g, '').trim());
  t = t.replace(/`([^`]+)`/g, '$1');
  t = t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  t = t.replace(/^#{1,6}\s+/gm, '');
  t = t.replace(/\r/g, '');
  return t;
}

/** 按 ** 拆成交替的 plain / bold 段（奇数下标为加粗内容） */
export function splitBoldSegments(text: string): { bold: boolean; text: string }[] {
  const parts = String(text ?? '').split(/\*\*/);
  return parts.map((p, i) => ({
    bold: i % 2 === 1,
    text: i % 2 === 1 ? stripPlainSegment(p) : stripPlainSegment(p),
  }));
}
