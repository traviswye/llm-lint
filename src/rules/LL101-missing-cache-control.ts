import type { TSESTree } from '@typescript-eslint/types';
import type { Finding } from '../engine/finding.js';
import { makeSavings } from '../engine/finding.js';
import type { ModelPricing } from '../engine/pricing.js';
import type { Rule, RuleContext } from '../engine/rule.js';
import { CHARS_PER_TOKEN } from '../engine/tokens.js';
import {
  buildConstIndex,
  findAnthropicSdkMessagesCreate,
  findProp,
  importsAnthropicSdk,
  propName,
  traceString,
  type Node,
} from '../engine/prompt-trace.js';

const THRESHOLD_TOKENS = 1024;
const CACHE_HIT_RATE = 0.9;

function tokensFromChars(chars: number): number {
  return Math.ceil(chars / CHARS_PER_TOKEN);
}

type BlockAnalysis = {
  tokens: number;
  chars: number;
  hasCacheControl: boolean;
  unresolved: boolean;
  unresolvedReason?: string;
};

function objectHasCacheControl(obj: TSESTree.ObjectExpression): boolean {
  for (const p of obj.properties) {
    if (p.type === 'Property' && propName(p) === 'cache_control') return true;
  }
  return false;
}

function analyzeSystem(value: Node, ctx: RuleContext, consts: Map<string, Node>): BlockAnalysis {
  if (value.type === 'ArrayExpression') {
    let totalChars = 0;
    let hasCC = false;
    let unresolved = false;
    let reason: string | undefined;
    for (const el of value.elements) {
      if (!el || el.type !== 'ObjectExpression') {
        unresolved = true; reason = 'non-object element in system block array';
        continue;
      }
      if (objectHasCacheControl(el)) hasCC = true;
      const textProp = findProp(el, 'text');
      if (textProp) {
        const t = traceString(textProp.value as Node, ctx, consts);
        totalChars += t.text.length;
        if (t.unresolved) { unresolved = true; reason = reason ?? t.reason; }
      }
    }
    return {
      chars: totalChars,
      tokens: tokensFromChars(totalChars),
      hasCacheControl: hasCC,
      unresolved,
      unresolvedReason: reason,
    };
  }
  const t = traceString(value, ctx, consts);
  return {
    chars: t.text.length,
    tokens: ctx.tokens.estimateCount(t.text),
    hasCacheControl: false,
    unresolved: t.unresolved,
    unresolvedReason: t.reason,
  };
}

function analyzeTools(arr: TSESTree.ArrayExpression, _ctx: RuleContext): BlockAnalysis {
  let hasCC = false;
  let minStart = Infinity;
  let maxEnd = -Infinity;
  for (const el of arr.elements) {
    if (el && el.type === 'ObjectExpression' && objectHasCacheControl(el)) hasCC = true;
    if (el) {
      minStart = Math.min(minStart, el.range[0]);
      maxEnd = Math.max(maxEnd, el.range[1]);
    }
  }
  const sourceLen = maxEnd > minStart ? maxEnd - minStart : 0;
  return {
    chars: sourceLen,
    tokens: tokensFromChars(sourceLen),
    hasCacheControl: hasCC,
    unresolved: false,
  };
}

function readStringProp(obj: TSESTree.ObjectExpression, name: string, consts: Map<string, Node>, ctx: RuleContext): string | null {
  const p = findProp(obj, name);
  if (!p) return null;
  const t = traceString(p.value as Node, ctx, consts);
  return t.unresolved ? null : t.text;
}

function buildFinding(args: {
  ctx: RuleContext;
  target: TSESTree.Property;
  kind: 'system' | 'tools';
  analysis: BlockAnalysis;
  pricing: ModelPricing;
  modelId: string;
}): Finding {
  const { ctx, target, kind, analysis, pricing, modelId } = args;
  const savedPerMTok = pricing.inputPerMTok - pricing.cachedInputReadPerMTok;
  const perCallUsd = (analysis.tokens * savedPerMTok * CACHE_HIT_RATE) / 1_000_000;
  const formula =
    `${analysis.tokens} tok × ($${pricing.inputPerMTok.toFixed(2)} - $${pricing.cachedInputReadPerMTok.toFixed(2)})/Mtok × ${Math.round(CACHE_HIT_RATE * 100)}% hit rate (model: ${modelId})`;

  const notes: string[] = [];
  if (kind === 'tools') notes.push('Tools token count estimated from source-range length; actual JSON token count may differ.');
  if (analysis.unresolved) notes.push(`partial trace: ${analysis.unresolvedReason ?? 'some parts of the prompt could not be resolved statically'} — token count is a lower bound.`);

  return {
    ruleId: 'LL101',
    ruleName: 'missing-cache-control',
    severity: 'warn',
    message:
      kind === 'system'
        ? `system prompt is ~${analysis.tokens} tokens but has no cache_control marker — every call pays full input cost.`
        : `tools block is ~${analysis.tokens} tokens but no tool carries a cache_control marker — every call pays full input cost for the tool definitions.`,
    location: {
      file: ctx.relativePath,
      line: target.loc.start.line,
      column: target.loc.start.column + 1,
      endLine: target.loc.end.line,
      endColumn: target.loc.end.column + 1,
    },
    savings: makeSavings({
      perCallUsd,
      callsPerMonth: ctx.callsPerMonth,
      formula,
      confidence: 'estimate',
    }),
    ...(notes.length > 0 ? { notes } : {}),
  };
}

export const LL101: Rule = {
  id: 'LL101',
  name: 'missing-cache-control',
  severity: 'warn',
  description: 'System prompt or tools block is ≥1024 tokens without a cache_control marker — prompt caching is inactive, paying full input cost on every call. SDK-only: does not apply to Claude Code CLI subprocess usage (Claude Code handles its own prompt caching internally).',
  savingsBasis: 'Up to 90% of input-token cost on the cacheable block, per call, within the 5-minute TTL.',
  enabledByDefault: true,
  detect(ctx) {
    const findings: Finding[] = [];
    if (!importsAnthropicSdk(ctx.ast)) return findings;
    const consts = buildConstIndex(ctx.ast);

    for (const call of findAnthropicSdkMessagesCreate(ctx.ast)) {
      const options = call.arguments[0];
      if (!options || options.type !== 'ObjectExpression') continue;

      const modelId = readStringProp(options, 'model', consts, ctx) ?? 'claude-sonnet-4-6';
      const pricing = ctx.pricing.resolve(modelId);

      const systemProp = findProp(options, 'system');
      if (systemProp) {
        const a = analyzeSystem(systemProp.value as Node, ctx, consts);
        if (a.tokens >= THRESHOLD_TOKENS && !a.hasCacheControl) {
          findings.push(buildFinding({ ctx, target: systemProp, kind: 'system', analysis: a, pricing, modelId }));
        }
      }

      const toolsProp = findProp(options, 'tools');
      if (toolsProp && toolsProp.value.type === 'ArrayExpression') {
        const a = analyzeTools(toolsProp.value, ctx);
        if (a.tokens >= THRESHOLD_TOKENS && !a.hasCacheControl) {
          findings.push(buildFinding({ ctx, target: toolsProp, kind: 'tools', analysis: a, pricing, modelId }));
        }
      }
    }
    return findings;
  },
};
