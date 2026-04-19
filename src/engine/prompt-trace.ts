import type { TSESTree } from '@typescript-eslint/types';
import type { RuleContext } from './rule.js';

export type Node = TSESTree.Node;

export type Trace = { text: string; unresolved: boolean; reason?: string };

export function ok(text: string): Trace { return { text, unresolved: false }; }
export function nope(reason: string): Trace { return { text: '', unresolved: true, reason }; }

export type ProviderSurface = 'sdk' | 'cli' | 'both' | 'none';

const CLI_SUBPROCESS_FN_NAMES = new Set(['spawn', 'spawnSync', 'exec', 'execFile', 'execFileSync', 'execSync']);

export function buildConstIndex(ast: TSESTree.Program): Map<string, Node> {
  const map = new Map<string, Node>();
  for (const stmt of ast.body) {
    if (stmt.type === 'VariableDeclaration') {
      for (const d of stmt.declarations) {
        if (d.id.type === 'Identifier' && d.init) map.set(d.id.name, d.init);
      }
    }
  }
  return map;
}

export function importsAnthropicSdk(ast: TSESTree.Program): boolean {
  for (const stmt of ast.body) {
    if (stmt.type === 'ImportDeclaration' && typeof stmt.source.value === 'string') {
      const s = stmt.source.value;
      if (s === '@anthropic-ai/sdk' || s.startsWith('@anthropic-ai/sdk/')) return true;
    }
    if (stmt.type === 'VariableDeclaration') {
      for (const d of stmt.declarations) {
        if (d.init && d.init.type === 'CallExpression' && d.init.callee.type === 'Identifier' && d.init.callee.name === 'require') {
          const a = d.init.arguments[0];
          if (a && a.type === 'Literal' && typeof a.value === 'string' && a.value.startsWith('@anthropic-ai/sdk')) return true;
        }
      }
    }
  }
  return false;
}

export function propName(p: TSESTree.Property): string | null {
  if (p.key.type === 'Identifier') return p.key.name;
  if (p.key.type === 'Literal' && typeof p.key.value === 'string') return p.key.value;
  return null;
}

export function findProp(obj: TSESTree.ObjectExpression, name: string): TSESTree.Property | null {
  for (const p of obj.properties) {
    if (p.type === 'Property' && propName(p) === name) return p;
  }
  return null;
}

function isClaudeStringArg(node: Node): boolean {
  if (node.type === 'Literal' && node.value === 'claude') return true;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0 && node.quasis.length === 1) {
    return node.quasis[0]!.value.cooked === 'claude';
  }
  return false;
}

export function tracePath(node: Node, consts: Map<string, Node>, depth = 0): Trace {
  if (depth > 6) return nope('path trace depth exceeded');
  if (node.type === 'Literal' && typeof node.value === 'string') return ok(node.value);
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return ok(node.quasis.map((q) => q.value.cooked).join(''));
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const l = tracePath(node.left as Node, consts, depth + 1);
    if (l.unresolved) return l;
    const r = tracePath(node.right, consts, depth + 1);
    if (r.unresolved) return r;
    return ok(l.text + r.text);
  }
  if (node.type === 'CallExpression') {
    const callee = node.callee;
    let isPathJoin = false;
    if (callee.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' && callee.object.name === 'path' &&
        callee.property.type === 'Identifier' && (callee.property.name === 'join' || callee.property.name === 'resolve')) {
      isPathJoin = true;
    } else if (callee.type === 'Identifier' && (callee.name === 'join' || callee.name === 'resolve')) {
      isPathJoin = true;
    }
    if (isPathJoin) {
      const parts: string[] = [];
      for (const a of node.arguments) {
        if (a.type === 'Identifier' && (a.name === '__dirname' || a.name === '__filename')) continue;
        const t = tracePath(a as Node, consts, depth + 1);
        if (t.unresolved) return t;
        parts.push(t.text);
      }
      return ok(parts.join('/'));
    }
  }
  if (node.type === 'Identifier') {
    const bound = consts.get(node.name);
    if (bound) return tracePath(bound, consts, depth + 1);
    return nope(`path identifier '${node.name}' not locally bound`);
  }
  return nope(`unsupported path expression '${node.type}'`);
}

function isReadFileSyncCall(node: TSESTree.CallExpression): boolean {
  const callee = node.callee;
  if (callee.type === 'MemberExpression' && callee.property.type === 'Identifier' && callee.property.name === 'readFileSync') return true;
  if (callee.type === 'Identifier' && callee.name === 'readFileSync') return true;
  return false;
}

export function traceString(node: Node, ctx: RuleContext, consts: Map<string, Node>, depth = 0): Trace {
  if (depth > 10) return nope('trace depth exceeded');

  if (node.type === 'Literal' && typeof node.value === 'string') return ok(node.value);

  if (node.type === 'TemplateLiteral') {
    let text = '';
    let unresolved = false;
    let reason: string | undefined;
    for (let i = 0; i < node.quasis.length; i++) {
      text += node.quasis[i]!.value.cooked;
      if (i < node.expressions.length) {
        const part = traceString(node.expressions[i]!, ctx, consts, depth + 1);
        text += part.text;
        if (part.unresolved) { unresolved = true; reason = part.reason; }
      }
    }
    return unresolved ? { text, unresolved: true, reason } : ok(text);
  }

  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const l = traceString(node.left as Node, ctx, consts, depth + 1);
    const r = traceString(node.right, ctx, consts, depth + 1);
    const text = l.text + r.text;
    const unresolved = l.unresolved || r.unresolved;
    return unresolved ? { text, unresolved: true, reason: l.reason ?? r.reason } : ok(text);
  }

  if (node.type === 'Identifier') {
    const bound = consts.get(node.name);
    if (bound) return traceString(bound, ctx, consts, depth + 1);
    return nope(`identifier '${node.name}' not locally bound`);
  }

  if (node.type === 'AwaitExpression') {
    return traceString(node.argument, ctx, consts, depth + 1);
  }

  if (node.type === 'CallExpression' && isReadFileSyncCall(node)) {
    if (node.arguments.length < 1) return nope('readFileSync with no path argument');
    const pathTrace = tracePath(node.arguments[0] as Node, consts);
    if (pathTrace.unresolved) return nope(pathTrace.reason ?? 'file path not resolvable');
    const content = ctx.readSibling(pathTrace.text);
    if (content === null) return nope(`could not read sibling file '${pathTrace.text}'`);
    return ok(content);
  }

  if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' &&
      node.callee.property.type === 'Identifier' && node.callee.property.name === 'join' &&
      node.callee.object.type === 'ArrayExpression') {
    let joinSep = '';
    if (node.arguments.length >= 1) {
      const sepNode = node.arguments[0]!;
      if (sepNode.type === 'Literal' && typeof sepNode.value === 'string') joinSep = sepNode.value;
    }
    let text = '';
    let unresolved = false;
    let reason: string | undefined;
    const arr = node.callee.object;
    for (let i = 0; i < arr.elements.length; i++) {
      const el = arr.elements[i];
      if (!el) continue;
      const t = traceString(el as Node, ctx, consts, depth + 1);
      if (i > 0) text += joinSep;
      text += t.text;
      if (t.unresolved) { unresolved = true; reason = reason ?? t.reason; }
    }
    return unresolved ? { text, unresolved: true, reason } : ok(text);
  }

  return nope(`unsupported expression '${node.type}'`);
}

export function walkAst(root: TSESTree.Program, visit: (n: Node) => void): void {
  const stack: Node[] = [root as unknown as Node];
  while (stack.length > 0) {
    const n = stack.pop()!;
    visit(n);
    for (const key of Object.keys(n) as string[]) {
      if (key === 'parent' || key === 'loc' || key === 'range') continue;
      const value = (n as unknown as Record<string, unknown>)[key];
      if (Array.isArray(value)) {
        for (const v of value) if (v && typeof v === 'object' && 'type' in v) stack.push(v as Node);
      } else if (value && typeof value === 'object' && 'type' in value) {
        stack.push(value as Node);
      }
    }
  }
}

export function findAnthropicSdkMessagesCreate(ast: TSESTree.Program): TSESTree.CallExpression[] {
  const out: TSESTree.CallExpression[] = [];
  walkAst(ast, (n) => {
    if (n.type === 'CallExpression') {
      const callee = n.callee;
      if (callee.type === 'MemberExpression' &&
          callee.property.type === 'Identifier' && callee.property.name === 'create' &&
          callee.object.type === 'MemberExpression' &&
          callee.object.property.type === 'Identifier' && callee.object.property.name === 'messages') {
        out.push(n);
      }
    }
  });
  return out;
}

export type CliCallSite = {
  call: TSESTree.CallExpression;
  fnName: string;
  argsArrayNode: Node | null;
};

export function findClaudeCliCalls(ast: TSESTree.Program): CliCallSite[] {
  const out: CliCallSite[] = [];
  walkAst(ast, (n) => {
    if (n.type !== 'CallExpression') return;
    const callee = n.callee;
    let fnName: string | null = null;
    if (callee.type === 'Identifier' && CLI_SUBPROCESS_FN_NAMES.has(callee.name)) {
      fnName = callee.name;
    } else if (callee.type === 'MemberExpression' && callee.property.type === 'Identifier' &&
               CLI_SUBPROCESS_FN_NAMES.has(callee.property.name)) {
      fnName = callee.property.name;
    }
    if (!fnName) return;
    const firstArg = n.arguments[0];
    if (!firstArg || !isClaudeStringArg(firstArg as Node)) return;
    const argsArg = (n.arguments[1] ?? null) as Node | null;
    out.push({ call: n, fnName, argsArrayNode: argsArg });
  });
  return out;
}

export function hasClaudeCliInvocation(ast: TSESTree.Program): boolean {
  return findClaudeCliCalls(ast).length > 0;
}

export function detectProviderSurface(ast: TSESTree.Program): ProviderSurface {
  const sdk = importsAnthropicSdk(ast);
  const cli = hasClaudeCliInvocation(ast);
  if (sdk && cli) return 'both';
  if (sdk) return 'sdk';
  if (cli) return 'cli';
  return 'none';
}

export type FunctionNode = TSESTree.FunctionDeclaration | TSESTree.FunctionExpression | TSESTree.ArrowFunctionExpression;

function isFunctionNode(n: Node): n is FunctionNode {
  return n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression';
}

export function findCliWrapperFunctions(ast: TSESTree.Program): { name: string; fn: FunctionNode }[] {
  const out: { name: string; fn: FunctionNode }[] = [];

  const containsClaudeCli = (fn: FunctionNode): boolean => {
    let found = false;
    if (fn.body.type === 'BlockStatement') {
      walkAst(fn.body as unknown as TSESTree.Program, (n) => {
        if (found) return;
        if (n.type === 'CallExpression') {
          const callee = n.callee;
          const fnName =
            callee.type === 'Identifier' && CLI_SUBPROCESS_FN_NAMES.has(callee.name) ? callee.name
              : (callee.type === 'MemberExpression' && callee.property.type === 'Identifier' && CLI_SUBPROCESS_FN_NAMES.has(callee.property.name)) ? callee.property.name
                : null;
          if (fnName) {
            const firstArg = n.arguments[0];
            if (firstArg && isClaudeStringArg(firstArg as Node)) found = true;
          }
        }
      });
    }
    return found;
  };

  for (const stmt of ast.body) {
    if (stmt.type === 'FunctionDeclaration' && stmt.id && containsClaudeCli(stmt)) {
      out.push({ name: stmt.id.name, fn: stmt });
    }
    if (stmt.type === 'VariableDeclaration') {
      for (const d of stmt.declarations) {
        if (d.id.type === 'Identifier' && d.init && isFunctionNode(d.init) && containsClaudeCli(d.init)) {
          out.push({ name: d.id.name, fn: d.init });
        }
      }
    }
    if (stmt.type === 'ExportNamedDeclaration' && stmt.declaration) {
      if (stmt.declaration.type === 'FunctionDeclaration' && stmt.declaration.id && containsClaudeCli(stmt.declaration)) {
        out.push({ name: stmt.declaration.id.name, fn: stmt.declaration });
      }
    }
  }
  return out;
}

export type FunctionScope = { fn: FunctionNode; consts: Map<string, Node>; range: [number, number] };

export function collectFunctionScopes(ast: TSESTree.Program, globalConsts: Map<string, Node>): FunctionScope[] {
  const scopes: FunctionScope[] = [];
  walkAst(ast, (n) => {
    if (!isFunctionNode(n)) return;
    if (!n.body || n.body.type !== 'BlockStatement') return;
    const local = new Map(globalConsts);
    walkAst(n.body as unknown as TSESTree.Program, (inner) => {
      if (inner.type === 'VariableDeclarator' && inner.id.type === 'Identifier' && inner.init) {
        local.set(inner.id.name, inner.init);
      }
    });
    scopes.push({ fn: n, consts: local, range: n.range });
  });
  return scopes;
}

export function scopeAtOffset(scopes: FunctionScope[], offset: number, globalConsts: Map<string, Node>): Map<string, Node> {
  let best: FunctionScope | null = null;
  for (const s of scopes) {
    if (s.range[0] <= offset && offset <= s.range[1]) {
      if (!best || (s.range[1] - s.range[0]) < (best.range[1] - best.range[0])) best = s;
    }
  }
  return best?.consts ?? globalConsts;
}

export function findCallSitesOf(ast: TSESTree.Program, fnName: string): TSESTree.CallExpression[] {
  const out: TSESTree.CallExpression[] = [];
  walkAst(ast, (n) => {
    if (n.type !== 'CallExpression') return;
    const callee = n.callee;
    if (callee.type === 'Identifier' && callee.name === fnName) out.push(n);
    if (callee.type === 'AwaitExpression') {
      const inner = (callee as unknown as { argument: Node }).argument;
      if (inner.type === 'CallExpression' && (inner as TSESTree.CallExpression).callee.type === 'Identifier' &&
          ((inner as TSESTree.CallExpression).callee as TSESTree.Identifier).name === fnName) {
        out.push(inner as TSESTree.CallExpression);
      }
    }
  });
  return out;
}

const KNOWN_CLAUDE_FLAGS_WITH_VALUE = new Set([
  '--model', '-m',
  '--append-system-prompt', '--append-system-prompt-file',
  '--system-prompt', '--system-prompt-file',
  '--thinking', '--effort',
  '--permission-mode',
  '--allowed-tools', '--disallowed-tools',
  '--mcp-config', '--strict-mcp-config',
  '--output-format',
]);

const KNOWN_CLAUDE_FLAGS_BOOL = new Set([
  '-p', '--print',
  '--dangerously-skip-permissions',
  '--verbose', '-v',
  '--debug',
  '--json',
]);

export type CliArgClassification = {
  kind: 'system-prompt-file' | 'system-prompt-inline' | 'positional' | 'flag' | 'flag-value' | 'unknown';
  node: Node;
};

export function classifyCliArgs(argsArr: Node): CliArgClassification[] {
  if (argsArr.type !== 'ArrayExpression') return [];
  return classifyCliArgSequence(argsArr.elements.filter((e): e is TSESTree.Expression => e !== null && e.type !== 'SpreadElement') as unknown as Node[]);
}

function classifyCliArgSequence(nodes: Node[]): CliArgClassification[] {
  const out: CliArgClassification[] = [];
  let pendingFlagValue: 'system-prompt-file' | 'system-prompt-inline' | 'flag-value' | null = null;

  for (const el of nodes) {
    if (pendingFlagValue) {
      out.push({ kind: pendingFlagValue, node: el });
      pendingFlagValue = null;
      continue;
    }
    if (el.type === 'Literal' && typeof el.value === 'string') {
      const s = el.value;
      if (KNOWN_CLAUDE_FLAGS_BOOL.has(s)) {
        out.push({ kind: 'flag', node: el });
        continue;
      }
      if (KNOWN_CLAUDE_FLAGS_WITH_VALUE.has(s)) {
        out.push({ kind: 'flag', node: el });
        pendingFlagValue =
          s === '--system-prompt-file' || s === '--append-system-prompt-file' ? 'system-prompt-file'
          : s === '--system-prompt' || s === '--append-system-prompt' ? 'system-prompt-inline'
          : 'flag-value';
        continue;
      }
      if (s.startsWith('-')) {
        out.push({ kind: 'flag', node: el });
        continue;
      }
      out.push({ kind: 'positional', node: el });
      continue;
    }
    out.push({ kind: 'positional', node: el });
  }
  return out;
}

export function reconstructWrapperArgs(fn: FunctionNode, argsVarName: string): Node[] {
  const nodes: Node[] = [];
  if (fn.body.type !== 'BlockStatement') return nodes;

  walkAst(fn.body as unknown as TSESTree.Program, (n) => {
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.id.name === argsVarName && n.init && n.init.type === 'ArrayExpression') {
      for (const el of n.init.elements) {
        if (el && el.type !== 'SpreadElement') nodes.push(el as Node);
      }
    }
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' &&
        n.callee.object.type === 'Identifier' && n.callee.object.name === argsVarName &&
        n.callee.property.type === 'Identifier' && (n.callee.property.name === 'push' || n.callee.property.name === 'unshift')) {
      for (const a of n.arguments) {
        if (a.type !== 'SpreadElement') nodes.push(a as Node);
      }
    }
  });
  return nodes;
}
