const test = require('node:test');
const assert = require('node:assert');
const engine = require('../lib/engine.js');

test('sample decision governs end to end', () => {
  const report = engine.analyzeDecision(engine.sampleDecision());
  assert.strictEqual(report.ok, true);
  assert.ok(report.winner);
  assert.strictEqual(report.ranked.length, 3);
  assert.ok(report.recommendation.confidence >= 5 && report.recommendation.confidence <= 97);
  assert.ok(report.actionPlan.length >= 3);
  assert.ok(report.auditTrail.length >= 4);
  assert.ok(report.reviewDate);
});

test('expected value math is exact', () => {
  const criteria = engine.normalizeWeights([{ name: 'Impact', weight: 100 }]);
  const scored = engine.scoreOption(
    { name: 'Bet', cost: 10, benefit: 100, downside: 40, probability: 0.5, scores: { Impact: 8 } },
    criteria
  );
  assert.strictEqual(scored.expectedValue, 20); // 50 - 10 - 20
  assert.strictEqual(scored.worstCase, -50);
  assert.strictEqual(scored.bestCase, 90);
  assert.strictEqual(scored.weightedScore, 8);
});

test('validation catches missing pieces', () => {
  const errors = engine.validateDecision({ title: '', options: [{ name: 'Only one' }] });
  assert.ok(errors.length >= 3);
  assert.strictEqual(engine.analyzeDecision({}).ok, false);
});

test('weights normalize to shares summing to one', () => {
  const criteria = engine.normalizeWeights(engine.DEFAULT_CRITERIA);
  const sum = criteria.reduce((s, c) => s + c.share, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
});

test('do nothing can win and gets a trigger plan', () => {
  const input = engine.sampleDecision();
  input.options[0].benefit = 5; input.options[0].probability = 0.2;
  input.options[1].benefit = 5; input.options[1].probability = 0.1;
  Object.keys(input.options[2].scores).forEach((k) => { input.options[2].scores[k] = 10; });
  const report = engine.analyzeDecision(input);
  assert.strictEqual(report.winner, 'Do nothing for now');
  assert.ok(report.actionPlan.some((s) => /trigger/i.test(s.step)));
  assert.ok(report.biases.some((b) => b.id === 'status-quo'));
});

test('bias checks flag overconfidence and missing cons', () => {
  const input = engine.sampleDecision();
  input.options.forEach((o) => { o.cons = []; });
  input.options[0].probability = 0.99;
  const report = engine.analyzeDecision(input);
  const ids = report.biases.map((b) => b.id);
  assert.ok(ids.includes('confirmation'));
  assert.ok(ids.includes('overconfidence'));
});

test('sensitivity reports stability between 0 and 100', () => {
  const report = engine.analyzeDecision(engine.sampleDecision());
  assert.ok(report.sensitivity.stabilityPercent >= 0 && report.sensitivity.stabilityPercent <= 100);
  assert.strictEqual(report.sensitivity.scenarios.length, 13);
});

test('evidence check marks unsupported assumptions', () => {
  const report = engine.analyzeDecision(engine.sampleDecision());
  assert.strictEqual(report.evidence.unsupportedCount, 1);
});

test('regret table covers every option', () => {
  const report = engine.analyzeDecision(engine.sampleDecision());
  assert.strictEqual(report.regret.length, 3);
  report.regret.forEach((r) => assert.ok(r.maxRegret >= 0));
});

test('ranking is sorted by final score', () => {
  const report = engine.analyzeDecision(engine.sampleDecision());
  const scores = report.ranked.map((o) => o.finalScore);
  assert.deepStrictEqual(scores, [...scores].sort((a, b) => b - a));
});
