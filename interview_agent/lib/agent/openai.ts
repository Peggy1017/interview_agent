import type { LlmMessage } from '@/lib/chat/types';

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

export type AgentReply = {
  text: string;
};

function requireApiKey(): string {
  if (!OPENAI_API_KEY) {
    throw new Error(
      'Missing EXPO_PUBLIC_OPENAI_API_KEY. Set it in your environment (or EAS secrets) to enable agent responses.'
    );
  }
  return OPENAI_API_KEY;
}

export async function chatWithAgent(params: { messages: LlmMessage[]; signal?: AbortSignal }): Promise<AgentReply> {
  const apiKey = requireApiKey();

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      temperature: 0.2,
      messages: params.messages,
    }),
    signal: params.signal,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`OpenAI chat failed (${res.status}): ${text || res.statusText}`);
  }

  const json: any = await res.json();
  const content = json?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('OpenAI chat returned no content.');
  return { text: content };
}

