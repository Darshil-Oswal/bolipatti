export async function GET() {
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const sarvamKey = (process.env.SARVAM_API_KEY || '').trim();
  const hasKey = Boolean(geminiKey || sarvamKey);

  return Response.json({
    mode: hasKey ? 'hybrid_ai' : 'local',
    hasCloudKey: hasKey,
  });
}
