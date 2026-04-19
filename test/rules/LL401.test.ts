import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSource } from '../../src/parse/ts.js';
import { LL401 } from '../../src/rules/LL401-mixed-language-system-prompt.js';
import { defaultPricing } from '../../src/engine/pricing.js';
import { defaultTokenUtil } from '../../src/engine/tokens.js';
import type { RuleContext } from '../../src/engine/rule.js';
import { analyzeLanguage } from '../../src/engine/language-detect.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX_ROOT = resolve(HERE, '../fixtures/LL401');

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
  return LL401.detect(ctx);
}

describe('LL401 mixed-language-system-prompt · SDK', () => {
  it('fires on SDK system prompt that is clearly Spanish', () => {
    const findings = runFixture('sdk-spanish-system.ts');
    const systemHits = findings.filter((f) => f.message.startsWith('SDK system prompt'));
    expect(systemHits.length).toBeGreaterThanOrEqual(1);
    const [f] = systemHits;
    expect(f!.ruleId).toBe('LL401');
    expect(f!.severity).toBe('warn');
    expect(f!.savings.perCallUsd).toBeGreaterThan(0);
    expect(f!.savings.per10kCallsUsd).toBeCloseTo(f!.savings.perCallUsd * 10_000, 6);
    expect(f!.savings.formula).toContain('tokenizer overhead');
  });

  it('does not fire on SDK system prompt that is English', () => {
    const findings = runFixture('sdk-english-system.ts');
    const systemHits = findings.filter((f) => f.message.startsWith('SDK system prompt'));
    expect(systemHits).toHaveLength(0);
  });

  it('does not fire on English prompt containing accented loanwords', () => {
    const findings = runFixture('sdk-english-with-loanwords.ts');
    const systemHits = findings.filter((f) => f.message.startsWith('SDK system prompt'));
    expect(systemHits).toHaveLength(0);
  });

  it('does not fire on non-Anthropic SDK (provider gate)', () => {
    const findings = runFixture('non-anthropic.ts');
    expect(findings).toHaveLength(0);
  });
});

describe('LL401 · CLI subprocess', () => {
  it('fires on direct spawn("claude", [...]) with an inline Spanish positional prompt', () => {
    const findings = runFixture('cli-direct-spanish.mjs');
    const positionalHits = findings.filter((f) => f.message.includes('positional prompt'));
    expect(positionalHits.length).toBeGreaterThanOrEqual(1);
    const [f] = positionalHits;
    expect(f!.ruleId).toBe('LL401');
    expect(f!.savings.per10kCallsUsd).toBeGreaterThan(0);
  });

  it('does not fire on direct spawn("claude", [...]) with an English positional prompt', () => {
    const findings = runFixture('cli-direct-english.mjs');
    expect(findings).toHaveLength(0);
  });

  it('fires via runClaude() wrapper when a Spanish userPrompt is passed through it', () => {
    const findings = runFixture('cli-wrapper-spanish/runner.mjs');
    const positionalHits = findings.filter((f) => f.message.includes('positional prompt'));
    expect(positionalHits.length).toBeGreaterThanOrEqual(1);
    const [f] = positionalHits;
    expect(f!.notes?.some((n) => n.includes('via wrapper runClaude'))).toBe(true);
  });

  it('fires on --append-system-prompt-file contents when the file is Spanish', () => {
    const findings = runFixture('cli-system-prompt-file/runner.mjs');
    const fileHits = findings.filter((f) => f.message.includes('--system-prompt-file'));
    expect(fileHits.length).toBeGreaterThanOrEqual(1);
    const [f] = fileHits;
    expect(f!.ruleId).toBe('LL401');
    expect(f!.savings.perCallUsd).toBeGreaterThan(0);
  });

  it('does not fire when claude is invoked with no prompt content at all', () => {
    const findings = runFixture('cli-no-prompts.mjs');
    expect(findings).toHaveLength(0);
  });
});

describe('LL401 · language detection calibration', () => {
  it('classifies a long English prompt with loanwords as likely-english', () => {
    const text = 'You are a résumé analyst helping candidates tailor their CVs. Given a job description and a candidate résumé, produce structured JSON output with match score, required skills present and missing, and suggested revisions. Handle international names like José García, François Dubois, and Zürich without special-casing. Be calibrated and honest in scoring. Do not inflate numbers to please the user.';
    expect(analyzeLanguage(text).confidence).toBe('likely-english');
  });

  it('classifies a clearly Spanish short prompt as likely-non-english via stopword signal', () => {
    const text = 'Procesa esta oferta de empleo. Ejecuta el pipeline completo con evaluación A-F y generación del reporte final.';
    expect(analyzeLanguage(text).confidence).toBe('likely-non-english');
  });

  it('classifies very short text as insufficient-content', () => {
    expect(analyzeLanguage('hola').confidence).toBe('insufficient-content');
    expect(analyzeLanguage('').confidence).toBe('insufficient-content');
  });
});
