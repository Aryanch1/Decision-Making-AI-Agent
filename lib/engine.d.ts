export interface Criterion { name: string; weight: number; share?: number }
export interface DecisionOption {
  name: string; description?: string; isDoNothing?: boolean;
  cost?: number; benefit?: number; downside?: number; probability?: number;
  risk?: number; effortHours?: number; reversible?: boolean;
  pros?: string[]; cons?: string[]; scores?: Record<string, number>;
}
export interface Assumption { text: string; confidence?: number; evidence?: string }
export interface DecisionInput {
  title: string; question: string; goal: string;
  constraints?: string[]; deadline?: string | null; owner?: string; startDate?: string;
  criteria?: Criterion[]; options: DecisionOption[]; assumptions?: Assumption[];
}
export interface RankedOption {
  name: string; description: string; isDoNothing: boolean;
  pros: string[]; cons: string[]; cost: number; benefit: number;
  probability: number; risk: number; downside: number; effortHours: number;
  reversible: boolean; weightedScore: number; expectedValue: number;
  worstCase: number; bestCase: number; costBenefitRatio: number | null;
  evScaled: number; finalScore: number;
  breakdown: { criterion: string; score: number; weightShare: number; contribution: number }[];
}
export interface DecisionReport {
  ok: boolean; errors?: string[]; id: string; createdAt: string;
  title: string; question: string; goal: string; constraints: string[];
  deadline: string | null;
  criteria: { name: string; weight: number; share: number }[];
  ranked: RankedOption[]; winner: string; runnerUp: string | null; margin: number;
  regret: { name: string; worstCase: number; maxRegret: number }[];
  sensitivity: { scenarios: { label: string; winner: string; flipped: boolean }[]; flips: string[]; stabilityPercent: number };
  evidence: { assumptions: { text: string; confidence: number; evidence: string; verdict: string }[]; averageConfidence: number | null; unsupportedCount: number };
  biases: { id: string; name: string; why: string; test: string }[];
  recommendation: { option: string; confidence: number; confidenceLabel: string; reasons: string[]; whatWouldChangeIt: string };
  actionPlan: { step: string; owner: string; due: string }[];
  reviewDate: string;
  auditTrail: { at: string; event: string; detail: string }[];
}
export const DEFAULT_CRITERIA: Criterion[];
export function analyzeDecision(input: DecisionInput, now?: string | Date): DecisionReport;
export function sampleDecision(): DecisionInput;
export function validateDecision(input: DecisionInput): string[];
