import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '6mb' }));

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
    if (!match) {
      throw new Error('Model response did not contain valid JSON');
    }
    return JSON.parse(match[0]);
  }
}

function buildExtractionPrompt(text, language, localDraft) {
  return [
    'Extract structured Indian informal job-contract details from the worker speech transcript (Hindi, Marathi, Hinglish, Marathlish, or Indian English).',
    `Language hint: ${language || 'hi-IN'}.`,
    `Local draft hint (may have missing or misheard fields): ${JSON.stringify(localDraft || {})}`,
    `Transcript: "${text}"`,
    'Return ONLY valid JSON with these exact keys:',
    '{',
    '  "customer_name": string (empty string "" if not stated, e.g. "Sharma ji", "Mrs. Deshmukh"),',
    '  "job_type": string (short 2-3 word title in English Title Case, e.g. "Wall Painting"),',
    '  "total_amount_inr": number (0 if not stated; total contract amount including addendums),',
    '  "advance_paid_inr": number (0 if not stated; ONLY money received upfront as advance/kharchi),',
    '  "material_payer": "client" | "worker" | "worker_reimbursed" | null,',
    '  "deadline_date": string | null (e.g. "Sunday", "Tomorrow", "In 3 days", "20 Jan"; null if invalid calendar date like 30 Feb or omitted),',
    '  "addendums": [{ "description": string, "amount_inr": number }],',
    '  "materials_list": [{ "name": string, "cost_inr": number, "qty": string }]',
    '}',
  ].join('\n');
}

async function callGeminiExtract(apiKey, prompt, signal, model = 'gemini-2.5-flash') {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!resp.ok) {
    throw new Error(`Gemini HTTP ${resp.status}`);
  }

  const data = await resp.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini returned empty payload');
  }
  return parseJsonFromModelText(text);
}

async function callSarvamExtract(apiKey, prompt, signal) {
  const resp = await fetch('https://api.sarvam.ai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-subscription-key': apiKey,
    },
    signal,
    body: JSON.stringify({
      model: 'sarvam-m',
      temperature: 0.1,
      messages: [
        {
          role: 'system',
          content: 'You output strict JSON only for Indian trade deal extraction.',
        },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!resp.ok) {
    throw new Error(`Sarvam HTTP ${resp.status}`);
  }

  const data = await resp.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error('Sarvam returned empty payload');
  }
  return parseJsonFromModelText(text);
}

// Health & mode status endpoint (Zero-Key default -> local mode)
app.get('/api/status', (_req, res) => {
  const config = getCloudProviderConfig();
  const hasKey = Boolean(config);

  res.json({
    mode: hasKey ? 'hybrid_ai' : 'local',
    hasCloudKey: hasKey,
  });
});

// Optional Cloud AI refinement endpoint for ambiguous or low-confidence transcripts
app.post('/api/parse', async (req, res) => {
  const { text, language, localDraft } = req.body || {};

  if (typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ ok: false, error: 'Missing transcript text' });
    return;
  }

  const config = getCloudProviderConfig();
  if (!config) {
    res.json({ ok: false, fallback: true, reason: 'no_cloud_key' });
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const prompt = buildExtractionPrompt(text.trim(), language, localDraft);
    const refined =
      config.provider === 'gemini'
        ? await callGeminiExtract(config.apiKey, prompt, controller.signal, config.geminiModel)
        : await callSarvamExtract(config.apiKey, prompt, controller.signal);

    res.json({
      ok: true,
      engine: 'hybrid_ai',
      provider: config.provider,
      refined,
    });
  } catch (err) {
    console.warn('[BoliPatti] /api/parse fallback to local:', err?.message || err);
    res.json({
      ok: false,
      fallback: true,
      reason: 'cloud_unavailable',
    });
  } finally {
    clearTimeout(timer);
  }
});

// Optional Cloud Audio Transcription fallback when browser SpeechRecognition is unavailable/blocked
app.post('/api/transcribe', async (req, res) => {
  const { audioBase64, mimeType, language } = req.body || {};
  if (typeof audioBase64 !== 'string' || audioBase64.length < 16) {
    res.status(400).json({ ok: false, error: 'Missing audio payload' });
    return;
  }

  const config = getCloudProviderConfig();
  if (!config) {
    res.json({ ok: false, fallback: true, reason: 'no_cloud_key' });
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);

  try {
    let transcript = '';
    if (config.provider === 'gemini') {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.geminiModel)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
      const prompt = [
        `Transcribe this worker audio clip verbatim in ${language || 'hi-IN'} (Hindi, Marathi, Hinglish, Marathlish, or Indian English).`,
        'Preserve numbers, amounts, names, and dates accurately.',
        'Return ONLY JSON: { "transcript": "..." }',
      ].join(' ');
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inlineData: { mimeType: mimeType || 'audio/webm', data: audioBase64 } },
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
      transcript = typeof parsed.transcript === 'string' ? parsed.transcript.trim() : '';
    } else {
      const buffer = Buffer.from(audioBase64, 'base64');
      const cleanMime = mimeType || 'audio/webm';
      const ext = cleanMime.includes('mp4') ? 'm4a' : cleanMime.includes('wav') ? 'wav' : 'webm';
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: cleanMime }), `speech.${ext}`);
      form.append('model', 'saarika:v2');
      if (language) form.append('language_code', language);
      const resp = await fetch('https://api.sarvam.ai/speech-to-text', {
        method: 'POST',
        headers: { 'api-subscription-key': config.apiKey },
        signal: controller.signal,
        body: form,
      });
      if (!resp.ok) throw new Error(`Sarvam STT HTTP ${resp.status}`);
      const data = await resp.json();
      transcript = typeof data?.transcript === 'string' ? data.transcript.trim() : '';
    }

    if (!transcript) {
      res.json({ ok: false, fallback: true, reason: 'empty_transcript' });
      return;
    }

    res.json({ ok: true, provider: config.provider, transcript });
  } catch (err) {
    console.warn('[BoliPatti] /api/transcribe error:', err?.message || err);
    res.json({ ok: false, fallback: true, reason: 'cloud_stt_unavailable' });
  } finally {
    clearTimeout(timer);
  }
});

// Serve built client/dist in production / Docker
const clientDistPath = path.resolve(__dirname, '..', 'client', 'dist');

if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));

  // Express 4/5 safe SPA fallback for non-/api GET routes
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) {
      next();
      return;
    }
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.status(200).send(
      'BoliPatti API server is running. Build client/ first or run Vite dev server.'
    );
  });
}

app.listen(PORT, '0.0.0.0', () => {
  const hasKey = Boolean(getCloudProviderConfig());
  console.log(
    `[BoliPatti] Open app -> http://localhost:${PORT} (bound 0.0.0.0:${PORT}, mode: ${hasKey ? 'hybrid_ai' : 'local'})`
  );
});
