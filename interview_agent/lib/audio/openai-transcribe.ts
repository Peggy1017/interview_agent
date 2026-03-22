const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY;

function requireApiKey(): string {
  if (!OPENAI_API_KEY) {
    throw new Error(
      'Missing EXPO_PUBLIC_OPENAI_API_KEY. Set it in your environment (or EAS secrets) to enable voice transcription.'
    );
  }
  return OPENAI_API_KEY;
}

export async function transcribeAudio(params: {
  uri: string;
  mimeType?: string;
  fileName?: string;
  languageHint?: string;
  signal?: AbortSignal;
}): Promise<{ text: string }> {
  const apiKey = requireApiKey();
  const fileName = params.fileName ?? 'audio.m4a';
  const mimeType = params.mimeType ?? 'audio/m4a';

  const form = new FormData();
  form.append('model', 'gpt-4o-mini-transcribe');
  if (params.languageHint) form.append('language', params.languageHint);
  // React Native FormData expects this shape for file uploads.
  form.append('file', {
    uri: params.uri,
    name: fileName,
    type: mimeType,
  } as any);

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: form,
    signal: params.signal,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`OpenAI transcription failed (${res.status}): ${text || res.statusText}`);
  }

  const json: any = await res.json();
  const text = json?.text;
  if (typeof text !== 'string') throw new Error('OpenAI transcription returned no text.');
  return { text };
}

