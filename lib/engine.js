'use strict';
/**
 * Verdict decision governance engine.
 * Pure, offline, deterministic. The same structure runs with or without
 * a Gemini key; Gemini only explains and challenges, it never decides.
 *
 * A decision is governed end to end:
 * definition, goals and constraints, options (including do nothing),
 * criteria and weights, evidence and assumptions, pros and cons,
 * cost benefit, risk and reversibility, expected value, worst case and
 * regret, bias checks, sensitivity, recommendation with confidence,
 * action plan, review date, and an audit trail.
 */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
const round2 = (v) => Math.round(v * 100) / 100;

const DEFAULT_CRITERIA = [
  { name: 'Impact on goal', weight: 30 },
  { name: 'Cost efficiency', weight: 20 },
  { name: 'Speed', weight: 15 },
  { name: 'Risk safety', weight: 20 },
  { name: 'Reversibility', weight: 15 },
];

const BIAS_LIBRARY = [
  { id: 'sunk-cost', name: 'Sunk cost fallacy', test: 'Are you favouring an option only because you already spent money or time on it?' },
  { id: 'confirmation', name: 'Confirmation bias', test: 'Did you look for evidence against your favourite option, or only for evidence that supports it?' },
  { id: 'anchoring', name: 'Anchoring', test: 'Is the first number or option you saw quietly setting the scale for everything else?' },
  { id: 'status-quo', name: 'Status quo bias', test: 'Would you still pick doing nothing if it were presented as a brand new option?' },
  { id: 'overconfidence', name: 'Overconfidence', test: 'Your success odds look very high. What base rate from similar decisions supports them?' },
  { id: 'recency', name: 'Recency bias', test: 'Is a recent event weighing more than the longer track record?' },
  { id: 'loss-aversion', name: 'Loss aversion', test: 'Are you rejecting a good expected value only because a loss would feel worse than an equal gain?' },
  { id: 'planning', name: 'Planning fallacy', test: 'Did you add buffer for delays and unknowns, or assume everything goes to plan?' },
];

function validateDecision(input) {
  const errors = [];
  if (!input || typeof input !== 'object') return ['Decision input is missing.'];
  if (!String(input.title || '').trim()) errors.push('Give the decision a clear title.');
  if (!String(input.question || '').trim()) errors.push('State the decision as one clear question.');
  if (!String(input.goal || '').trim()) errors.push('State the goal this decision must serve.');
  const options = Array.isArray(input.options) ? input.options : [];
  if (options.length < 2) errors.push('Add at least two options, including doing nothing.');
  options.forEach((o, i) => {
    if (!String(o.name || '').trim()) errors.push(`Option ${i + 1} needs a name.`);
    if (o.probability !== undefined && (o.probability < 0 || o.probability > 1)) {
      errors.push(`Option "${o.name}" probability must be between 0 and 1.`);
    }
  });
  const criteria = Array.isArray(input.criteria) && input.criteria.length ? input.criteria : DEFAULT_CRITERIA;
  if (criteria.every((c) => !(Number(c.weight) > 0))) errors.push('At least one criterion needs a positive weight.');
  return errors;
}

function normalizeWeights(criteria) {
  const total = criteria.reduce((s, c) => s + Math.max(0, Number(c.weight) || 0), 0) || 1;
  return criteria.map((c) => ({ name: c.name, weight: Math.max(0, Number(c.weight) || 0), share: Math.max(0, Number(c.weight) || 0) / total }));
}

function scoreOption(option, criteria) {
  const scores = option.scores || {};
  let weighted = 0;
  const breakdown = criteria.map((c) => {
    const raw = clamp(scores[c.name] !== undefined ? scores[c.name] : 5, 0, 10);
    const contribution = raw * c.share;
    weighted += contribution;
    return { criterion: c.name, score: raw, weightShare: round2(c.share * 100), contribution: round2(contribution) };
  });
  const cost = Math.max(0, Number(option.cost) || 0);
  const benefit = Math.max(0, Number(option.benefit) || 0);
  const probability = clamp(option.probability !== undefined ? option.probability : 0.7, 0, 1);
  const risk = clamp(option.risk !== undefined ? option.risk : 5, 0, 10);
  const downside = Math.max(0, Number(option.downside) || 0);
  // Expected value: probability weighted benefit, minus certain cost,
  // minus probability weighted downside. All in the user's own units.
  const expectedValue = probability * benefit - cost - (1 - probability) * downside;
  const worstCase = -cost - downside;
  const bestCase = benefit - cost;
  const costBenefitRatio = cost > 0 ? round2((probability * benefit) / cost) : null;
  return {
    name: String(option.name).trim(),
    description: String(option.description || ''),
    isDoNothing: Boolean(option.isDoNothing),
    pros: Array.isArray(option.pros) ? option.pros.filter(Boolean) : [],
    cons: Array.isArray(option.cons) ? option.cons.filter(Boolean) : [],
    cost, benefit, probability, risk, downside,
    effortHours: Math.max(0, Number(option.effortHours) || 0),
    reversible: option.reversible !== false,
    weightedScore: round2(weighted),
    breakdown,
    expectedValue: round2(expectedValue),
    worstCase: round2(worstCase),
    bestCase: round2(bestCase),
    costBenefitRatio,
  };
}

function rankOptions(scored) {
  // Blend: 60 percent weighted criteria score (0 to 10), 40 percent
  // expected value scaled against the best expected value in the set.
  const maxEv = Math.max(...scored.map((o) => o.expectedValue), 0);
  const minEv = Math.min(...scored.map((o) => o.expectedValue), 0);
  const span = maxEv - minEv || 1;
  return scored
    .map((o) => ({ ...o, evScaled: round2(((o.expectedValue - minEv) / span) * 10) }))
    .map((o) => ({ ...o, finalScore: round2(0.6 * o.weightedScore + 0.4 * o.evScaled) }))
    .sort((a, b) => b.finalScore - a.finalScore);
}

function regretTable(ranked) {
  // Regret: in the worst case for this option, how far behind the best
  // possible outcome of any option would you be?
  const bestPossible = Math.max(...ranked.map((o) => o.bestCase));
  return ranked.map((o) => ({
    name: o.name,
    worstCase: o.worstCase,
    maxRegret: round2(bestPossible - o.worstCase),
  }));
}

function sensitivityTest(input, criteria, baseWinner) {
  const flips = [];
  const scenarios = [];
  const run = (label, mutate) => {
    const copy = JSON.parse(JSON.stringify(input));
    mutate(copy);
    const crit = normalizeWeights(copy.criteria && copy.criteria.length ? copy.criteria : DEFAULT_CRITERIA);
    const ranked = rankOptions(copy.options.map((o) => scoreOption(o, crit)));
    const winner = ranked[0].name;
    scenarios.push({ label, winner, flipped: winner !== baseWinner });
    if (winner !== baseWinner) flips.push(label);
  };
  criteria.forEach((c, i) => {
    run(`Weight of "${c.name}" up 25 percent`, (copy) => { copy.criteria[i].weight = (Number(copy.criteria[i].weight) || 0) * 1.25; });
    run(`Weight of "${c.name}" down 25 percent`, (copy) => { copy.criteria[i].weight = (Number(copy.criteria[i].weight) || 0) * 0.75; });
  });
  run('All success probabilities down 15 points', (copy) => copy.options.forEach((o) => { o.probability = clamp((o.probability !== undefined ? o.probability : 0.7) - 0.15, 0, 1); }));
  run('All costs up 30 percent', (copy) => copy.options.forEach((o) => { o.cost = (Number(o.cost) || 0) * 1.3; }));
  run('All benefits down 30 percent', (copy) => copy.options.forEach((o) => { o.benefit = (Number(o.benefit) || 0) * 0.7; }));
  const stability = scenarios.length ? round2(((scenarios.length - flips.length) / scenarios.length) * 100) : 100;
  return { scenarios, flips, stabilityPercent: stability };
}

function biasChecks(input, ranked) {
  const text = `${input.title} ${input.question} ${input.goal} ${(input.options || []).map((o) => `${o.name} ${o.description || ''}`).join(' ')}`.toLowerCase();
  const winner = ranked[0];
  const flags = [];
  const add = (id, why) => {
    const lib = BIAS_LIBRARY.find((b) => b.id === id);
    flags.push({ id, name: lib.name, why, test: lib.test });
  };
  if (/already (spent|paid|invested|started)|sunk|too late to (stop|quit)/.test(text)) {
    add('sunk-cost', 'Your wording mentions money or time already spent.');
  }
  if ((input.options || []).every((o) => !(o.cons || []).length)) {
    add('confirmation', 'No option lists any cons, so the downside has not been argued yet.');
  }
  if (winner && winner.isDoNothing) {
    add('status-quo', 'Doing nothing won. That can be right, but it is also the most comfortable answer.');
  }
  if ((input.options || []).some((o) => (o.probability !== undefined ? o.probability : 0) > 0.9)) {
    add('overconfidence', 'At least one option claims over 90 percent success odds.');
  }
  if (/recently|last week|yesterday|just happened|trending/.test(text)) {
    add('recency', 'Your wording leans on a recent event.');
  }
  const bestEv = ranked.reduce((a, b) => (b.expectedValue > a.expectedValue ? b : a), ranked[0]);
  if (winner && bestEv && bestEv.name !== winner.name && bestEv.expectedValue > 0 && winner.expectedValue < bestEv.expectedValue * 0.5) {
    add('loss-aversion', `"${bestEv.name}" carries far more expected value than the winner. Check fear of loss is not deciding.`);
  }
  if ((input.options || []).some((o) => !(Number(o.effortHours) > 0) && !o.isDoNothing)) {
    add('planning', 'At least one active option has no effort estimate.');
  }
  if (!flags.length) {
    flags.push({ id: 'none', name: 'No bias flags raised', why: 'The wording and numbers did not trip any check.', test: 'Still ask one person who disagrees with you before committing.' });
  }
  return flags;
}

function evidenceCheck(input) {
  const assumptions = Array.isArray(input.assumptions) ? input.assumptions.filter((a) => String(a.text || '').trim()) : [];
  const checked = assumptions.map((a) => ({
    text: String(a.text).trim(),
    confidence: clamp(a.confidence !== undefined ? a.confidence : 50, 0, 100),
    evidence: String(a.evidence || '').trim(),
    verdict: !String(a.evidence || '').trim()
      ? 'No evidence recorded. Treat as a guess.'
      : clamp(a.confidence !== undefined ? a.confidence : 50, 0, 100) >= 70
        ? 'Supported and fairly confident.'
        : 'Some evidence, low confidence. Verify before committing.',
  }));
  const avgConfidence = checked.length ? round2(checked.reduce((s, a) => s + a.confidence, 0) / checked.length) : null;
  const unsupported = checked.filter((a) => !a.evidence).length;
  return { assumptions: checked, averageConfidence: avgConfidence, unsupportedCount: unsupported };
}

function actionPlan(input, winner) {
  const owner = String(input.owner || 'You').trim() || 'You';
  const start = input.startDate ? new Date(input.startDate) : new Date();
  const day = (n) => {
    const d = new Date(start.getTime() + n * 86400000);
    return d.toISOString().slice(0, 10);
  };
  if (winner.isDoNothing) {
    return [
      { step: 'Write down why doing nothing is the decision, and what would change it', owner, due: day(1) },
      { step: 'Set a trigger: the signal that reopens this decision', owner, due: day(2) },
      { step: 'Review the trigger and the numbers again', owner, due: day(14) },
    ];
  }
  return [
    { step: `Commit: confirm "${winner.name}" is the chosen option and tell anyone affected`, owner, due: day(1) },
    { step: 'First concrete step toward the chosen option (smallest useful action)', owner, due: day(2) },
    { step: 'Check the riskiest assumption against real evidence', owner, due: day(5) },
    { step: 'Midpoint check: cost, benefit and probability still match the model?', owner, due: day(14) },
    { step: 'Outcome review: compare result with expected value and record the lesson', owner, due: day(30) },
  ];
}

function analyzeDecision(input, now) {
  const errors = validateDecision(input);
  if (errors.length) return { ok: false, errors };
  const criteria = normalizeWeights(input.criteria && input.criteria.length ? input.criteria : DEFAULT_CRITERIA);
  const scored = input.options.map((o) => scoreOption(o, criteria));
  const ranked = rankOptions(scored);
  const winner = ranked[0];
  const runnerUp = ranked[1] || null;
  const margin = runnerUp ? round2(winner.finalScore - runnerUp.finalScore) : winner.finalScore;
  const sensitivity = sensitivityTest(input, criteria, winner.name);
  const evidence = evidenceCheck(input);
  const biases = biasChecks(input, ranked);
  const regret = regretTable(ranked);

  // Confidence: margin, sensitivity stability, evidence quality.
  let confidence = 40 + Math.min(25, margin * 8) + (sensitivity.stabilityPercent - 50) * 0.3;
  if (evidence.averageConfidence !== null) confidence += (evidence.averageConfidence - 50) * 0.2;
  if (evidence.unsupportedCount > 0) confidence -= evidence.unsupportedCount * 4;
  confidence = Math.round(clamp(confidence, 5, 97));
  const confidenceLabel = confidence >= 75 ? 'High' : confidence >= 55 ? 'Medium' : 'Low';

  const reasons = [];
  reasons.push(`Highest final score (${winner.finalScore} of 10), blending weighted criteria (${winner.weightedScore}) and expected value (${winner.expectedValue}).`);
  if (runnerUp) reasons.push(`Beats "${runnerUp.name}" by ${margin} points.`);
  reasons.push(`Expected value ${winner.expectedValue} in your units, worst case ${winner.worstCase}, best case ${winner.bestCase}.`);
  reasons.push(winner.reversible ? 'The move is reversible, so a wrong call is recoverable.' : 'The move is hard to reverse, so the bar for evidence should be higher.');
  reasons.push(`Winner stays the same in ${sensitivity.stabilityPercent} percent of sensitivity scenarios.`);

  const stamp = (now ? new Date(now) : new Date()).toISOString();
  const reviewDate = new Date((now ? new Date(now) : new Date()).getTime() + 30 * 86400000).toISOString().slice(0, 10);

  return {
    ok: true,
    id: `decision-${Date.parse(stamp)}`,
    createdAt: stamp,
    title: String(input.title).trim(),
    question: String(input.question).trim(),
    goal: String(input.goal).trim(),
    constraints: Array.isArray(input.constraints) ? input.constraints.filter(Boolean) : [],
    deadline: input.deadline || null,
    criteria,
    ranked,
    winner: winner.name,
    runnerUp: runnerUp ? runnerUp.name : null,
    margin,
    regret,
    sensitivity,
    evidence,
    biases,
    recommendation: {
      option: winner.name,
      confidence,
      confidenceLabel,
      reasons,
      whatWouldChangeIt: sensitivity.flips.length
        ? `The answer flips when: ${sensitivity.flips.slice(0, 3).join('; ')}.`
        : 'No tested change in weights, costs, benefits or odds flips the answer.',
    },
    actionPlan: actionPlan(input, winner),
    reviewDate,
    auditTrail: [
      { at: stamp, event: 'Decision defined', detail: String(input.question).trim() },
      { at: stamp, event: 'Options scored', detail: `${ranked.length} options across ${criteria.length} weighted criteria` },
      { at: stamp, event: 'Recommendation issued', detail: `${winner.name} at ${confidence} percent confidence` },
      { at: stamp, event: 'Review scheduled', detail: reviewDate },
    ],
  };
}

function sampleDecision() {
  return {
    title: 'Take the contract role or keep building products?',
    question: 'Should I take a 6 month contract role, keep building my own products, or do nothing for now?',
    goal: 'Grow income and career proof over the next 12 months without burning out',
    constraints: ['Keep evenings free for family', 'No relocation', 'Keep shipping one product a month'],
    owner: 'Aryan',
    criteria: DEFAULT_CRITERIA.map((c) => ({ ...c })),
    options: [
      {
        name: 'Take the contract role', description: 'Six months, remote, steady pay', isDoNothing: false,
        cost: 20, benefit: 90, downside: 30, probability: 0.8, risk: 4, effortHours: 960, reversible: true,
        pros: ['Steady income', 'Strong resume proof', 'Network grows'],
        cons: ['Less product time', 'Fixed schedule'],
        scores: { 'Impact on goal': 8, 'Cost efficiency': 7, Speed: 6, 'Risk safety': 8, 'Reversibility': 7 },
      },
      {
        name: 'Build products full time', description: 'Bet on my own apps and skills', isDoNothing: false,
        cost: 45, benefit: 140, downside: 60, probability: 0.45, risk: 8, effortHours: 1200, reversible: true,
        pros: ['Full ownership', 'Uncapped upside', 'Compounding audience'],
        cons: ['Income uncertain', 'Slow feedback'],
        scores: { 'Impact on goal': 9, 'Cost efficiency': 5, Speed: 5, 'Risk safety': 4, 'Reversibility': 8 },
      },
      {
        name: 'Do nothing for now', description: 'Wait one month and reassess', isDoNothing: true,
        cost: 5, benefit: 15, downside: 10, probability: 0.9, risk: 3, effortHours: 0, reversible: true,
        pros: ['No commitment', 'More information later'],
        cons: ['Momentum stalls', 'Income gap continues'],
        scores: { 'Impact on goal': 3, 'Cost efficiency': 8, Speed: 9, 'Risk safety': 9, 'Reversibility': 10 },
      },
    ],
    assumptions: [
      { text: 'The contract allows side projects', confidence: 70, evidence: 'Recruiter confirmed in writing' },
      { text: 'Products can reach steady revenue in 6 months', confidence: 40, evidence: '' },
    ],
  };
}

module.exports = { DEFAULT_CRITERIA, BIAS_LIBRARY, validateDecision, normalizeWeights, scoreOption, rankOptions, regretTable, sensitivityTest, biasChecks, evidenceCheck, actionPlan, analyzeDecision, sampleDecision };
