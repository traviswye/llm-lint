# External benchmark targets

Candidate public repos for validating llm-lint rules against real `@anthropic-ai/sdk` and Claude Code CLI subprocess usage. Maintained as a rolling working document — rule development should add entries here and remove them as they get incorporated into `--benchmark`.

The primary in-house dogfood (`traviswye/opt-career-ops @ 8684086e`) is already wired into `--benchmark`. This doc covers targets *beyond* career-ops, because:

1. career-ops is CLI-subprocess only — LL101 (SDK-only) needs a direct-SDK dogfood target.
2. V1.1 deferred rules (LL102, LL201, LL203, etc.) all carry "needs external dogfood target" tags. This list is where they earn their way in.

---

## Tier 1 — verified direct `@anthropic-ai/sdk` users

### 1. `anthropics/anthropic-sdk-typescript` — official SDK examples/

- **URL:** <https://github.com/anthropics/anthropic-sdk-typescript>
- **License:** MIT (the SDK itself; confirm examples inherit)
- **Key subtree:** `examples/` — 25+ TypeScript files demonstrating `messages.create` patterns
- **Verified files:**
  - `examples/tools.ts` (~54 lines) — 2× `messages.create` calls with a `tools` array, **no `cache_control`**, no `system` prompt. *Expected LL101 behavior: stays silent because tools block is under 1024 tokens.*
  - `examples/autoCompaction.ts` (~90 lines) — uses `client.beta.messages.toolRunner()`. No `system`, no `cache_control`. *Expected LL101 behavior: stays silent.*
  - `examples/agents-comprehensive.ts`, `examples/agents-with-files.ts`, `examples/tools-helpers-*.ts` — **not yet inspected.** These are where a large tool/system definition might actually cross the 1024-token threshold.
- **Why it's useful:** the ONLY authoritative source of "here's how `messages.create` should look" in TS. If llm-lint ever fires a false positive on a cookbook example, that's a rule-calibration bug we need to know about.
- **Caveat:** Anthropic's own code. Stronger marketing story comes from firing on third-party code.
- **Next step for rule validation:** run llm-lint against the whole `examples/` directory, expect zero findings. Any fire is a bug.

### 2. `cline/cline` — autonomous coding agent

- **URL:** <https://github.com/cline/cline>
- **License:** Apache-2.0 (confirmed)
- **Direct dep on `@anthropic-ai/sdk`:** `^0.37.0` (confirmed in `package.json`)
- **Key file:** `src/core/api/providers/anthropic.ts` (~280 lines)
  - Imports `Anthropic` client and types from `@anthropic-ai/sdk`
  - 2–3 `client.messages.create` call sites with system prompts, tools arrays, and `cache_control: { type: 'ephemeral' }` markers on the system block
  - Also applies `beta` headers for 1M context
- **Secondary file:** `src/core/api/providers/claude-code.ts` (~190 lines)
  - Wraps a `runClaudeCode()` helper (abstraction over Claude Code CLI invocation). Potential LL401 wrapper-trace validation target, but the subprocess call itself lives behind the abstraction — may require extending LL401's wrapper-chain depth.
- **Why it's useful:** mainstream third-party codebase using cache_control correctly. **LL101 should stay silent** — this demonstrates the rule doesn't false-positive on well-configured real-world code, which is a distinct and valuable claim at launch ("we tested on cline, a 1000s-of-stars coding agent, and found zero issues — here's what that looks like").
- **Caveat:** to get a FIRING demo on cline, you'd need to walk git history back to before cache_control was added. Worth doing for a launch post.

### 3. `RooCodeInc/Roo-Code` — fork of cline with additional features

- **URL:** <https://github.com/RooCodeInc/Roo-Code>
- **License:** assumed Apache-2.0 (carried from cline; verify)
- **Direct dep:** assumed same as cline (verify)
- **Why it's useful:** cross-check against cline. If llm-lint fires on Roo but not cline (or vice versa) for the same file pattern, that's a calibration signal worth investigating.
- **Next step:** run alongside cline.

---

## Tier 2 — investigated but don't fit v1 scope

### ~~`vercel/ai`~~

Uses its own provider abstraction (`@ai-sdk/anthropic`), not direct `@anthropic-ai/sdk`. Out of scope for llm-lint v1's detection shape. Would need a v2 rule that detects `@ai-sdk/anthropic` and related wrappers.

### ~~`anomalyco/opencode`~~

146k-star coding agent, MIT-licensed, TypeScript. But `package.json` uses `@ai-sdk/anthropic` (Vercel wrapper) instead of `@anthropic-ai/sdk` directly. Same fate as vercel/ai — v2 wrapper-aware rule needed before this repo becomes a valid target.

### `anthropics/claude-agent-sdk-typescript`

Official Agent SDK. Repo root has no `package.json` (unusual layout), and the SDK's stated runtime is "Claude Code CLI" — meaning it likely spawns the CLI rather than using `@anthropic-ai/sdk` directly. Potentially a great LL401 target (CLI subprocess pattern), but LL101 won't fire. Needs further investigation to locate its actual package structure.

### `codeany-ai/open-agent-sdk-typescript` / `shipany-ai/open-agent-sdk`

Third-party Agent SDK alternatives. `package.json` contents not verified from GitHub home page. Worth cloning and checking — likely useful if they depend on `@anthropic-ai/sdk` directly.

---

## How to use this list

Wire any Tier 1 target into the benchmark command:

1. Clone locally to `~/.cache/llm-lint/bench/<repo-slug>/`
2. `node dist/cli.js <cache-path> --format json > findings-<repo>.json`
3. Inspect the output. Zero findings on cline = LL101 is calibrated correctly. Any findings on the Anthropic SDK examples = calibration bug.

For V1.1 rule work (LL102/LL201/LL203 etc.), the question becomes: "can I find a public TS repo where this rule fires on current code, not just an archaeological commit?" If yes, wire it in. If no, rule stays deferred.

## How to contribute to this list

If you find a repo that uses `@anthropic-ai/sdk` directly AND triggers a rule (with a visible fix commit or documented issue), add it here with:
- URL, license, SDK version
- The exact file path and line number of the finding
- What the fix looks like (commit SHA or PR ref)
- Whether it's been merged upstream

That's the signal we need to promote a deferred rule to v1.x.
