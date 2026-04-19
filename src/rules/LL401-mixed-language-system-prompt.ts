import type { TSESTree } from '@typescript-eslint/types';
import type { Finding } from '../engine/finding.js';
import { makeSavings } from '../engine/finding.js';
import type { ModelPricing } from '../engine/pricing.js';
import type { Rule, RuleContext } from '../engine/rule.js';
import { CHARS_PER_TOKEN } from '../engine/tokens.js';
import {
  buildConstIndex,
  classifyCliArgs,
  collectFunctionScopes,
  detectProviderSurface,
  findAnthropicSdkMessagesCreate,
  findCallSitesOf,
  findClaudeCliCalls,
  findCliWrapperFunctions,
  findProp,
  reconstructWrapperArgs,
  scopeAtOffset,
  tracePath,
  traceString,
  type CliArgClassification,
  type Node,
  type Trace,
} from '../engine/prompt-trace.js';
import { analyzeLanguage, THRESHOLDS, type LanguageSignal } from '../engine/language-detect.js';

const OVERHEAD_FRACTION = 0.20;

function tokensFromChars(chars: number): number {
  return Math.ceil(chars / CHARS_PER_TOKEN);
}

type PromptSite = {
  text: string;
  unresolved: boolean;
  role: 'system' | 'user-message' | 'cli-positional' | 'cli-system-prompt-file' | 'cli-system-prompt-inline';
  location: { line: number; column: number; endLine: number; endColumn: number };
  modelId: string;
  originNote?: string;
};

function locationOf(node: Node): PromptSite['location'] {
  return {
    line: node.loc.start.line,
    column: node.loc.start.column + 1,
    endLine: node.loc.end.line,
    endColumn: node.loc.end.column + 1,
  };
}

function readStringProp(obj: TSESTree.ObjectExpression, name: string, consts: Map<string, Node>, ctx: RuleContext): string | null {
  const p = findProp(obj, name);
  if (!p) return null;
  const t = traceString(p.value as Node, ctx, consts);
  return t.unresolved ? null : t.text;
}

function collectSdkSites(ctx: RuleContext, consts: Map<string, Node>): PromptSite[] {
  const sites: PromptSite[] = [];
  for (const call of findAnthropicSdkMessagesCreate(ctx.ast)) {
    const options = call.arguments[0];
    if (!options || options.type !== 'ObjectExpression') continue;
    const modelId = readStringProp(options, 'model', consts, ctx) ?? 'claude-sonnet-4-6';

    const systemProp = findProp(options, 'system');
    if (systemProp) {
      if (systemProp.value.type === 'ArrayExpression') {
        for (const el of systemProp.value.elements) {
          if (!el || el.type !== 'ObjectExpression') continue;
          const textProp = findProp(el, 'text');
          if (!textProp) continue;
          const trace = traceString(textProp.value as Node, ctx, consts);
          sites.push({ text: trace.text, unresolved: trace.unresolved, role: 'system', location: locationOf(textProp as unknown as Node), modelId });
        }
      } else {
        const trace = traceString(systemProp.value as Node, ctx, consts);
        sites.push({ text: trace.text, unresolved: trace.unresolved, role: 'system', location: locationOf(systemProp as unknown as Node), modelId });
      }
    }

    const messagesProp = findProp(options, 'messages');
    if (messagesProp && messagesProp.value.type === 'ArrayExpression') {
      for (const el of messagesProp.value.elements) {
        if (!el || el.type !== 'ObjectExpression') continue;
        const contentProp = findProp(el, 'content');
        if (!contentProp) continue;
        const trace = traceString(contentProp.value as Node, ctx, consts);
        sites.push({ text: trace.text, unresolved: trace.unresolved, role: 'user-message', location: locationOf(contentProp as unknown as Node), modelId });
      }
    }
  }
  return sites;
}

function siteFromCliClassification(args: {
  c: CliArgClassification;
  ctx: RuleContext;
  consts: Map<string, Node>;
  modelId: string;
  originNote?: string;
}): PromptSite | null {
  const { c, ctx, consts, modelId, originNote } = args;
  let trace: Trace;
  let role: PromptSite['role'];

  if (c.kind === 'positional') {
    trace = traceString(c.node, ctx, consts);
    role = 'cli-positional';
  } else if (c.kind === 'system-prompt-inline') {
    trace = traceString(c.node, ctx, consts);
    role = 'cli-system-prompt-inline';
  } else if (c.kind === 'system-prompt-file') {
    const pathTrace = tracePath(c.node, consts);
    if (pathTrace.unresolved) return { text: '', unresolved: true, role: 'cli-system-prompt-file', location: locationOf(c.node), modelId, ...(originNote ? { originNote } : {}) };
    const content = ctx.readSibling(pathTrace.text);
    if (content === null) return { text: '', unresolved: true, role: 'cli-system-prompt-file', location: locationOf(c.node), modelId, ...(originNote ? { originNote } : {}) };
    trace = { text: content, unresolved: false };
    role = 'cli-system-prompt-file';
  } else {
    return null;
  }

  return {
    text: trace.text,
    unresolved: trace.unresolved,
    role,
    location: locationOf(c.node),
    modelId,
    ...(originNote ? { originNote } : {}),
  };
}

function collectCliSites(ctx: RuleContext, consts: Map<string, Node>): PromptSite[] {
  const sites: PromptSite[] = [];
  const wrapperCallSites = new Set<number>();
  const scopes = collectFunctionScopes(ctx.ast, consts);

  const wrappers = findCliWrapperFunctions(ctx.ast);
  const wrapperNames = new Set(wrappers.map((w) => w.name));

  for (const wrapper of wrappers) {
    const paramNames: string[] = [];
    for (const p of wrapper.fn.params) {
      if (p.type === 'Identifier') paramNames.push(p.name);
      else paramNames.push(`__unnamed_${paramNames.length}`);
    }

    let reconstructed: Node[] = [];
    let wrapperSpawnCall: TSESTree.CallExpression | null = null;
    for (const cliCall of findClaudeCliCalls(ctx.ast)) {
      if (!cliCall.argsArrayNode) continue;
      wrapperSpawnCall = cliCall.call;
      if (cliCall.argsArrayNode.type === 'ArrayExpression') {
        reconstructed = (cliCall.argsArrayNode.elements.filter((e) => e !== null && e.type !== 'SpreadElement') as TSESTree.Expression[]).map((n) => n as Node);
      } else if (cliCall.argsArrayNode.type === 'Identifier') {
        reconstructed = reconstructWrapperArgs(wrapper.fn, cliCall.argsArrayNode.name);
      }
      if (reconstructed.length > 0) break;
    }

    const argsClassified = classifyCliArgSequenceExternal(reconstructed);
    const paramRoleByIndex = new Map<number, PromptSite['role']>();
    for (const c of argsClassified) {
      if (c.node.type !== 'Identifier') continue;
      const name = (c.node as TSESTree.Identifier).name;
      const idx = paramNames.indexOf(name);
      if (idx < 0) continue;
      if (c.kind === 'positional') paramRoleByIndex.set(idx, 'cli-positional');
      else if (c.kind === 'system-prompt-file') paramRoleByIndex.set(idx, 'cli-system-prompt-file');
      else if (c.kind === 'system-prompt-inline') paramRoleByIndex.set(idx, 'cli-system-prompt-inline');
    }

    if (paramRoleByIndex.size === 0) continue;

    const callSites = findCallSitesOf(ctx.ast, wrapper.name);
    for (const call of callSites) {
      wrapperCallSites.add(call.range[0]);
      const localConsts = scopeAtOffset(scopes, call.range[0], consts);
      for (const [paramIdx, role] of paramRoleByIndex) {
        const arg = call.arguments[paramIdx];
        if (!arg) continue;
        if (role === 'cli-system-prompt-file') {
          const pathTrace = tracePath(arg as Node, localConsts);
          if (pathTrace.unresolved) {
            sites.push({ text: '', unresolved: true, role, location: locationOf(arg as Node), modelId: 'claude-sonnet-4-6', originNote: `file path passed to wrapper ${wrapper.name} not statically resolvable` });
            continue;
          }
          const content = ctx.readSibling(pathTrace.text);
          if (content === null) {
            sites.push({ text: '', unresolved: true, role, location: locationOf(arg as Node), modelId: 'claude-sonnet-4-6', originNote: `could not read prompt file '${pathTrace.text}'` });
            continue;
          }
          sites.push({ text: content, unresolved: false, role, location: locationOf(arg as Node), modelId: 'claude-sonnet-4-6', originNote: `via wrapper ${wrapper.name}() → file '${pathTrace.text}'` });
        } else {
          const trace = traceString(arg as Node, ctx, localConsts);
          sites.push({ text: trace.text, unresolved: trace.unresolved, role, location: locationOf(arg as Node), modelId: 'claude-sonnet-4-6', originNote: `via wrapper ${wrapper.name}()` });
        }
      }
    }
    void wrapperSpawnCall;
  }

  for (const { call, argsArrayNode } of findClaudeCliCalls(ctx.ast)) {
    if (!argsArrayNode) continue;
    if (argsArrayNode.type !== 'ArrayExpression') continue;
    const containingWrapper = wrappers.find((w) => call.range[0] >= w.fn.range[0] && call.range[1] <= w.fn.range[1]);
    if (containingWrapper) continue;
    const classified = classifyCliArgs(argsArrayNode);
    for (const c of classified) {
      const s = siteFromCliClassification({ c, ctx, consts, modelId: 'claude-sonnet-4-6' });
      if (s) sites.push(s);
    }
  }

  void wrapperNames;
  const seen = new Set<string>();
  const dedup: PromptSite[] = [];
  for (const s of sites) {
    const key = `${s.role}:${s.location.line}:${s.location.column}`;
    if (seen.has(key)) continue;
    seen.add(key);
    dedup.push(s);
  }
  return dedup;
}

function classifyCliArgSequenceExternal(nodes: Node[]): CliArgClassification[] {
  const synthetic: Node = {
    type: 'ArrayExpression',
    elements: nodes as unknown as TSESTree.ArrayExpression['elements'],
    loc: { start: { line: 0, column: 0 }, end: { line: 0, column: 0 } },
    range: [0, 0],
  } as unknown as Node;
  return classifyCliArgs(synthetic);
}

function buildFinding(args: {
  ctx: RuleContext;
  site: PromptSite;
  signal: LanguageSignal;
  pricing: ModelPricing;
}): Finding {
  const { ctx, site, signal, pricing } = args;
  const tokens = tokensFromChars(site.text.length);
  const perCallUsd = (tokens * OVERHEAD_FRACTION * pricing.inputPerMTok) / 1_000_000;

  const formula =
    `${tokens} tok × ${Math.round(OVERHEAD_FRACTION * 100)}% tokenizer overhead × $${pricing.inputPerMTok.toFixed(2)}/Mtok input (model: ${site.modelId})`;

  const notes: string[] = [];
  notes.push(
    `language signal: ${signal.accentedChars} accented chars (${(signal.accentedRatio * 100).toFixed(2)}%), ${signal.nonEnglishStopwordHits} non-English stopwords out of ${signal.words} words (${(signal.nonEnglishStopwordRatio * 100).toFixed(1)}%)`,
  );
  if (site.originNote) notes.push(site.originNote);
  if (site.unresolved) notes.push('partial trace: some parts of the prompt were not statically resolvable — token count is a lower bound.');

  const roleLabel = {
    'system': 'SDK system prompt',
    'user-message': 'SDK message content',
    'cli-positional': 'Claude Code CLI positional prompt',
    'cli-system-prompt-file': 'Claude Code CLI --system-prompt-file contents',
    'cli-system-prompt-inline': 'Claude Code CLI --system-prompt inline argument',
  }[site.role];

  return {
    ruleId: 'LL401',
    ruleName: 'mixed-language-system-prompt',
    severity: 'warn',
    message: `${roleLabel} appears to be non-English (~${tokens} tokens). Anthropic tokenizers over-tokenize non-English text by ~15–25% compared to English.`,
    location: {
      file: ctx.relativePath,
      line: site.location.line,
      column: site.location.column,
      endLine: site.location.endLine,
      endColumn: site.location.endColumn,
    },
    savings: makeSavings({
      perCallUsd,
      callsPerMonth: ctx.callsPerMonth,
      formula,
      confidence: 'estimate',
    }),
    notes,
  };
}

export const LL401: Rule = {
  id: 'LL401',
  name: 'mixed-language-system-prompt',
  severity: 'warn',
  description: 'Non-English text in a prompt position sent to an English-tuned tokenizer. Anthropic tokenizers over-tokenize non-English text by ~15–25% — every call pays that overhead on the affected content.',
  savingsBasis: '15–25% of affected input-token cost per call (tokenizer overhead for non-English text relative to English equivalents).',
  enabledByDefault: true,
  detect(ctx) {
    const surface = detectProviderSurface(ctx.ast);
    if (surface === 'none') return [];

    const consts = buildConstIndex(ctx.ast);
    const sites: PromptSite[] = [];

    if (surface === 'sdk' || surface === 'both') sites.push(...collectSdkSites(ctx, consts));
    if (surface === 'cli' || surface === 'both') sites.push(...collectCliSites(ctx, consts));

    const findings: Finding[] = [];
    for (const site of sites) {
      if (!site.text || site.text.length < 40) continue;
      const signal = analyzeLanguage(site.text);
      if (signal.confidence !== 'likely-non-english') continue;
      const pricing = ctx.pricing.resolve(site.modelId);
      findings.push(buildFinding({ ctx, site, signal, pricing }));
    }
    return findings;
  },
};

export const _internal = { THRESHOLDS };
