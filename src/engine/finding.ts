export type Severity = 'error' | 'warn' | 'info';

export type Location = {
  file: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
};

export type SavingsEstimate = {
  perCallUsd: number;
  per10kCallsUsd: number;
  annualUsd: number;
  assumedCallsPerMonth: number;
  formula: string;
  confidence: 'estimate' | 'measured';
};

export type Finding = {
  ruleId: string;
  ruleName: string;
  severity: Severity;
  message: string;
  location: Location;
  savings: SavingsEstimate;
  notes?: string[];
};

export function makeSavings(args: {
  perCallUsd: number;
  callsPerMonth: number;
  formula: string;
  confidence?: 'estimate' | 'measured';
}): SavingsEstimate {
  const { perCallUsd, callsPerMonth, formula } = args;
  return {
    perCallUsd,
    per10kCallsUsd: perCallUsd * 10_000,
    annualUsd: perCallUsd * callsPerMonth * 12,
    assumedCallsPerMonth: callsPerMonth,
    formula,
    confidence: args.confidence ?? 'estimate',
  };
}
