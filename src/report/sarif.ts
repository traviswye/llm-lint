import type { Reporter, RunMeta } from './index.js';
import type { Finding, Severity } from '../engine/finding.js';

function sarifLevel(sev: Severity): 'error' | 'warning' | 'note' {
  return sev === 'error' ? 'error' : sev === 'warn' ? 'warning' : 'note';
}

export const sarifReporter: Reporter = {
  format(findings: Finding[], meta: RunMeta) {
    const rules = meta.rules.map((r) => ({
      id: r.id,
      name: r.name,
      shortDescription: { text: r.name },
      fullDescription: { text: r.description },
      defaultConfiguration: { level: sarifLevel(r.severity) },
      helpUri: `https://github.com/traviswye/llm-lint/blob/main/docs/rules/${r.id}.md`,
    }));

    const results = findings.map((f) => ({
      ruleId: f.ruleId,
      level: sarifLevel(f.severity),
      message: {
        text: `${f.message} — est. savings ${f.savings.per10kCallsUsd.toFixed(2)}/10k calls (${f.savings.annualUsd.toFixed(2)}/yr @ ${f.savings.assumedCallsPerMonth} calls/mo)`,
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: f.location.file },
            region: {
              startLine: f.location.line,
              startColumn: f.location.column,
              ...(f.location.endLine !== undefined ? { endLine: f.location.endLine } : {}),
              ...(f.location.endColumn !== undefined ? { endColumn: f.location.endColumn } : {}),
            },
          },
        },
      ],
      properties: {
        perCallUsd: f.savings.perCallUsd,
        per10kCallsUsd: f.savings.per10kCallsUsd,
        annualUsd: f.savings.annualUsd,
        assumedCallsPerMonth: f.savings.assumedCallsPerMonth,
        formula: f.savings.formula,
        confidence: f.savings.confidence,
        ...(f.notes ? { notes: f.notes } : {}),
      },
    }));

    const sarif = {
      $schema: 'https://docs.oasis-open.org/sarif/sarif/v2.1.0/errata01/os/schemas/sarif-schema-2.1.0.json',
      version: '2.1.0',
      runs: [
        {
          tool: {
            driver: {
              name: meta.tool,
              version: meta.version,
              informationUri: 'https://github.com/traviswye/llm-lint',
              rules,
            },
          },
          invocations: [
            {
              startTimeUtc: meta.startedAt,
              endTimeUtc: meta.finishedAt,
              executionSuccessful: true,
            },
          ],
          results,
        },
      ],
    };
    return JSON.stringify(sarif, null, 2) + '\n';
  },
};
