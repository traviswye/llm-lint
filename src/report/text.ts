import type { Finding } from '../engine/finding.js';
import { formatUsd, type Reporter, type RunMeta } from './index.js';

function sevLabel(sev: Finding['severity']): string {
  return sev === 'error' ? 'error' : sev === 'warn' ? 'warn ' : 'info ';
}

export const textReporter: Reporter = {
  format(findings, meta) {
    if (findings.length === 0) {
      return `llm-lint ${meta.version} · no findings · ${meta.rules.length} rules run\n`;
    }

    const byFile = new Map<string, Finding[]>();
    for (const f of findings) {
      const list = byFile.get(f.location.file) ?? [];
      list.push(f);
      byFile.set(f.location.file, list);
    }

    const out: string[] = [];
    out.push(`llm-lint ${meta.version} · ${findings.length} finding${findings.length === 1 ? '' : 's'}`);
    out.push('');

    let totalPer10k = 0;
    let totalAnnual = 0;

    for (const [file, list] of byFile) {
      out.push(file);
      for (const f of list) {
        const loc = `${f.location.line}:${f.location.column}`;
        out.push(`  ${sevLabel(f.severity)}  ${f.ruleId}  ${f.message}  [${loc}]`);
        out.push(`         savings: ${formatUsd(f.savings.per10kCallsUsd)}/10k calls  ·  ${formatUsd(f.savings.annualUsd)}/yr @ ${f.savings.assumedCallsPerMonth.toLocaleString()} calls/mo`);
        out.push(`         formula: ${f.savings.formula}`);
        if (f.savings.confidence === 'estimate') {
          out.push(`         confidence: estimate (token counts ±20%)`);
        }
        if (f.notes && f.notes.length > 0) {
          for (const n of f.notes) out.push(`         note: ${n}`);
        }
      }
      out.push('');
      for (const f of list) {
        totalPer10k += f.savings.per10kCallsUsd;
        totalAnnual += f.savings.annualUsd;
      }
    }

    out.push(`Total estimated waste: ${formatUsd(totalPer10k)}/10k calls  ·  ${formatUsd(totalAnnual)}/yr @ ${meta.callsPerMonth.toLocaleString()} calls/mo`);
    out.push('');
    return out.join('\n');
  },
};
