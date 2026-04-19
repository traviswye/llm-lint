import fg from 'fast-glob';
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { parseSource } from '../parse/ts.js';
import type { Finding } from './finding.js';
import type { Pricing } from './pricing.js';
import type { Rule, RuleContext } from './rule.js';
import type { TokenUtil } from './tokens.js';

export type RunOptions = {
  root: string;
  rules: Rule[];
  callsPerMonth: number;
  pricing: Pricing;
  tokens: TokenUtil;
  include?: string[];
  exclude?: string[];
};

const DEFAULT_INCLUDE = ['**/*.{ts,tsx,js,jsx,mjs,cjs}'];
const DEFAULT_EXCLUDE = [
  '**/node_modules/**',
  '**/dist/**',
  '**/build/**',
  '**/*.d.ts',
  '**/.next/**',
  '**/coverage/**',
];

export async function runLint(opts: RunOptions): Promise<Finding[]> {
  const files = await fg(opts.include ?? DEFAULT_INCLUDE, {
    cwd: opts.root,
    ignore: opts.exclude ?? DEFAULT_EXCLUDE,
    absolute: true,
    dot: false,
  });

  const findings: Finding[] = [];
  for (const file of files) {
    let source: string;
    try { source = readFileSync(file, 'utf8'); } catch { continue; }

    let ast;
    try { ast = parseSource(source, file); } catch { continue; }

    const fileDir = dirname(file);
    const ctx: RuleContext = {
      filePath: file,
      relativePath: relative(opts.root, file).split('\\').join('/'),
      source,
      ast,
      readSibling: (rel) => {
        try { return readFileSync(resolve(fileDir, rel), 'utf8'); }
        catch { return null; }
      },
      callsPerMonth: opts.callsPerMonth,
      pricing: opts.pricing,
      tokens: opts.tokens,
    };

    for (const rule of opts.rules) {
      try {
        for (const f of rule.detect(ctx)) findings.push(f);
      } catch {
        // Rule errors must not crash the lint run.
      }
    }
  }
  return findings;
}
