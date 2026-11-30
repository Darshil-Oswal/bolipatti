function getCloudProviderConfig() {
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const geminiModel = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim() || 'gemini-2.5-flash';
  if (geminiKey) return { provider: 'gemini', apiKey: geminiKey, geminiModel };

  const sarvamKey = (process.env.SARVAM_API_KEY || '').trim();
  if (sarvamKey) return { provider: 'sarvam', apiKey: sarvamKey, geminiModel };

  return null;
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

  if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}`);
  const data = await resp.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini returned empty payload');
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

  if (!resp.ok) throw new Error(`Sarvam HTTP ${resp.status}`);
  const data = await resp.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('Sarvam returned empty payload');
  return parseJsonFromModelText(text);
}

export async function POST(request) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const { text, language, localDraft } = body || {};
  if (typeof text !== 'string' || !text.trim()) {
    return Response.json({ ok: false, error: 'Missing transcript text' }, { status: 400 });
  }

  const config = getCloudProviderConfig();
  if (!config) {
    return Response.json({ ok: false, fallback: true, reason: 'no_cloud_key' });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const prompt = buildExtractionPrompt(text.trim(), language, localDraft);
    const refined =
      config.provider === 'gemini'
        ? await callGeminiExtract(config.apiKey, prompt, controller.signal, config.geminiModel)
        : await callSarvamExtract(config.apiKey, prompt, controller.signal);

    return Response.json({
      ok: true,
      engine: 'hybrid_ai',
      provider: config.provider,
      refined,
    });
  } catch (err) {
    console.error('[BoliPatti] /api/parse fallback to local:', err?.message || err);
    return Response.json({
      ok: false,
      fallback: true,
      reason: 'cloud_unavailable',
    });
  } finally {
    clearTimeout(timer);
  }
}
