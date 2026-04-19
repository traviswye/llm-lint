import type { TSESTree } from '@typescript-eslint/types';
import type { Finding, Severity } from './finding.js';
import type { Pricing } from './pricing.js';
import type { TokenUtil } from './tokens.js';

export type RuleContext = {
  filePath: string;
  relativePath: string;
  source: string;
  ast: TSESTree.Program;
  readSibling: (relPath: string) => string | null;
  callsPerMonth: number;
  pricing: Pricing;
  tokens: TokenUtil;
};

export interface Rule {
  id: string;
  name: string;
  severity: Severity;
  description: string;
  savingsBasis: string;
  enabledByDefault: boolean;
  detect(ctx: RuleContext): Finding[];
}
