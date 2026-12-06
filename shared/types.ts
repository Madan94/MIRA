export type Mode = 'local' | 'signet';
export type ProviderKey = 'atlas' | 'signal';
export type Role = 'owner' | 'agent' | 'evaluator' | ProviderKey;
export type Phase = 'queued' | 'diagnosing' | 'discovering' | 'funding' | 'training' | 'settling' | 'completed' | 'rejected' | 'blocked' | 'failed';

export interface Policy {
  budget: number;
  targetRecall: number;
  minimumGain: number;
  accuracyTolerance: number;
  imbalanceDigit: number;
  seed: number;
}

export const defaultPolicy: Policy = { budget: 100, targetRecall: 8000, minimumGain: 1500, accuracyTolerance: 200, imbalanceDigit: 8, seed: 42 };

export interface TaurusPaymentTerms {
  op: 'pay';
  requestId: string;
  to: string;
  amountSats: string;
  feeSats: string;
}

export interface Metrics {
  accuracy: number;
  count: number;
  classes: { digit: number; support: number; correct: number; recall: number }[];
  confusion: number[][];
}

export interface Diagnosis {
  metrics: Metrics;
  weakestDigit: number;
  trainingCount: number;
  manifest: Record<string, { count: number; hash: string }>;
}

export interface Sample {
  id: number;
  label: number;
  pixels: number[];
}

type Comparison = { baseline: Metrics; candidate: Metrics };

export interface Evaluation {
  accepted: boolean;
  checks: { label: string; actual: number; required: number; unit: '%' | 'pp' | 'samples'; pass: boolean }[];
  acceptance: Comparison;
  finalTest: Comparison;
  samples: Sample[];
  examples: (Sample & { baseline: number; candidate: number })[];
}

export interface Quote {
  provider: ProviderKey;
  providerId: string;
  address: string;
  name: string;
  offer: string;
  price: number;
  targetCount: number;
  sampleCount: number;
  histogram: number[];
  datasetHash: `0x${string}`;
  hash: `0x${string}`;
  expiresAt: number;
  signature: string;
}

export interface Evidence {
  label: string;
  role: Role;
  status: 'local-success' | 'simulation-rejected' | 'prepared' | 'broadcast' | 'committed' | 'reverted' | 'checktx-rejected';
  gas?: number;
  feeSats?: number;
  hash?: string;
  explorer?: string;
  contract?: `0x${string}`;
  detail?: string;
}

export interface Run {
  id: string;
  mode: Mode;
  status: Phase;
  date: string;
  policy: Policy;
  policyHash: `0x${string}`;
  chainRunId: `0x${string}`;
  jobId?: `0x${string}`;
  datasetHash?: `0x${string}`;
  evaluationHash?: `0x${string}`;
  diagnosis?: Diagnosis;
  evaluation?: Evaluation;
  quotes: Quote[];
  selected?: ProviderKey;
  selection?: { type: 'llm' | 'rule-based'; summary: string };
  native?: {
    buyerPublicKey?: string;
    requestId?: string;
    requestStatus?: 'pending' | 'open' | 'closed';
    paymentHash?: string;
  };
  funds: { available: number; reserved: number; spent: number; returned: number; providerDelta?: number };
  activity: { time: string; actor: string; title: string; description: string }[];
  evidence: Evidence[];
  contracts?: { token: `0x${string}`; registry: `0x${string}`; escrow: `0x${string}` };
  error?: string;
}

export const terminal = new Set<Phase>(['completed', 'rejected', 'blocked', 'failed']);
