import { Platform } from 'react-native';
import type { DecisionReport } from './engine';

export interface ChallengeResult {
  mode: 'live' | 'demo';
  text: string;
}

export function reportSummary(report: DecisionReport) {
  return {
    title: report.title,
    question: report.question,
    goal: report.goal,
    winner: report.winner,
    confidence: report.recommendation.confidence,
    ranked: report.ranked.map((o) => ({
      name: o.name,
      finalScore: o.finalScore,
      expectedValue: o.expectedValue,
      worstCase: o.worstCase,
    })),
    biases: report.biases.map((b) => b.name),
    sensitivityStability: report.sensitivity.stabilityPercent,
  };
}

function demoChallenge(report: DecisionReport): ChallengeResult {
  return {
    mode: 'demo',
    text:
      'Demo mode: no Gemini key is set, so this is the offline challenge. ' +
      `The engine picked "${report.winner}". Before you commit, argue the opposite side out loud ` +
      'for two minutes, name the evidence that would change your mind, and check the riskiest ' +
      'assumption against a real source. Add your free Gemini key below to get a live challenge.',
  };
}

/**
 * On web the challenge goes through the Vercel /api/ask endpoint, which
 * reads GEMINI_API_KEY from the server environment. On mobile the user
 * pastes their own free key (stored only on the device) and the app
 * calls Gemini directly. No key anywhere means labelled demo mode.
 */
export async function geminiChallenge(
  report: DecisionReport,
  userKey?: string
): Promise<ChallengeResult> {
  const summary = reportSummary(report);
  const prompt =
    'You are a decision coach. Explain this governed decision in plain words, then challenge ' +
    'the thinking hard: weakest assumption, missing option, bias risk, and what evidence would ' +
    'flip the answer. Do not just agree. Keep it under 300 words.\n\n' +
    JSON.stringify(summary, null, 2);

  if (userKey && userKey.trim()) {
    try {
      const response = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': userKey.trim() },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        }
      );
      if (!response.ok) throw new Error(`status ${response.status}`);
      const payload = await response.json();
      return { mode: 'live', text: payload.candidates[0].content.parts[0].text };
    } catch {
      return {
        mode: 'demo',
        text: `Your Gemini key could not be used (check it and your connection). ${demoChallenge(report).text}`,
      };
    }
  }

  if (Platform.OS === 'web') {
    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ summary }),
      });
      if (response.ok) {
        const payload = await response.json();
        return { mode: payload.mode === 'live' ? 'live' : 'demo', text: payload.text };
      }
    } catch {
      // fall through to demo
    }
  }
  return demoChallenge(report);
}
