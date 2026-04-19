import type { Finding, Severity } from '../engine/finding.js';
import type { Rule } from '../engine/rule.js';
import { textReporter } from './text.js';
import { jsonReporter } from './json.js';
import { sarifReporter } from './sarif.js';

export type RunMeta = {
  tool: string;
  version: string;
  root: string;
  rules: Pick<Rule, 'id' | 'name' | 'severity' | 'description'>[];
  callsPerMonth: number;
  startedAt: string;
  finishedAt: string;
};

export interface Reporter {
  format(findings: Finding[], meta: RunMeta): string;
}

export type ReportFormat = 'text' | 'json' | 'sarif';

export { textReporter, jsonReporter, sarifReporter };

export function selectReporter(format: ReportFormat): Reporter {
  switch (format) {
    case 'json': return jsonReporter;
    case 'sarif': return sarifReporter;
    case 'text': return textReporter;
  }
}

export function severityRank(sev: Severity): number {
  return sev === 'error' ? 2 : sev === 'warn' ? 1 : 0;
}

export function formatUsd(amount: number): string {
  if (amount === 0) return '$0.00';
  const abs = Math.abs(amount);
  if (abs < 0.01) return `$${amount.toFixed(4)}`;
  if (abs < 1) return `$${amount.toFixed(3)}`;
  return `$${amount.toFixed(2)}`;
}
