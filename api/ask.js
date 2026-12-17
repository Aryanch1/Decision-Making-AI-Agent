// Verdict Gemini challenge endpoint (Vercel serverless).
// The key lives only in the GEMINI_API_KEY environment variable on the
// Vercel project. Without it, the endpoint returns a clearly labelled
// demo challenge so the app never pretends to be live.

const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

function demoChallenge(summary) {
  return {
    mode: 'demo',
    text:
      'Demo mode: no GEMINI_API_KEY is set on this deployment, so this is the offline challenge. ' +
      `The engine picked "${summary.winner || 'the top option'}". Before you commit, argue the ` +
      'opposite side out loud for two minutes, name the evidence that would change your mind, and ' +
      'check the riskiest assumption against a real source. Set GEMINI_API_KEY on the Vercel ' +
      'project to get a live Gemini challenge instead.',
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST only' });
    return;
  }
  const summary = (req.body && req.body.summary) || {};
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) {
    res.status(200).json(demoChallenge(summary));
    return;
  }
  const prompt =
    'You are a decision coach. Explain this governed decision in plain words, then challenge ' +
    'the thinking hard: weakest assumption, missing option, bias risk, and what evidence would ' +
    'flip the answer. Do not just agree. Keep it under 300 words.\n\n' +
    JSON.stringify(summary, null, 2);
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      }
    );
    if (!response.ok) {
      res.status(200).json({ mode: 'demo', text: `Gemini request failed with status ${response.status}. Showing the offline challenge instead. ${demoChallenge(summary).text}` });
      return;
    }
    const payload = await response.json();
    const text = payload.candidates[0].content.parts[0].text;
    res.status(200).json({ mode: 'live', text });
  } catch (error) {
    res.status(200).json({ mode: 'demo', text: `Gemini could not be reached. Showing the offline challenge instead. ${demoChallenge(summary).text}` });
  }
};
