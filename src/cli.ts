#!/usr/bin/env node
import { Command, Option } from 'commander';
import { resolve } from 'node:path';
import { runLint } from './engine/runner.js';
import { defaultPricing } from './engine/pricing.js';
import { defaultTokenUtil } from './engine/tokens.js';
import { allRules } from './rules/index.js';
import { selectReporter, severityRank, type ReportFormat } from './report/index.js';
import type { Severity } from './engine/finding.js';
import { VERSION } from './version.js';

type CliOptions = {
  format: ReportFormat;
  failOn: Severity;
  config?: string;
  callsPerMonth: string;
  benchmark?: boolean;
};

const program = new Command();

program
  .name('llm-lint')
  .description('Static analysis for LLM API call sites — finds the token waste your prompts are leaving on the table.')
  .version(VERSION, '-v, --version', 'print version and exit')
  .argument('[path]', 'path to lint', '.')
  .addOption(new Option('-f, --format <format>', 'output format').choices(['text', 'json', 'sarif']).default('text'))
  .addOption(new Option('--fail-on <severity>', 'exit 1 when findings at or above this severity exist').choices(['error', 'warn', 'info']).default('error'))
  .option('-c, --config <path>', 'path to config file (not yet supported)')
  .option('--calls-per-month <n>', 'volume assumption for annualized savings', '10000')
  .option('--benchmark', 'run against the pinned opt-career-ops benchmark commit')
  .action(async (path: string, options: CliOptions) => {
    const callsPerMonth = Number.parseInt(options.callsPerMonth, 10);
    if (!Number.isFinite(callsPerMonth) || callsPerMonth <= 0) {
      console.error(`llm-lint: --calls-per-month must be a positive integer (got '${options.callsPerMonth}')`);
      process.exit(2);
    }

    if (options.benchmark) {
      const { runBenchmark } = await import('./benchmark/run.js');
      const outPath = resolve(process.cwd(), 'llm-lint-benchmark.html');
      process.stdout.write(`llm-lint: cloning/updating benchmark targets (may take a moment)...\n`);
      const result = await runBenchmark({ callsPerMonth, outHtmlPath: outPath });
      for (const t of result.targets) {
        process.stdout.write(`\n=== ${t.target.label} ===\n`);
        process.stdout.write(`SHA: ${t.resolvedSha}\n`);
        process.stdout.write(t.textReport);
      }
      process.stdout.write(`\nHTML report written to: ${outPath}\n`);
      process.exit(0);
      return;
    }

    const root = resolve(process.cwd(), path);
    const startedAt = new Date().toISOString();
    const findings = await runLint({
      root,
      rules: allRules,
      callsPerMonth,
      pricing: defaultPricing,
      tokens: defaultTokenUtil,
    });
    const finishedAt = new Date().toISOString();

    const reporter = selectReporter(options.format);
    const output = reporter.format(findings, {
      tool: 'llm-lint',
      version: VERSION,
      root,
      rules: allRules.map((r) => ({ id: r.id, name: r.name, severity: r.severity, description: r.description })),
      callsPerMonth,
      startedAt,
      finishedAt,
    });
    process.stdout.write(output);

    const threshold = severityRank(options.failOn);
    const shouldFail = findings.some((f) => severityRank(f.severity) >= threshold);
    process.exit(shouldFail ? 1 : 0);
  });

program.parseAsync(process.argv).catch((err) => {
  console.error('llm-lint: unexpected error');
  console.error(err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(2);
});
