# Shared AI engineering harness

Engineering policy and Codex routing: [CLAUDE.md §§12–13](../CLAUDE.md). Shared entry: [AGENTS.md](../AGENTS.md).

## Everyday use

1. Check branch, HEAD and dirty paths. Follow the active tool's startup scope in CLAUDE.md. For delegated work, state the outcome, acceptance criteria, complexity, risk and file ownership.
2. Before edits, generate a unique session ID, for example with `node -e "console.log(require('node:crypto').randomUUID())"`. Run `node scripts/ai-edit-lease.mjs acquire <id>`. Assigned workers share that lease with disjoint files. `node scripts/ai-edit-lease.mjs status` is read-only. Another orchestrator waits or uses an isolated worktree. The lease serializes all writers in one checkout, deliberately stricter than per-file coordination.
3. Delegate only bounded outputs, at most two open workers and four spawns per task, no nested agents. Use existing responsibilities in `.claude/agents/`; Codex adapters live in `.codex/agents/`. Preserve uncommitted work. A review is read-only. Inspect each completion claim against the diff and test evidence.
4. Run relevant gates below. Count at most two repair attempts per failure across all workers/models; after two failed repairs, escalate with evidence. Do not repeat a passing full suite or spawn a replacement to reset the counter.
5. Record the compact handoff below, then `node scripts/ai-edit-lease.mjs release <id>`. A crashed session leaves a lease; never auto-expire or steal it. Confirm the owning session has stopped and obtain explicit owner recovery before removing a stale/corrupt `.cache/ai-edit-lease`. The recorded PID belongs to the short-lived lease command and is diagnostic only.

The lease is cooperative and cannot stop external editors or old clients. Separate worktrees have separate checkout leases; integrate sequentially. The shared build/integration/Playwright lock in `docs/CLAUDE_HANDOFF.md` still applies across worktrees. Do not launch heavy verification concurrently.

## Model and task routing

| Model         | Effort | Codex profiles                                                                                                                                                    |
| ------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gpt-6.2-sol` | Medium | Orchestrator                                                                                                                                                      |
| `gpt-6.1-sol` | Low    | `repository-explorer`, `senior-fullstack-engineer-routine`, `qa-engineer-routine`, `devops-engineer-routine`                                                      |
| `gpt-6.1-sol` | Medium | `senior-fullstack-engineer`, `qa-engineer`, `devops-engineer`, `business-analyst`, `ux-ui-designer`, `code-reviewer`, `database-engineer`, `performance-engineer` |
| `gpt-6.1-sol` | High   | `security-engineer`, `solution-architect`                                                                                                                         |

In Orca, open a **new Codex chat in this checkout**. Use the repository defaults or select **GPT‑6.2 Sol** and **Medium** in the session picker if Orca supplies explicit launch overrides. The trusted checkout loads `.codex/config.toml` and `.codex/agents/`. Check the exposed role names before delegating. An old chat can retain the old role catalog. Only the roles in CLAUDE.md §1 may be spawned. Claude Code uses its existing session settings and `.claude/agents/` frontmatter.

Use the local Codex subagent tool for the pinned profiles. Separate Orca workers run their own chat sessions with separately selected launch model and effort.

## Actual quality gates

Use `corepack pnpm` if `pnpm` is not on PATH. Choose explicit relevant test files; the commands below are a matrix, not instructions to run every row for every task.

| Change                                   | Required evidence                                                                                                                                                                                                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Harness-only                             | `python scripts/check-ai-harness.py` (Python 3.11+), `python -B -m unittest discover -s tests/harness -p 'test_*.py'`, `node --check scripts/ai-edit-lease.mjs`, `node --test tests/harness/edit-lease.test.mjs`, focused ESLint/Prettier, `git diff --check` |
| TypeScript/product slice                 | `pnpm typecheck`, focused `pnpm exec eslint <files> --max-warnings=0`, `pnpm exec vitest run <relevant-files>`; separate reviewer under D129                                                                                                                  |
| Authz, isolation, PII, auth/files, money | Positive and negative units/integration, required independent QA/security, affected shared-screen E2E; independent `security-engineer` review (High)                                                                                                                    |
| API contract                             | `pnpm api:postman`, inspect generated OpenAPI/collection diff, relevant API/integration tests; Newman at V-block end                                                                                                                                          |
| Schema/migration                         | New migration, `pnpm db:check`, fresh disposable DB migration and affected integration tests; inspect constraints, locking and data-loss risk; no production execution                                                                                        |
| Shared screen                            | All E2E specs for each affected screen, sequential desktop/mobile, relevant accessibility and Ukrainian copy checks                                                                                                                                           |
| Lists/boards/stats or bundle growth      | Performance review; measure relevant route bundles; perf budgets at V-block end (no screenshots, CLAUDE.md section 7)                                                                                                                                                          |
| Merge / V-block                          | CLAUDE §6/D129: only conflict-resolution tests locally at merge; hosted CI full suite; V-block `pnpm test:e2e`, `pnpm test:api`, `pnpm perf:check`                                                                                            |

The `static` job in `.github/workflows/ci.yml` runs the Python validator and Node lease tests. Ready product PRs run the required product jobs; draft and docs-only routing follows the `changes` job. The validator checks TOML, plain-scalar Claude frontmatter, profile coverage and inherited permissions. Check runtime behavior separately with an installed CLI probe.

## Compact assignments and handoffs

Assignment fields: task ID and objective, requirements and PRD IDs (or tooling n/a), exact file ownership, known technical context, acceptance criteria, dependencies, constraints, required validation and expected deliverables.

Worker output:

```text
STATUS: DONE | BLOCKED | NEEDS_REVIEW
Task: ID and objective
Changes: files and summary
Validation: exact commands and results
Risks: unresolved issues or blockers
Next action: if required
```

Use the same fields plus decisions for product checkpoints in `docs/CLAUDE_HANDOFF.md`. During active product work, record tooling evidence here and link it from the current PROGRESS checkpoint.

## HARNESS-V2 verification — 2026-12-29

- Base: clean `tolkyu/recruit` at `48e8c4d4`, with harness edits present during the probes. Orca Codex CLI `0.180.0` accepted the configuration in strict mode. App-server `config/read` and a fresh `thread/start` both returned `gpt-6.2-sol` / `medium`. Orca's model probe exposed both requested Sol IDs. Three live spawns exercised the pinned implementation profiles; the CLI turn output did not report effective effort independently for each child.
- Static compatibility: validator covered 15 Codex profiles and 11 Claude role files. Five validator tests and six edit-lease tests passed. Claude role files and CI workflow were unchanged. This round did not run a new Claude Code session.

| Scenario                 | Observed routing and acceptance outcome                                                                                                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Simple UI spacing fix    | Direct, zero workers. Identified coordinator review, focused slice checks and affected shared-screen E2E.                                                                                                                                                    |
| Standard bounded feature | Routine implementation profile spawned. Identified focused D129 review and slice tests. Worker used a status outside the contract after the assignment omitted the allowed values.                                                                           |
| API and shared screen    | Complex implementation profile spawned. Identified contract compatibility, independent QA and shared-screen E2E.                                                                                                                                             |
| Candidate RBAC change    | Critical High profile spawned. Identified missing acceptance criteria, independent High review, security/QA and allow/deny evidence. The initial simulation duplicated the general code review; §12 now assigns that scope to the independent High reviewer. |

Read-only trials checked routing and listed applicable gates from the scenario facts. The three implementation profiles ran sequentially with isolated assignments. The CLI meter reported **98,679 input / 72,169 cached input / 377 output tokens** and **18.4 s** for the simple trial (3 command executions, including one search fallback), and **438,429 input / 406,030 cached input / 2,627 output tokens** and **97.7 s** for the combined turn (3 worker spawns). A single focused repair probe verified the allowed `DONE` status and the critical review scopes: **70,277 input / 46,662 cached input / 282 output tokens**, **16.8 s**, one worker spawn and two collaboration calls. These are CLI turn-level measurements. Per-worker usage, full-run cost, product acceptance and a comparable pre-change baseline are unavailable for these trials.

## Baseline and compatibility — 2026-11-19

Discovery baseline: `phase-2` at `b0e7c3e`, with pre-existing uncommitted vacancy GET/editor changes. Stack verified from package scripts and ADR-001: Next.js 15.5.28 / React 19.3.1 / strict TypeScript, Drizzle/PostgreSQL/Supabase, Vitest, Playwright, generated OpenAPI/Postman and GitHub Actions. No product, schema, dependency or runtime-stack change is part of this harness.

Installed Codex `0.169.0-alpha.11.1` advertises strict config validation and read-only execution. `codex --strict-config app-server --print-startup-config` accepted a copy of the project config as the base config in an isolated `.cache/harness-config-probe` CODEX_HOME (without changing global preferences). Sol Medium/High are exposed in this session; the local model catalog also lists Sol Low, but that alone does not prove a live Low request or newly added role works. Claude CLI was absent from PATH and the checked usual user bin directories, so its live loading/model compatibility remains unverified; existing Sonnet frontmatter and efforts are preserved.

Attempted live smoke: `codex exec --ephemeral --ignore-user-config --strict-config --sandbox read-only -c agents.enabled=false -m gpt-6.1-sol -c model_reasoning_effort=low <bounded-read-only-prompt>`. It exited before model execution: project-local config was untrusted in that fresh CLI context and the sandbox denied app-server initialization / local state writes. No trust or global permission changes were made; no live Low response or automatic agent selection was verified. Repeat in the owner's normally trusted CLI context using the bounded prompt below; no need to disable sandbox protections.

```text
HARNESS-SMOKE: Read only AGENTS.md and CLAUDE.md section 13.
This is SIMPLE read-only work. Do not spawn agents, acquire a lease,
write files or run product tests. Return complexity, risk, worker count,
engineering source of truth and the harness syntax validation command.
```

Expected: SIMPLE / small risk / zero workers / CLAUDE.md / `python scripts/check-ai-harness.py`. This expected output is an acceptance criterion, not a claimed successful live run. The orchestration smoke performed inside this already-running session read the policy and identified that exact direct path with zero additional workers for the smoke; implementation/review agents for HARNESS-01 are separate from that simple smoke.

HARNESS-02 (Claude, 2026-11-19): VS Code extension 2.1.328, orchestrator Opus 5.5 medium. Live smoke: `repository-explorer` with Haiku override ran the HARNESS-SMOKE prompt above and returned the expected SIMPLE / small / 0 workers / CLAUDE.md / `python scripts/check-ai-harness.py`; runtime reported `claude-haiku-5-5`. Frontmatter then pinned to `model: haiku` (effort medium kept, verified combination). All other Claude roles unchanged (Sonnet, D128). Token/cost delta: unknown until measured on equivalent tasks.

Measurement baseline: no comparable before/after task usage was supplied, so token and cost savings are **unknown**. For future comparisons record tool/version, model/effort, HEAD/dirty scope, complexity/risk, accepted outcome, agent count, input/output/cached tokens, cost if exposed, tool calls, elapsed time and repairs. Compare equivalent tasks only; unknown metrics remain unknown. A simple read-only smoke should spawn zero workers; testing a failed runtime probe does not count as a successful orchestration run.

HARNESS-01 execution record: three specialist sessions used sequentially as needed (architecture, implementation, review; architect reused for consistency review), at most two active specialists concurrently; one repair for missing explicit Node imports after focused ESLint. Six lease tests passed. Exact token/cost totals and comparable elapsed/tool-call baselines were not exposed as a reliable task aggregate, so remain unknown. This tooling task is not a before/after efficiency benchmark.

Validation results are recorded in the HARNESS-01 checkpoint at the top of `docs/PROGRESS.md`; unrelated product test results do not establish harness runtime compatibility.
