import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSource } from '../../src/parse/ts.js';
import { LL101 } from '../../src/rules/LL101-missing-cache-control.js';
import { defaultPricing } from '../../src/engine/pricing.js';
import { defaultTokenUtil } from '../../src/engine/tokens.js';
import type { RuleContext } from '../../src/engine/rule.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX_ROOT = resolve(HERE, '../fixtures/LL101');

function runFixture(relPath: string) {
  const file = resolve(FIX_ROOT, relPath);
  const source = readFileSync(file, 'utf8');
  const ast = parseSource(source, file);
  const fileDir = dirname(file);
  const ctx: RuleContext = {
    filePath: file,
    relativePath: relPath.split('\\').join('/'),
    source,
    ast,
    readSibling: (rel) => {
      try { return readFileSync(resolve(fileDir, rel), 'utf8'); }
      catch { return null; }
    },
    callsPerMonth: 10_000,
    pricing: defaultPricing,
    tokens: defaultTokenUtil,
  };
  return LL101.detect(ctx);
}

describe('LL101 missing-cache-control', () => {
  it('fires on inline string system prompt over 1024 tokens with no cache_control', () => {
    const findings = runFixture('inline-over-threshold.ts');
    expect(findings).toHaveLength(1);
    const [f] = findings;
    expect(f!.ruleId).toBe('LL101');
    expect(f!.severity).toBe('warn');
    expect(f!.message).toMatch(/system prompt/i);
    expect(f!.savings.perCallUsd).toBeGreaterThan(0);
    expect(f!.savings.per10kCallsUsd).toBeGreaterThan(0);
    expect(f!.savings.annualUsd).toBeGreaterThan(0);
    expect(f!.savings.formula).toContain('claude-sonnet-4-6');
    expect(f!.savings.confidence).toBe('estimate');
  });

  it('does not fire when system prompt is under the 1024-token threshold', () => {
    const findings = runFixture('inline-under-threshold.ts');
    expect(findings).toHaveLength(0);
  });

  it('does not fire when cache_control is already set on the system block', () => {
    const findings = runFixture('inline-with-cache-control.ts');
    expect(findings).toHaveLength(0);
  });

  it('fires when system prompt is built via readFileSync + concat and exceeds the threshold', () => {
    const findings = runFixture('readfile-concat/entry.ts');
    expect(findings).toHaveLength(1);
    const [f] = findings;
    expect(f!.ruleId).toBe('LL101');
    expect(f!.message).toMatch(/system prompt/i);
    expect(f!.savings.perCallUsd).toBeGreaterThan(0);
  });

  it('does not fire when the dynamic portion of a template literal cannot be resolved and the resolved part is under threshold', () => {
    const findings = runFixture('dynamic-template.ts');
    expect(findings).toHaveLength(0);
  });

  it('does not fire on files that use a non-Anthropic SDK (provider gate)', () => {
    const findings = runFixture('non-anthropic-sdk.ts');
    expect(findings).toHaveLength(0);
  });

  it('fires on a tools block over 1024 tokens with no cache_control on any tool', () => {
    const findings = runFixture('tools-over-threshold.ts');
    expect(findings).toHaveLength(1);
    const [f] = findings;
    expect(f!.ruleId).toBe('LL101');
    expect(f!.message).toMatch(/tools block/i);
    expect(f!.notes ?? []).toContain('Tools token count estimated from source-range length; actual JSON token count may differ.');
  });

  it('surfaces per-10k and annual savings figures together', () => {
    const findings = runFixture('inline-over-threshold.ts');
    const [f] = findings;
    expect(f!.savings.per10kCallsUsd).toBeCloseTo(f!.savings.perCallUsd * 10_000, 6);
    expect(f!.savings.annualUsd).toBeCloseTo(f!.savings.perCallUsd * f!.savings.assumedCallsPerMonth * 12, 6);
  });
});
