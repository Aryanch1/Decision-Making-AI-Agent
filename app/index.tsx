import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { analyzeDecision, sampleDecision } from '../lib/engine';
import type { DecisionInput, DecisionOption, DecisionReport } from '../lib/engine';
import { geminiChallenge } from '../lib/gemini';
import type { ChallengeResult } from '../lib/gemini';

const INK = '#10131F';
const INK2 = '#1A1F33';
const GOLD = '#D9A441';
const PAPER = '#F6F1E7';
const MUTED = '#9AA3B8';
const GREEN = '#4CC38A';
const RED = '#E5484D';

const HISTORY_KEY = 'verdict-history-v1';
const KEY_KEY = 'verdict-gemini-key';

type OptionDraft = Required<Pick<DecisionOption, 'name' | 'cost' | 'benefit' | 'downside' | 'probability' | 'risk' | 'effortHours'>> & {
  isDoNothing: boolean;
  reversible: boolean;
  prosText: string;
  consText: string;
  scores: Record<string, number>;
};

function toDraft(o: DecisionOption): OptionDraft {
  return {
    name: o.name,
    cost: o.cost ?? 0,
    benefit: o.benefit ?? 0,
    downside: o.downside ?? 0,
    probability: o.probability ?? 0.7,
    risk: o.risk ?? 5,
    effortHours: o.effortHours ?? 0,
    isDoNothing: Boolean(o.isDoNothing),
    reversible: o.reversible !== false,
    prosText: (o.pros ?? []).join('\n'),
    consText: (o.cons ?? []).join('\n'),
    scores: { ...(o.scores ?? {}) },
  };
}

function Stepper({ label, value, step, min, max, format, onChange }: {
  label: string; value: number; step: number; min: number; max: number;
  format?: (v: number) => string; onChange: (v: number) => void;
}) {
  const show = format ? format(value) : String(Math.round(value * 100) / 100);
  return (
    <View style={styles.stepper}>
      <Text style={styles.stepperLabel}>{label}</Text>
      <View style={styles.stepperControls}>
        <Pressable style={styles.stepBtn} onPress={() => onChange(Math.max(min, value - step))}>
          <Text style={styles.stepBtnText}>−</Text>
        </Pressable>
        <Text style={styles.stepperValue}>{show}</Text>
        <Pressable style={styles.stepBtn} onPress={() => onChange(Math.min(max, value + step))}>
          <Text style={styles.stepBtnText}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

export default function VerdictScreen() {
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const sample = useMemo(() => sampleDecision(), []);
  const [title, setTitle] = useState(sample.title);
  const [question, setQuestion] = useState(sample.question);
  const [goal, setGoal] = useState(sample.goal);
  const [constraintsText, setConstraintsText] = useState((sample.constraints ?? []).join('\n'));
  const [criteria, setCriteria] = useState(sample.criteria ?? []);
  const [options, setOptions] = useState<OptionDraft[]>(sample.options.map(toDraft));
  const [assumptionsText, setAssumptionsText] = useState(
    (sample.assumptions ?? []).map((a) => `${a.text} | ${a.confidence ?? 50} | ${a.evidence ?? ''}`).join('\n')
  );
  const [report, setReport] = useState<DecisionReport | null>(null);
  const [challenge, setChallenge] = useState<ChallengeResult | null>(null);
  const [challenging, setChallenging] = useState(false);
  const [history, setHistory] = useState<DecisionReport[]>([]);
  const [geminiKey, setGeminiKey] = useState('');

  useEffect(() => {
    AsyncStorage.getItem(HISTORY_KEY).then((raw) => {
      if (raw) setHistory(JSON.parse(raw));
    }).catch(() => {});
    AsyncStorage.getItem(KEY_KEY).then((raw) => {
      if (raw) setGeminiKey(raw);
    }).catch(() => {});
  }, []);

  const updateOption = (index: number, patch: Partial<OptionDraft>) =>
    setOptions((prev) => prev.map((o, i) => (i === index ? { ...o, ...patch } : o)));

  const govern = async () => {
    const input: DecisionInput = {
      title, question, goal,
      constraints: constraintsText.split('\n').map((s) => s.trim()).filter(Boolean),
      criteria,
      options: options.map((o) => ({
        name: o.name, cost: o.cost, benefit: o.benefit, downside: o.downside,
        probability: o.probability, risk: o.risk, effortHours: o.effortHours,
        isDoNothing: o.isDoNothing, reversible: o.reversible,
        pros: o.prosText.split('\n').map((s) => s.trim()).filter(Boolean),
        cons: o.consText.split('\n').map((s) => s.trim()).filter(Boolean),
        scores: o.scores,
      })),
      assumptions: assumptionsText.split('\n').map((line) => {
        const [text, confidence, evidence] = line.split('|').map((s) => (s ?? '').trim());
        return { text, confidence: Number(confidence) || 50, evidence: evidence ?? '' };
      }).filter((a) => a.text),
    };
    const result = analyzeDecision(input);
    if (!result.ok) {
      const message = (result.errors ?? []).join('\n');
      if (Platform.OS === 'web') window.alert(message);
      else Alert.alert('Not ready to govern', message);
      return;
    }
    setReport(result);
    setChallenge(null);
    const next = [result, ...history].slice(0, 50);
    setHistory(next);
    AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next)).catch(() => {});
  };

  const runChallenge = async () => {
    if (!report) return;
    setChallenging(true);
    try {
      setChallenge(await geminiChallenge(report, geminiKey));
    } finally {
      setChallenging(false);
    }
  };

  const shareReport = async () => {
    if (!report) return;
    const text = `Verdict: ${report.winner} (${report.recommendation.confidence} percent confidence)\n${report.question}\nReview date: ${report.reviewDate}`;
    if (Platform.OS === 'web' && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      window.alert('Verdict copied to clipboard.');
    } else {
      await Share.share({ message: text });
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={[styles.page, wide && styles.pageWide]}>
        <LinearGradient colors={['#232A4D', INK]} style={styles.hero}>
          <Text style={styles.kicker}>DECISION MAKING AI AGENT</Text>
          <Text style={styles.heroTitle}>Verdict</Text>
          <Text style={styles.heroSub}>
            Not a pros and cons list. A complete governance framework: define the decision, weigh
            the criteria, price the risk, check your biases, test what flips the answer, then act
            with a review date and an audit trail.
          </Text>
          <View style={styles.badgeRow}>
            <View style={styles.badge}><Text style={styles.badgeText}>Offline engine always on</Text></View>
            <View style={styles.badge}><Text style={styles.badgeText}>{geminiKey ? 'Gemini key saved on device' : 'Demo mode until a Gemini key is set'}</Text></View>
          </View>
        </LinearGradient>

        <Text style={styles.section}>1. Define the decision</Text>
        <View style={styles.card}>
          <Text style={styles.label}>Decision title</Text>
          <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholderTextColor={MUTED} />
          <Text style={styles.label}>Decision question</Text>
          <TextInput style={[styles.input, styles.multiline]} value={question} onChangeText={setQuestion} multiline placeholderTextColor={MUTED} />
          <Text style={styles.label}>Goal it must serve</Text>
          <TextInput style={[styles.input, styles.multiline]} value={goal} onChangeText={setGoal} multiline placeholderTextColor={MUTED} />
          <Text style={styles.label}>Constraints, one per line</Text>
          <TextInput style={[styles.input, styles.multiline]} value={constraintsText} onChangeText={setConstraintsText} multiline placeholderTextColor={MUTED} />
        </View>

        <Text style={styles.section}>2. Criteria and weights</Text>
        <View style={styles.card}>
          {criteria.map((c, i) => (
            <Stepper key={c.name} label={c.name} value={c.weight} step={5} min={0} max={100}
              onChange={(v) => setCriteria((prev) => prev.map((x, j) => (j === i ? { ...x, weight: v } : x)))} />
          ))}
          <Text style={styles.hint}>Weights are normalized automatically. Raise what matters most for this decision.</Text>
        </View>

        <Text style={styles.section}>3. Options, including doing nothing</Text>
        {options.map((o, i) => (
          <View key={i} style={styles.card}>
            <TextInput style={styles.optionName} value={o.name} onChangeText={(v) => updateOption(i, { name: v })} placeholderTextColor={MUTED} />
            <View style={styles.grid}>
              <Stepper label="Cost" value={o.cost} step={5} min={0} max={1000} onChange={(v) => updateOption(i, { cost: v })} />
              <Stepper label="Benefit if it works" value={o.benefit} step={5} min={0} max={2000} onChange={(v) => updateOption(i, { benefit: v })} />
              <Stepper label="Downside if it fails" value={o.downside} step={5} min={0} max={2000} onChange={(v) => updateOption(i, { downside: v })} />
              <Stepper label="Success odds" value={o.probability} step={0.05} min={0} max={1}
                format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateOption(i, { probability: Math.round(v * 100) / 100 })} />
              <Stepper label="Risk (0 to 10)" value={o.risk} step={1} min={0} max={10} onChange={(v) => updateOption(i, { risk: v })} />
              <Stepper label="Effort hours" value={o.effortHours} step={10} min={0} max={5000} onChange={(v) => updateOption(i, { effortHours: v })} />
            </View>
            <Text style={styles.label}>Scores per criterion (0 to 10)</Text>
            {criteria.map((c) => (
              <Stepper key={c.name} label={c.name} value={o.scores[c.name] ?? 5} step={1} min={0} max={10}
                onChange={(v) => updateOption(i, { scores: { ...o.scores, [c.name]: v } })} />
            ))}
            <Text style={styles.label}>Pros, one per line</Text>
            <TextInput style={[styles.input, styles.multiline]} value={o.prosText} multiline
              onChangeText={(v) => updateOption(i, { prosText: v })} placeholderTextColor={MUTED} />
            <Text style={styles.label}>Cons, one per line</Text>
            <TextInput style={[styles.input, styles.multiline]} value={o.consText} multiline
              onChangeText={(v) => updateOption(i, { consText: v })} placeholderTextColor={MUTED} />
            <View style={styles.toggleRow}>
              <Pressable style={[styles.toggle, o.reversible && styles.toggleOn]}
                onPress={() => updateOption(i, { reversible: !o.reversible })}>
                <Text style={styles.toggleText}>{o.reversible ? 'Reversible' : 'Hard to reverse'}</Text>
              </Pressable>
              {options.length > 2 && (
                <Pressable style={styles.toggle} onPress={() => setOptions((prev) => prev.filter((_, j) => j !== i))}>
                  <Text style={[styles.toggleText, { color: RED }]}>Remove option</Text>
                </Pressable>
              )}
            </View>
          </View>
        ))}
        <Pressable style={styles.secondaryBtn}
          onPress={() => setOptions((prev) => [...prev, toDraft({ name: `Option ${prev.length + 1}`, scores: {} })])}>
          <Text style={styles.secondaryBtnText}>Add another option</Text>
        </Pressable>

        <Text style={styles.section}>4. Evidence and assumptions</Text>
        <View style={styles.card}>
          <Text style={styles.hint}>One per line: assumption | confidence percent | evidence. No evidence means it counts as a guess and lowers confidence.</Text>
          <TextInput style={[styles.input, styles.multiline]} value={assumptionsText} multiline
            onChangeText={setAssumptionsText} placeholderTextColor={MUTED} />
        </View>

        <Pressable style={styles.primaryBtn} onPress={govern}>
          <Text style={styles.primaryBtnText}>Govern this decision</Text>
        </Pressable>

        {report && (
          <>
            <Text style={styles.section}>The verdict</Text>
            <LinearGradient colors={['#3A2E12', INK2]} style={styles.verdictCard}>
              <Text style={styles.kicker}>RECOMMENDATION</Text>
              <Text style={styles.verdictTitle}>{report.winner}</Text>
              <Text style={styles.verdictMeta}>
                Confidence {report.recommendation.confidence} percent ({report.recommendation.confidenceLabel})
                {report.runnerUp ? ` · beats ${report.runnerUp} by ${report.margin} points` : ''}
              </Text>
              {report.recommendation.reasons.map((r) => (
                <Text key={r} style={styles.body}>• {r}</Text>
              ))}
              <Text style={[styles.body, { color: GOLD }]}>What would change it: {report.recommendation.whatWouldChangeIt}</Text>
              <Text style={styles.body}>Review date: {report.reviewDate}</Text>
            </LinearGradient>

            <Text style={styles.section}>Ranking, expected value and regret</Text>
            <View style={styles.card}>
              {report.ranked.map((o, i) => (
                <View key={o.name} style={styles.rankRow}>
                  <View style={styles.rankHead}>
                    <Text style={styles.rankName}>{i + 1}. {o.name}</Text>
                    <Text style={styles.rankScore}>{o.finalScore}/10</Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View style={[styles.barFill, { width: `${Math.min(100, o.finalScore * 10)}%` }]} />
                  </View>
                  <Text style={styles.hint}>
                    Criteria {o.weightedScore} · Expected value {o.expectedValue} · Worst {o.worstCase} · Best {o.bestCase}
                    {o.costBenefitRatio !== null ? ` · Cost benefit ${o.costBenefitRatio}x` : ''}
                    {` · Max regret ${report.regret.find((r) => r.name === o.name)?.maxRegret}`}
                  </Text>
                  {o.pros.length > 0 && <Text style={[styles.hint, { color: GREEN }]}>Pros: {o.pros.join('; ')}</Text>}
                  {o.cons.length > 0 && <Text style={[styles.hint, { color: RED }]}>Cons: {o.cons.join('; ')}</Text>}
                </View>
              ))}
            </View>

            <Text style={styles.section}>Sensitivity: what flips the answer</Text>
            <View style={styles.card}>
              <Text style={styles.body}>
                Winner stays the same in {report.sensitivity.stabilityPercent} percent of {report.sensitivity.scenarios.length} scenarios
                (weights shifted, odds cut, costs raised, benefits cut).
              </Text>
              {report.sensitivity.flips.length === 0
                ? <Text style={[styles.body, { color: GREEN }]}>No tested change flips the answer.</Text>
                : report.sensitivity.flips.map((f) => <Text key={f} style={[styles.body, { color: GOLD }]}>Flips when: {f}</Text>)}
            </View>

            <Text style={styles.section}>Bias checks</Text>
            <View style={styles.card}>
              {report.biases.map((b) => (
                <View key={b.id} style={styles.rankRow}>
                  <Text style={styles.rankName}>{b.name}</Text>
                  <Text style={styles.hint}>{b.why}</Text>
                  <Text style={[styles.hint, { color: GOLD }]}>{b.test}</Text>
                </View>
              ))}
            </View>

            <Text style={styles.section}>Evidence check</Text>
            <View style={styles.card}>
              {report.evidence.assumptions.length === 0
                ? <Text style={styles.body}>No assumptions recorded. Add them above to strengthen confidence.</Text>
                : report.evidence.assumptions.map((a) => (
                  <Text key={a.text} style={styles.body}>
                    • {a.text} ({a.confidence} percent) — {a.verdict}
                  </Text>
                ))}
            </View>

            <Text style={styles.section}>Action plan</Text>
            <View style={styles.card}>
              {report.actionPlan.map((s) => (
                <Text key={s.step} style={styles.body}>[{s.due}] {s.step} (owner: {s.owner})</Text>
              ))}
            </View>

            <Text style={styles.section}>Audit trail</Text>
            <View style={styles.card}>
              {report.auditTrail.map((a) => (
                <Text key={a.event + a.at} style={styles.hint}>{a.at.slice(0, 19).replace('T', ' ')} · {a.event}: {a.detail}</Text>
              ))}
            </View>

            <Pressable style={styles.primaryBtn} onPress={runChallenge} disabled={challenging}>
              <Text style={styles.primaryBtnText}>{challenging ? 'Challenging…' : 'Gemini: explain and challenge me'}</Text>
            </Pressable>
            {challenge && (
              <View style={styles.card}>
                <Text style={styles.kicker}>{challenge.mode === 'live' ? 'GEMINI LIVE' : 'DEMO MODE'}</Text>
                <Text style={styles.body}>{challenge.text}</Text>
              </View>
            )}
            <Pressable style={styles.secondaryBtn} onPress={shareReport}>
              <Text style={styles.secondaryBtnText}>Share the verdict</Text>
            </Pressable>
          </>
        )}

        <Text style={styles.section}>Gemini key (optional)</Text>
        <View style={styles.card}>
          <Text style={styles.hint}>
            Free key from Google AI Studio (aistudio.google.com). On mobile it is stored only on this
            device. On web the server uses its GEMINI_API_KEY environment variable. Without any key,
            Verdict runs the full offline engine and labels the challenge as demo mode.
          </Text>
          <TextInput style={styles.input} value={geminiKey} secureTextEntry placeholder="Paste your Gemini API key"
            placeholderTextColor={MUTED}
            onChangeText={(v) => { setGeminiKey(v); AsyncStorage.setItem(KEY_KEY, v).catch(() => {}); }} />
        </View>

        {history.length > 0 && (
          <>
            <Text style={styles.section}>Decision history</Text>
            <View style={styles.card}>
              {history.map((h) => (
                <Pressable key={h.id} style={styles.rankRow} onPress={() => { setReport(h); setChallenge(null); }}>
                  <Text style={styles.rankName}>{h.title}</Text>
                  <Text style={styles.hint}>
                    {h.createdAt.slice(0, 10)} · Verdict: {h.winner} · {h.recommendation.confidence} percent · Review {h.reviewDate}
                  </Text>
                </Pressable>
              ))}
              <Pressable onPress={() => { setHistory([]); AsyncStorage.removeItem(HISTORY_KEY).catch(() => {}); }}>
                <Text style={[styles.hint, { color: RED }]}>Clear history</Text>
              </Pressable>
            </View>
          </>
        )}

        <Text style={styles.footer}>Verdict by Aryanmouli Cherupalli · MIT License</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: INK },
  page: { padding: 18, paddingBottom: 48, gap: 12 },
  pageWide: { maxWidth: 880, alignSelf: 'center', width: '100%' },
  hero: { borderRadius: 28, padding: 26, borderWidth: 1, borderColor: '#2A3157' },
  kicker: { color: GOLD, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 2 },
  heroTitle: { color: PAPER, fontFamily: 'Fraunces_700Bold', fontSize: 56, marginVertical: 6 },
  heroSub: { color: '#C9CFE0', fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 23 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  badge: { borderWidth: 1, borderColor: GOLD, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  badgeText: { color: GOLD, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  section: { color: PAPER, fontFamily: 'Fraunces_600SemiBold', fontSize: 24, marginTop: 18 },
  card: { backgroundColor: INK2, borderRadius: 22, padding: 18, borderWidth: 1, borderColor: '#262D4D', gap: 8 },
  label: { color: GOLD, fontFamily: 'Inter_600SemiBold', fontSize: 13, marginTop: 8 },
  input: {
    backgroundColor: PAPER, color: INK, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12,
    fontFamily: 'Inter_400Regular', fontSize: 15,
  },
  multiline: { minHeight: 64, textAlignVertical: 'top' },
  optionName: {
    color: PAPER, fontFamily: 'Fraunces_600SemiBold', fontSize: 22,
    borderBottomWidth: 1, borderBottomColor: '#2A3157', paddingVertical: 6,
  },
  grid: { gap: 2 },
  stepper: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5 },
  stepperLabel: { color: '#C9CFE0', fontFamily: 'Inter_400Regular', fontSize: 14, flex: 1 },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: {
    width: 34, height: 34, borderRadius: 17, backgroundColor: '#262D4D',
    alignItems: 'center', justifyContent: 'center',
  },
  stepBtnText: { color: GOLD, fontSize: 18, fontFamily: 'Inter_700Bold' },
  stepperValue: { color: PAPER, fontFamily: 'Inter_700Bold', fontSize: 15, minWidth: 52, textAlign: 'center' },
  hint: { color: MUTED, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
  body: { color: '#E6E9F2', fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22 },
  toggleRow: { flexDirection: 'row', gap: 10, marginTop: 10, flexWrap: 'wrap' },
  toggle: { borderWidth: 1, borderColor: '#2A3157', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  toggleOn: { borderColor: GREEN },
  toggleText: { color: PAPER, fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  primaryBtn: { backgroundColor: GOLD, borderRadius: 999, paddingVertical: 17, alignItems: 'center', marginTop: 14 },
  primaryBtnText: { color: INK, fontFamily: 'Inter_700Bold', fontSize: 16 },
  secondaryBtn: { borderWidth: 1, borderColor: GOLD, borderRadius: 999, paddingVertical: 14, alignItems: 'center' },
  secondaryBtnText: { color: GOLD, fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  verdictCard: { borderRadius: 26, padding: 24, borderWidth: 1, borderColor: GOLD, gap: 8 },
  verdictTitle: { color: PAPER, fontFamily: 'Fraunces_700Bold', fontSize: 34, lineHeight: 40 },
  verdictMeta: { color: GOLD, fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  rankRow: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#262D4D', gap: 5 },
  rankHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rankName: { color: PAPER, fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  rankScore: { color: GOLD, fontFamily: 'Inter_700Bold', fontSize: 16 },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: '#262D4D', overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4, backgroundColor: GOLD },
  footer: { color: MUTED, fontFamily: 'Inter_400Regular', fontSize: 13, textAlign: 'center', marginTop: 26 },
});
