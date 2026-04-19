import type { Reporter, RunMeta } from './index.js';
import type { Finding } from '../engine/finding.js';

export const jsonReporter: Reporter = {
  format(findings: Finding[], meta: RunMeta) {
    const totalPer10k = findings.reduce((s, f) => s + f.savings.per10kCallsUsd, 0);
    const totalAnnual = findings.reduce((s, f) => s + f.savings.annualUsd, 0);
    const payload = {
      schemaVersion: '1',
      meta,
      totals: {
        findings: findings.length,
        per10kCallsUsd: Number(totalPer10k.toFixed(4)),
        annualUsd: Number(totalAnnual.toFixed(2)),
      },
      findings,
    };
    return JSON.stringify(payload, null, 2) + '\n';
  },
};
