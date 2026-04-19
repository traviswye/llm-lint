import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { runLint } from '../engine/runner.js';
import { defaultPricing } from '../engine/pricing.js';
import { defaultTokenUtil } from '../engine/tokens.js';
import { allRules } from '../rules/index.js';
import { textReporter } from '../report/text.js';
import type { Finding } from '../engine/finding.js';
import { VERSION } from '../version.js';

export type BenchmarkTarget = {
  label: string;
  repoUrl: string;
  pinnedSha: string | null;
  narrativeRole: 'upstream-no-orchestration' | 'fork-optimized';
};

export const DEFAULT_TARGETS: BenchmarkTarget[] = [
  {
    label: 'santifer/career-ops (upstream — Claude Code skill toolkit, no Node LLM orchestration)',
    repoUrl: 'https://github.com/santifer/career-ops.git',
    pinnedSha: null,
    narrativeRole: 'upstream-no-orchestration',
  },
  {
    label: 'traviswye/opt-career-ops @ 8684086e (fork — optimized, with pre-refactor Spanish preserved in batch/legacy/)',
    repoUrl: 'https://github.com/traviswye/opt-career-ops.git',
    pinnedSha: '8684086e6d5cb81b58a4b0a539478f7548f55706',
    narrativeRole: 'fork-optimized',
  },
];

export type TargetResult = {
  target: BenchmarkTarget;
  checkoutPath: string;
  resolvedSha: string;
  findings: Finding[];
  textReport: string;
  totals: { per10kCallsUsd: number; annualUsd: number };
};

export type BenchmarkResult = {
  version: string;
  startedAt: string;
  finishedAt: string;
  callsPerMonth: number;
  targets: TargetResult[];
};

function cacheRoot(): string {
  const base = process.env.LLM_LINT_CACHE ?? resolve(homedir(), '.cache', 'llm-lint');
  const dir = resolve(base, 'bench');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function gitClone(repoUrl: string, destDir: string): void {
  execFileSync('git', ['clone', '--quiet', repoUrl, destDir], { stdio: ['ignore', 'pipe', 'pipe'] });
}

function gitFetch(destDir: string): void {
  execFileSync('git', ['-C', destDir, 'fetch', '--quiet', '--all'], { stdio: ['ignore', 'pipe', 'pipe'] });
}

function gitCheckout(destDir: string, ref: string): string {
  execFileSync('git', ['-C', destDir, 'checkout', '--quiet', ref], { stdio: ['ignore', 'pipe', 'pipe'] });
  return execFileSync('git', ['-C', destDir, 'rev-parse', 'HEAD'], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
}

function slugFor(repoUrl: string): string {
  return repoUrl.replace(/^https?:\/\//, '').replace(/\.git$/, '').replace(/[^a-zA-Z0-9._-]/g, '_');
}

async function cloneOrUpdate(target: BenchmarkTarget): Promise<{ checkoutPath: string; resolvedSha: string }> {
  const destDir = resolve(cacheRoot(), slugFor(target.repoUrl));
  if (!existsSync(resolve(destDir, '.git'))) {
    gitClone(target.repoUrl, destDir);
  } else {
    gitFetch(destDir);
  }
  const ref = target.pinnedSha ?? 'origin/HEAD';
  const resolvedSha = gitCheckout(destDir, ref);
  return { checkoutPath: destDir, resolvedSha };
}

export async function runBenchmark(opts: {
  callsPerMonth: number;
  outHtmlPath: string;
  targets?: BenchmarkTarget[];
}): Promise<BenchmarkResult> {
  const targets = opts.targets ?? DEFAULT_TARGETS;
  const startedAt = new Date().toISOString();
  const results: TargetResult[] = [];

  for (const target of targets) {
    const { checkoutPath, resolvedSha } = await cloneOrUpdate(target);
    const findings = await runLint({
      root: checkoutPath,
      rules: allRules,
      callsPerMonth: opts.callsPerMonth,
      pricing: defaultPricing,
      tokens: defaultTokenUtil,
    });

    const per10k = findings.reduce((s, f) => s + f.savings.per10kCallsUsd, 0);
    const annual = findings.reduce((s, f) => s + f.savings.annualUsd, 0);

    const textReport = textReporter.format(findings, {
      tool: 'llm-lint',
      version: VERSION,
      root: checkoutPath,
      rules: allRules.map((r) => ({ id: r.id, name: r.name, severity: r.severity, description: r.description })),
      callsPerMonth: opts.callsPerMonth,
      startedAt,
      finishedAt: new Date().toISOString(),
    });

    results.push({
      target,
      checkoutPath,
      resolvedSha,
      findings,
      textReport,
      totals: { per10kCallsUsd: per10k, annualUsd: annual },
    });
  }

  const finishedAt = new Date().toISOString();
  const result: BenchmarkResult = {
    version: VERSION,
    startedAt,
    finishedAt,
    callsPerMonth: opts.callsPerMonth,
    targets: results,
  };

  mkdirSync(dirname(resolve(opts.outHtmlPath)), { recursive: true });
  writeFileSync(opts.outHtmlPath, renderHtml(result), 'utf8');

  return result;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function fmtUsd(n: number): string {
  if (n === 0) return '$0.00';
  if (Math.abs(n) < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

function narrativeFor(result: TargetResult): string {
  const role = result.target.narrativeRole;
  const n = result.findings.length;
  if (role === 'upstream-no-orchestration') {
    if (n === 0) return 'Zero findings — expected. This repo is a Claude Code skill toolkit: its Node scripts (<code>.mjs</code>) are deterministic tools that Claude Code invokes; the LLM orchestration happens inside Claude Code itself, not in Node code. llm-lint has nothing to analyze here because there are no <code>@anthropic-ai/sdk</code> imports and no <code>spawn(\'claude\', ...)</code> invocations in the repo. This is the "not applicable" case — useful as a calibration point.';
    return `Unexpected: this upstream repo should have nothing to analyze but llm-lint reported ${n} finding${n === 1 ? '' : 's'}. Either llm-lint has a false positive or upstream has grown a Node LLM orchestration layer since the rule was calibrated.`;
  }
  if (n === 0) return 'Zero findings — expected. The active pipeline code at this SHA uses the optimized post-refactor structure: prompt caching, model laddering, score-gated phases, and English prompts. llm-lint confirms the fork is clean at the commit Travis designated as the optimized baseline.';
  return `${n} finding${n === 1 ? '' : 's'}. All findings should be in <code>batch/legacy/</code> — the pre-refactor monolith preserved in-tree. The active pipeline (<code>full-customize.mjs</code>, <code>triage-lite.mjs</code>, <code>triage-batch.mjs</code>) should be clean.`;
}

function renderFinding(f: Finding): string {
  return `
    <tr>
      <td><code>${escapeHtml(f.location.file)}:${f.location.line}:${f.location.column}</code></td>
      <td><code>${escapeHtml(f.ruleId)}</code></td>
      <td>${escapeHtml(f.severity)}</td>
      <td>${escapeHtml(f.message)}</td>
      <td class="num">${fmtUsd(f.savings.per10kCallsUsd)}</td>
      <td class="num">${fmtUsd(f.savings.annualUsd)}</td>
    </tr>`;
}

function renderTargetSection(result: TargetResult): string {
  const rows = result.findings.length > 0
    ? result.findings.map(renderFinding).join('')
    : `<tr><td colspan="6" class="empty">no findings</td></tr>`;
  return `
  <section>
    <h2>${escapeHtml(result.target.label)}</h2>
    <p class="sha">SHA: <code>${escapeHtml(result.resolvedSha)}</code></p>
    <p class="narrative">${narrativeFor(result)}</p>
    <table>
      <thead><tr><th>Location</th><th>Rule</th><th>Severity</th><th>Message</th><th class="num">$/10k calls</th><th class="num">$/yr</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="totals"><strong>Total:</strong> ${fmtUsd(result.totals.per10kCallsUsd)} / 10k calls &nbsp;·&nbsp; ${fmtUsd(result.totals.annualUsd)} / yr</p>
  </section>`;
}

function renderHtml(r: BenchmarkResult): string {
  const sections = r.targets.map(renderTargetSection).join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>llm-lint benchmark · ${escapeHtml(r.version)}</title>
<style>
  body { font: 14px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 1100px; margin: 2em auto; padding: 0 1em; color: #222; }
  h1 { margin-bottom: 0.2em; }
  h2 { margin-top: 2em; border-bottom: 1px solid #ddd; padding-bottom: 0.3em; }
  .sha, .totals { color: #666; font-size: 0.9em; }
  .narrative { background: #f6f8fa; padding: 0.8em 1em; border-left: 3px solid #0969da; border-radius: 3px; }
  table { width: 100%; border-collapse: collapse; margin: 1em 0; font-size: 0.92em; }
  th, td { text-align: left; padding: 0.5em 0.7em; border-bottom: 1px solid #eee; vertical-align: top; }
  th { background: #fafbfc; font-weight: 600; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  td.empty { color: #888; text-align: center; padding: 1em; }
  code { background: #f6f8fa; padding: 0 0.25em; border-radius: 3px; font-size: 0.92em; }
  .meta { color: #888; font-size: 0.85em; }
</style>
</head>
<body>
<h1>llm-lint benchmark</h1>
<p class="meta">llm-lint ${escapeHtml(r.version)} &nbsp;·&nbsp; ${escapeHtml(r.startedAt)} → ${escapeHtml(r.finishedAt)} &nbsp;·&nbsp; ${r.callsPerMonth.toLocaleString()} calls/month assumption</p>
<p>Dual-target dogfood case study: what llm-lint finds in a repo with <strong>no Node-orchestrated LLM calls</strong> (upstream, calibration baseline) vs a <strong>fork with Node orchestration, already optimized, with pre-refactor code preserved in <code>batch/legacy/</code></strong> for reference.</p>
${sections}
<p class="meta">Raw rule set: ${allRules.map((r) => escapeHtml(r.id)).join(', ')}. Re-run with <code>npx llm-lint --benchmark</code>.</p>
</body>
</html>
`;
}
