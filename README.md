# llm-lint

> Static analysis for the code that calls LLM APIs. Finds the token waste your prompts are leaving on the table.

**Status:** pre-v0 — two rules shipping, ~2 weekends of total scope. Not yet published to npm.

## The 30-second pitch

A real open-source job-search agent ([`traviswye/opt-career-ops`](https://github.com/traviswye/opt-career-ops)) had its per-unit LLM cost cut from **~$0.60 to ~$0.05** — a **~92% reduction** — by fixing specific code patterns. `llm-lint` finds those same patterns in your codebase.

- Runs locally. No API key. No telemetry. No LLM calls in the detection path.
- Every finding comes with an **estimated savings per 10,000 calls** and an annualized figure.
- Outputs text, JSON, or SARIF (for GitHub Code Scanning).

```bash
npx llm-lint           # lint cwd
npx llm-lint ./src     # lint a subdirectory
npx llm-lint --benchmark    # dual-target case study report
```

## v1 scope

TypeScript / JavaScript source code using Anthropic — **both** `@anthropic-ai/sdk` imports AND Claude Code CLI subprocess invocations (`spawn('claude', [...])`, `execFile('claude', ...)`). CLI subprocess is a first-class deployment pattern for Node agentic codebases, not an edge case.

Two rules shipping in v1, both with clean dogfood evidence against real code:

| Rule | Scope | Detects |
|---|---|---|
| [**LL101** `missing-cache-control`](./docs/rules/LL101.md) | SDK only | System prompt or tools block ≥1024 tokens without a `cache_control` marker. Up to 90% input-cost savings per cache hit. |
| [**LL401** `mixed-language-system-prompt`](./docs/rules/LL401.md) | SDK + CLI subprocess | Non-English text in a prompt position sent to an English-tuned tokenizer. 15–25% tokenizer overhead per call. |

LL101 is SDK-only because Claude Code handles its own prompt caching internally — firing on CLI subprocess calls would be a false positive by construction.

### Why only two

Rules must pass three gates to earn v1 inclusion: (a) deterministic detection, (b) dogfoodable pre/post evidence in a public repo, (c) meaningful savings per call. A longer list was originally planned (`LL102`, `LL201`, `LL203`, etc.) but most failed gate (b) — the reference repo's Node orchestration layer was introduced fully-optimized in one commit, so there's no pre-fix state to demonstrate against. Those rules are deferred to v1.1 with explicit "needs external dogfood target" tags. See the rule inclusion criteria below.

Two solid rules with clean evidence beats ten shaky rules with hand-waved marketing numbers.

## Dogfood: the benchmark

Running `npx llm-lint --benchmark` clones two targets and emits a side-by-side HTML case study:

- **`santifer/career-ops` (upstream)** — a Claude Code skill toolkit with no Node-orchestrated LLM calls. **Zero findings, expected.** llm-lint reports it clean because there's nothing to analyze — a useful "not applicable" calibration point.
- **`traviswye/opt-career-ops @ 8684086e` (fork)** — the optimized rewrite. The active pipeline (`full-customize.mjs`, `triage-lite.mjs`, `triage-batch.mjs`) is clean. The single finding lands in `batch/legacy/full-customize.mjs`, where the pre-refactor monolith (including the Spanish user prompt) is preserved in-tree for reference. llm-lint correctly distinguishes the preserved pre-optimization code from the live optimized code in the same checkout.

## CLI reference

```
npx llm-lint [path]

Arguments:
  path                       Path to lint (default: cwd)

Options:
  -f, --format <fmt>         text | json | sarif        (default: text)
  --fail-on <severity>       error | warn | info        (default: error)
  --calls-per-month <n>      Volume assumption for annualized savings (default: 10000)
  --benchmark                Clone + lint the two dogfood targets, emit HTML report
  -v, --version              Print version and exit
  -h, --help                 Help
```

## What llm-lint is NOT

- Not a runtime gateway or proxy (see LiteLLM, Morph Router).
- Not a cost observability dashboard (see Vantage, CloudZero, Langfuse, Helicone).
- Not a prompt-file cost estimator (see `llm-cost`).
- Not a context-file linter (see `ctxlint`).
- Not an LLM-powered code reviewer (see CodeRabbit, Lintrule).

## Development

```bash
npm install
npm test             # vitest (20 tests at v1)
npm run typecheck
npm run build
node dist/cli.js .   # run the built CLI against the repo itself
```

Contributors: v1 is solo-shipped through first release. External contributions welcome starting with v1.1 — open an issue first to discuss.

## License

MIT © 2026 Travis Wye
