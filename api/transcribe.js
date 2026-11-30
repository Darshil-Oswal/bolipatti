function getCloudProviderConfig() {
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const geminiModel = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim() || 'gemini-2.5-flash';
  if (geminiKey) return { provider: 'gemini', apiKey: geminiKey, geminiModel };

  const sarvamKey = (process.env.SARVAM_API_KEY || '').trim();
  if (sarvamKey) return { provider: 'sarvam', apiKey: sarvamKey, geminiModel };

  return null;
}

function parseJsonFromModelText(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return {};
    return JSON.parse(match[0]);
  }
}

async function transcribeWithGemini(apiKey, audioBase64, mimeType, language, signal, model = 'gemini-2.5-flash') {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = [
    `Transcribe this worker audio clip verbatim in ${language || 'hi-IN'} (Hindi, Marathi, Hinglish, Marathlish, or Indian English).`,
    'Preserve numbers, amounts, names, and dates accurately.',
    'Return ONLY JSON: { "transcript": "..." }',
  ].join(' ');

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: mimeType || 'audio/webm',
                data: audioBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!resp.ok) throw new Error(`Gemini STT HTTP ${resp.status}`);
  const data = await resp.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const parsed = parseJsonFromModelText(rawText);
  return typeof parsed.transcript === 'string' ? parsed.transcript.trim() : '';
}

async function transcribeWithSarvam(apiKey, audioBase64, mimeType, language, signal) {
  const buffer = Buffer.from(audioBase64, 'base64');
  const cleanMime = mimeType || 'audio/webm';
  const ext = cleanMime.includes('mp4') ? 'm4a' : cleanMime.includes('wav') ? 'wav' : 'webm';
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: cleanMime }), `speech.${ext}`);
  form.append('model', 'saarika:v2');
  if (language) {
    form.append('language_code', language);
  }

  const resp = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
    },
    signal,
    body: form,
  });

  if (!resp.ok) throw new Error(`Sarvam STT HTTP ${resp.status}`);
  const data = await resp.json();
  return typeof data?.transcript === 'string' ? data.transcript.trim() : '';
}

export async function POST(request) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const { audioBase64, mimeType, language } = body || {};
  if (typeof audioBase64 !== 'string' || audioBase64.length < 16) {
    return Response.json({ ok: false, error: 'Missing audio payload' }, { status: 400 });
  }

  const config = getCloudProviderConfig();
  if (!config) {
    return Response.json({ ok: false, fallback: true, reason: 'no_cloud_key' });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);

  try {
    const transcript =
      config.provider === 'gemini'
        ? await transcribeWithGemini(config.apiKey, audioBase64, mimeType, language, controller.signal, config.geminiModel)
        : await transcribeWithSarvam(config.apiKey, audioBase64, mimeType, language, controller.signal);

    if (!transcript) {
      return Response.json({ ok: false, fallback: true, reason: 'empty_transcript' });
    }

    return Response.json({
      ok: true,
      provider: config.provider,
      transcript,
    });
  } catch (err) {
    console.warn('[BoliPatti] /api/transcribe error:', err?.message || err);
    return Response.json({
      ok: false,
      fallback: true,
      reason: 'cloud_stt_unavailable',
    });
  } finally {
    clearTimeout(timer);
  }
}
