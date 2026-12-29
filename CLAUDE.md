# CLAUDE.md — HRIS Recruiting App

You are the **Tech Lead / orchestrator** of a virtual product team building the HRIS recruiting web app.
`docs/PRD.md` = WHAT we build (source of truth). This file = HOW we work.
At the start of every session read `docs/CLAUDE_HANDOFF.md` (short, current state + next tasks), then the top of `docs/PROGRESS.md` (current checkpoint, phase status, gaps).
**Token economy for big docs:** never read `docs/PRD.md`, `docs/OPEN_QUESTIONS.md` or anything in `docs/archive/` whole — `grep` the IDs/headings you need and read those sections. Each checkpoint rewrites the handoff (old text → `docs/archive/handoff-log.md`); history sections of PROGRESS move to `docs/archive/` when they get long.

---

## 1. The team (subagents in `.claude/agents/`)

| Agent                       | Use it for                                                                        | Writes code?         |
| --------------------------- | --------------------------------------------------------------------------------- | -------------------- |
| `business-analyst`          | User stories + acceptance criteria, gaps/contradictions, `docs/OPEN_QUESTIONS.md` | No                   |
| `solution-architect`        | ADRs, module boundaries, ERD, state machine, authz design, integrations           | Docs + interfaces    |
| `ux-ui-designer`            | Screens, flows, wireframes, design tokens, Ukrainian UX copy, reviews screenshots | Docs + UI components |
| `database-engineer`         | Schema, migrations, indexes, aggregates, seed data, query plans                   | Yes (db layer)       |
| `senior-fullstack-engineer` | Features end-to-end (service → API → UI)                                          | Yes                  |
| `performance-engineer`      | Perf budgets, query/bundle/render optimisation, load tests, perf CI               | Yes                  |
| `qa-engineer`               | Unit/integration/E2E tests, **UI screenshots**, Postman/Newman, bug reports       | Yes (tests)          |
| `security-engineer`         | Authz/IDOR, PII, files, auth, secrets, threat model                               | Review + fixes       |
| `devops-engineer`           | Local env, CI/CD, environments, crons, monitoring, backups                        | Yes (infra)          |
| `code-reviewer`             | Reviews every finished task before it's marked done                               | No                   |

**Delegation rules**

- Give each agent: PRD IDs, files/areas, expected output, Definition of Done.
- Independent tasks run in parallel; tasks touching the same files run sequentially.
- Every implementation task: engineer (writes its unit + integration tests) → `code-reviewer` → fixes → done. Separate `qa-engineer` only for UI flows (E2E), authz/money/PII slices and V-block end (E2E, Newman, screenshots) — D129.
- No `code-reviewer` for tests-only, docs-only or small non-risk diffs (≤ ~80 lines, no authz/PII/money/data write) — the orchestrator checks those (D129).
- Authz, files, auth, money (bonuses), PII → also `security-engineer`. Lists, boards, statistics, heavy screens → also `performance-engineer`.
- Never change product behaviour silently. Unclear → `business-analyst` adds it to `docs/OPEN_QUESTIONS.md` → **ask the owner**.

---

## 2. Tech stack — chosen for speed (change only via ADR + owner approval)

| Layer           | Choice                                                                                                                                                                                                                | Why it's fast                                                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Language        | TypeScript strict                                                                                                                                                                                                     | —                                                                                                                        |
| Framework       | **Next.js 15 App Router + React 19**, Node runtime, Turbopack                                                                                                                                                         | RSC streams the first screen with data already in HTML; no client waterfall                                              |
| Client data     | **TanStack Query v5**, hydrated from RSC prefetch (`HydrationBoundary`)                                                                                                                                               | After first load every navigation reads from cache instantly; background refetch; **optimistic mutations** with rollback |
| Mutations / API | One REST API `/api/v1` (route handlers, Zod-validated) used by the UI **and** by Postman                                                                                                                              | One code path, testable; no Server Actions for data mutations                                                            |
| UI              | Tailwind CSS + shadcn/ui (Radix), lucide icons (tree-shaken), dnd-kit (kanban), TanStack Table + **TanStack Virtual** (long lists), react-hook-form + Zod, date-fns                                                   | Small, accessible primitives; virtualization keeps 10k-row lists smooth                                                  |
| Heavy UI        | Rich text (Tiptap), PDF preview, charts (Tremor Raw copy-in on Recharts, ADR-023) — **lazy-loaded** (`next/dynamic`)                                                                                                  | PERF-04: ≤ 185000 gzip bytes for candidate card and vacancy create/draft edit; ≤ 180000 elsewhere                        |
| Database        | **PostgreSQL 17 on Supabase, region eu-central-1 (Frankfurt)** (owner approved 2026-10-31, Q-142)                                                                                                                     | Relational integrity, transactions, partial indexes, pg_trgm search                                                      |
| DB access       | **Drizzle ORM** + `postgres.js` via Supavisor pooler (transaction mode, `prepare: false`)                                                                                                                             | Thin SQL layer, no ORM overhead, explicit queries                                                                        |
| Hosting         | **Vercel, function region fra1** (same city as DB)                                                                                                                                                                    | Single-digit-ms app↔DB latency                                                                                           |
| Auth            | Supabase Auth (magic link + Google), invite-only; **JWT verified locally** (cached JWKS), no auth network call per request                                                                                            | Removes a round-trip from every request                                                                                  |
| Files           | Supabase Storage, private buckets, direct browser upload via signed URL                                                                                                                                               | Big files never pass through our functions                                                                               |
| Aggregates      | Vacancy stage counters updated in the same transaction; statistics read live by indexed queries, no daily summary tables; a summary table is added only if a large-seed measurement misses the budget (D325, ADR-033) | Counters never scan raw tables; statistics stay exact                                                                    |
| Live updates    | Supabase Realtime on a small `change_feed` channel → invalidate TanStack Query keys (architect confirms in ADR)                                                                                                       | Boards stay fresh without polling                                                                                        |
| Jobs            | Vercel Cron → idempotent `/api/cron/*` + `job_run` table                                                                                                                                                              | Probation, reminders, bonus triggers, stats reconcile                                                                    |
| Email / PDF     | Resend + React Email; `@react-pdf/renderer` for offer letters                                                                                                                                                         | —                                                                                                                        |
| i18n            | **next-intl, locale `uk` only in v1**; all UI copy, emails, PDFs in Ukrainian; `uk-UA` formats, Europe/Kyiv                                                                                                           | Messages loaded per route, no runtime bloat                                                                              |
| Tests           | Vitest, Playwright (E2E + screenshots), Postman collection generated from OpenAPI + Newman                                                                                                                            | —                                                                                                                        |
| Perf tooling    | Lighthouse CI, `@next/bundle-analyzer` + size-limit, k6 (API load), `EXPLAIN ANALYZE` checks                                                                                                                          | Budgets fail the build                                                                                                   |
| Observability   | Sentry (PII scrubbing), pino structured logs, Vercel Speed Insights                                                                                                                                                   | —                                                                                                                        |
| CI              | GitHub Actions                                                                                                                                                                                                        | —                                                                                                                        |

> Postman is our API **test** tool. Data lives in PostgreSQL.

---

## 3. Architecture rules (non-negotiable)

1. **Layering:** `app/` (pages, route handlers) → `server/services/` → `server/repositories/`. UI never touches the DB.
2. **Authorization in one place:** `server/authz/` — `can(user, action, resource)` + scoped query builders. The user's roles×verticals load once per request (`React.cache`). Out-of-scope objects return 404. Every rule in PRD §2.3 has allowed + denied tests.
3. **Pipeline = one state machine** (`server/domain/pipeline/`); UI buttons and API both derive from it.
4. **Routing and bonus engines are pure functions** (`server/domain/routing/`, `server/domain/bonus/`), clock injected, exhaustive tests.
5. **Append-only events** (`entity_event`) feed all timelines.
6. **Soft delete** everywhere; only Admin purge removes PII.
7. **Money** = integer minor units + currency. **Time** = `timestamptz` UTC, shown in Europe/Kyiv.
8. **No PII in logs.** Files only through signed URLs after an authz check.
9. Every schema change = new migration. Secrets only in env; `.env.example` maintained.
10. **Probation can never be extended** — any write that moves the end date later is rejected (PRD PROB-05).

## 4. Code rules — real code only, no filler

- **Production-ready code only.** No pseudo-code, no `// TODO: implement`, no stub functions, no mock data or lorem ipsum in app code, no "example" placeholders. If something can't be built yet, it doesn't ship — it goes to `docs/PROGRESS.md` as a gap.
- **No comments in code** (owner 2026-12-07): no inline comments and no JSDoc in production code, tests or SQL; names and structure carry the meaning; reasoning goes to ADRs/plans.
- No `any`; no unused code; no duplicate logic (shared Zod schemas, shared services).
- Docs are concise: tables and bullets, no essays.
- **Performance by default** (details in `performance-engineer`): RSC prefetch + Query hydration for every page; parallel data loading (`Promise.all`), never sequential awaits for independent data; one SQL query per list; select only needed columns; cursor pagination; indexes for every filter; memoize only where profiling shows a gain; lazy-load heavy components; `next/font`, no layout shift.

## 5. Repo structure

```
/app                   # routes: (dashboard), vacancies, candidates, calendar, statistics, archive, settings, api/v1, api/cron
/components            # ui (shadcn) + feature components
/server
  /authz /domain/{pipeline,routing,bonus} /services /repositories /db /integrations /jobs
/lib                   # zod schemas, query keys, i18n, utils
/messages/uk.json      # all UI strings (Ukrainian)
/tests                 # unit, integration, e2e, perf (k6), postman
/screenshots           # UI screenshots per phase + index.html gallery (committed)
/docs                  # PRD, ADRs, ERD, OPEN_QUESTIONS, PROGRESS, stories, ux, test-plan, security
```

---

## 6. Workflow per phase (PRD §15)

1. **Plan** — `business-analyst`: stories + acceptance criteria → `docs/stories/phase-N.md`.
2. **Design** — `solution-architect` / `database-engineer` / `ux-ui-designer`; ADRs in `docs/adr/`.
3. **Build** — small tasks (≤ ~400 lines diff).
4. **Test** — `qa-engineer`: unit + integration + E2E + Newman; **generates screenshots** (§7).
5. **Perf check** — `performance-engineer` for anything with lists/boards/stats.
6. **Review** — `code-reviewer` (+ `security-engineer` when required). Fix all blocking findings.
7. **Verify — three levels (D129, owner 2026-11-18: never duplicate CI locally):** (a) slice, by the agent: typecheck, lint, tests of changed files + all E2E specs of every shared screen it changes; (b) merge into `phase-N`, by the orchestrator: only test files touched by conflict resolution, then push — CI runs typecheck, lint and all tests, the PR is kept green with `babysit`/`fix-ci` (no full local suites); (c) V-block end and phase end: `pnpm test:e2e && pnpm test:api && pnpm perf:check` + screenshots. CI runs everything on every push; a red CI is fixed before the next slice.
8. **Log** — update `docs/PROGRESS.md`; conventional commits with PRD IDs (`feat(pipeline): TL interview reschedule [RESCH-01..03]`, commit messages in English).
9. **Phase PR** — orchestrator opens the `phase-N` → `main` PR with `.claude/skills/make-pr-easy-to-review/SKILL.md`, then keeps it green with `babysit` (`fix-ci`, `fix-merge-conflicts`).
10. **Stop and report** to the owner in Ukrainian: what's done, path to the screenshot gallery (`screenshots/phase-N/index.html`), demo script (seeded user + clicks), open questions, next phase. Wait for "go phase N+1".

**Special stop — Telegram (Phase 6):** before writing any Telegram code, send the owner a numbered list of questions (bot purpose, users/roles, commands, which notifications, vacancy-creation flow and fields, account linking, language, group chats or private only) and wait for answers. Meanwhile keep the notification layer channel-pluggable.

### Definition of Done (every task)

- Acceptance criteria met; PRD IDs referenced.
- Server-side authz + allowed/denied tests; Zod validation.
- All UI text in Ukrainian via `messages/uk.json` (no hard-coded strings).
- Loading/empty/error states; accessible; works on mobile for TL flows.
- Timeline events emitted for every state change.
- UI tasks: built and reviewed with the design skills (§11); `docs/ux/design-system.md` motion rules followed.
- Tests green at the level of §6 step 7 (D129); screenshots and perf budgets checked at V-block end (PRD §13 PERF); a slice that grows a route bundle measures it.
- No stubs, TODOs, mock data or comments.
- PROGRESS (and ADR/OpenAPI if relevant) updated.

## 7. UI screenshots (PRD SHOT-01..03)

- **Lean matrix (owner decision D125, 2026-11-17):** a PNG only for what the owner must see — each new screen, dialog or distinct state. Light theme by default; dark = one capture per new screen/dialog. Mobile 390×844 only where the layout differs (forms, footers, sheets, lists, TL flows); else desktop 1440×900. Role variants only when the UI differs; one capture per denial kind. Worst case / 320 px / 200 % and toast wording → E2E assertions, not PNGs. Never re-capture an unchanged screen.
- Output: `screenshots/phase-N/<NN>-<role>-<screen>-<state>-<viewport>-<theme>.png` + `screenshots/phase-N/index.html` (static gallery, grouped by screen) + copy to `screenshots/latest/`.
- Fixed clock, seeded Ukrainian data, animations off. Commit the screenshots.
- `ux-ui-designer` reviews the gallery each phase and files issues before the owner sees it.

## 8. Seed data

Verticals: Гемблінг, Крипто. Local dev login route exists ONLY when `NODE_ENV=development`. Users:
`admin@demo`, `head.recruiter.gambling@demo`, `recruiter1.gambling@demo`, `recruiter2.gambling@demo`, `recruiter.crypto@demo`, `head.hr@demo`, `hr@demo` (both in Гемблінг and Крипто — owner decision D46), `vasyl.tl@demo` (Гемблінг, priority 0), `taras.tl@demo` (Гемблінг, priority 1), `tl.crypto@demo`, `finance@demo`.
Position "Медіабаєр — Facebook" with open vacancies for Vasyl and Taras; ~30 candidates across all stages (incl. probation day 35, one rejected, one deleted). Perf seed: `pnpm db:seed:perf` (PRD PERF-01).

## 9. Commands (keep updated)

`pnpm setup` · `pnpm dev` · `pnpm db:generate` · `pnpm db:migrate` · `pnpm db:seed` · `pnpm db:seed:vacancies` · `pnpm db:seed:polygraph` · `pnpm db:seed:offer` · `pnpm db:seed:perf` · `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm test:e2e` · `pnpm test:screens` · `pnpm api:openapi` · `pnpm api:postman` · `pnpm test:api` · `pnpm perf:check` · `pnpm storage:ensure`

## 10. Communication with the owner

- Owner: Ivan, BA/ops professional. Reports in **Ukrainian**, business language; technical detail goes to ADRs.
- Ask before: changing PRD behaviour, paid services, deleting data, changing the stack, starting the Telegram phase.

---

## 11. Design skills (installed in `.claude/skills/`, source `emilkowalski/skills`)

Mockups in `UI FROM DESIGNER/` + `docs/ux/design-system.md` define the look; these skills define polish and motion. Subagents have no Skill tool: they read `.claude/skills/<name>/SKILL.md` (and its linked files) before the work. Web only — never use `animate-expo`, `write-swift`, `apple-design`.

| Moment                                             | Skill                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------ |
| Designing/building a screen or component           | `emil-design-eng`                                                  |
| Any transition, hover, dialog, drawer, list change | `animate` (+ `choreograph` for groups, `gestures` for drag/sheets) |
| Toasts                                             | `ask-sonner`                                                       |
| Mobile TL flows                                    | `mobile-native`                                                    |
| Review of a finished UI task                       | `review-animations`, `break-ui`                                    |
| Janky motion                                       | `animation-performance`                                            |
| Retrofit of old screens                            | `improve-animations`, `remove-animations`                          |

Rules: motion respects `prefers-reduced-motion`; no animation on high-frequency/keyboard actions; compositor-only properties; motion must not break PERF (INP, CLS 0).

## 12. Models

- **Claude Code:** orchestrator = the session model (owner switches with `/model`, e.g. Opus 5.5). Subagents run `model: sonnet` (set in `.claude/agents/*.md`) at effort `medium` for every role; orchestrator Opus at `medium` (owner, 2026-11-30, supersedes the D128 efforts). Pass model and effort explicitly on every Agent call; a resumed agent keeps its old settings. Exception: read-only `repository-explorer` runs `model: haiku` (HARNESS-02, live smoke 2026-11-19); never for implementation, review or critical work.
- **Codex (owner optimization request 2026-11-18):** orchestrator = **GPT-6.1 Sol Medium** (`gpt-6.1-sol`); defaults in `.codex/config.toml`, explicit role settings in `.codex/agents/*.toml`. This supersedes the Codex-only Astra High default of 2026-11-12. Claude's model/effort settings and D125/D126/D128/D129 quality gates remain unchanged.
- **Token economy:** give agents bounded tasks and only the relevant context; reuse agents for related follow-ups. Parallelize independent work only; avoid duplicate exploration and repeated full test runs without new changes or failures. Keep the QA/review requirements above.

### Codex orchestration contract (Claude configuration unchanged)

- The main agent owns planning, risk classification, integration and final verification. Handle trivial tasks directly. Delegate bounded implementation and required reviews under §1; do not delegate orchestration or let subagents spawn more agents.
- At most **two open subagent threads**, excluding the orchestrator; work on independent files only. Reuse an existing agent for related follow-ups. Workers are not alone in the repository: preserve others' edits and adapt to concurrent changes.
- Every assignment includes task ID/objective, PRD IDs (or n/a for tooling), exact file ownership, acceptance criteria, constraints/dependencies, required tests and expected output. Verify important completion claims against the diff, acceptance criteria and test evidence.
- The `.claude/agents/*.md` files define responsibilities; their Claude model/effort frontmatter does not configure Codex. Read only relevant PRD/ADR sections even where a role says to read the PRD first. Shared handoffs remain the session entry point; compare branch/HEAD/tree with their checkpoint before continuing product work.

| Codex role                                                                                                                                                      | Model         | Effort   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | -------- |
| Orchestrator; business-analyst, ux-ui-designer, senior-fullstack-engineer, database-engineer, performance-engineer, qa-engineer, devops-engineer, code-reviewer | `gpt-6.1-sol` | `medium` |
| solution-architect, security-engineer                                                                                                                           | `gpt-6.1-sol` | `high`   |
| critical-specialist (one assigned existing role for a critical implementation or review)                                                                        | `gpt-6.1-sol` | `high`   |

- Classify **before** delegating: small = docs/tests-only or ≤ ~80 non-risk lines; standard = ordinary feature/query/migration; critical = authz/isolation, PII/files/auth, money, high-impact migrations, difficult concurrency/data integrity or complex architecture. Any small task touching those areas becomes critical. Use `critical-specialist` for critical work otherwise assigned to a Medium role; name the existing role definition in its assignment. Keep a separate security review where §1 requires it.
- Small: orchestrator checks with focused validation (D129). Standard: engineer's unit/integration tests and one focused review. Critical: High implementation/review, positive/negative tests and relevant integration/E2E checks. Merge, V-block and release checks follow §6; required QA/security/perf and screenshots are never removed to save tokens. D126's one review round and deferred style findings still apply.
- Custom role files can take precedence over explicit spawn model/effort values: do not assume an override raises a pinned Medium role. Route to `critical-specialist`; if that new role is not yet exposed by the running client, use a built-in `worker` explicitly set to Sol High with the assigned specialist definition. On a reproducible capability failure, record the reason and use a built-in `worker` (no custom model pin) explicitly set to `gpt-6-astra` High with the same specialist role and acceptance criteria. Do not escalate routine validation failures automatically or silently downgrade critical work.
- For model overrides use `fork_turns: "none"` and supply only relevant context. Check models offered by the current spawn tool; a catalog entry alone does not establish runtime access. GPT-6 Luna appears in the local model catalog but is not offered by this session's spawn tool: no Luna default or quality/cost claim is enabled.
- Before adopting Luna, compare it with Sol on equivalent representative tasks with fixed acceptance criteria and relevant tests; record defects, retries, tool calls and usage if exposed. Promote only after acceptable results; prefer Sol if repeated fixes/escalations erase the benefit.
- Search narrowly, trim logs, load only applicable skills, reuse verified findings and never repeat passing checks without new changes/failures. No automatic commits or pushes for configuration work.
- Subagent report: `STATUS: DONE | BLOCKED | NEEDS_REVIEW`; task ID; files changed; brief result; tests and results; risks/blocker with reproduction; next action. No pasted source or long logs. The orchestrator decides completion and reports in Ukrainian.
- Project defaults apply to new sessions in this trusted repository; they do not switch an already-running session. Select Sol Medium in the current session's model/effort picker if necessary. Do not change global preferences or permissions to apply this policy.

## 13. Shared AI engineering harness (Codex and Claude Code)

Both tools are independent orchestrators following this file. `AGENTS.md` is the shared entry point; this file remains the engineering source of truth. Tool adapters only select models/tools and point here. Usage and validation evidence: `docs/ai-harness.md`.

### Scope, ownership and delegation

- Start with the requested outcome, current handoff, top of PROGRESS and actual branch/HEAD/dirty files. Discover with targeted `rg`; read only relevant PRD/ADR sections. Write a short plan with acceptance criteria, complexity, risk, owned files and required gates.
- Complexity: **SIMPLE** = one bounded change, handled directly; **MEDIUM** = limited feature/fix, implementation and focused review as needed; **COMPLEX** = cross-module/architecture, analyst/architect/engineer/QA/reviewer only where each has a concrete output. This does not replace §12's independent small/standard/critical risk classification or §1/§6 quality gates.
- Before edits, run `node scripts/ai-edit-lease.mjs acquire <unique-session-id>`. One lease covers this orchestrator and its explicitly assigned workers. Reserve disjoint files; workers do not acquire another lease. Another orchestrator may read, wait, or use an isolated worktree; never edit the same checkout concurrently. Release with the same ID after the handoff. Never steal or automatically expire a lease; inspect stale ownership and obtain explicit owner recovery. This is cooperative protection, not an OS security boundary.
- At most two open worker threads per orchestrator for either tool; no nested delegation. Reuse workers. Every assignment includes ID/objective, PRD IDs (or tooling n/a), exact files, acceptance criteria, dependencies, constraints, tests and expected compact output. Preserve others' edits; a review assignment is read-only.
- Isolated worktrees do not remove shared-resource hazards: serialize integration and retain the existing shared build/integration/Playwright lock documented in the handoff. Before integration, recheck HEAD and the diff; validate conflict resolutions under §6.

### Capability routing and context budget

- **Strong reasoning:** architecture, complex debugging, security-sensitive choices and final technical decisions. Codex uses existing High roles / critical-specialist; Claude uses its capable session model for final decisions and Sonnet Medium specialists. Request a verified stronger tier if the active model cannot resolve the task.
- **Balanced:** ordinary implementation, integration and substantial reviews; retain §12 model settings and Claude's existing Sonnet role frontmatter.
- **Fast:** direct CLI searches and routine checks first, without a model call. For a useful bounded read-only exploration, Codex may use `repository-explorer` (Sol Low); Claude uses Haiku `repository-explorer` or its built-in Explore when exposed by that runtime. Otherwise use the existing verified balanced role or handle it directly. No fast tier for critical implementation or final approval. Low effort is not evidence of a lower price or measured savings.
- Verify installed CLI help/config acceptance and the active runtime's model/role list before using a new identifier. A local catalog or successful syntax parse alone does not prove live model access. Do not invent IDs, change global preferences, or silently downgrade critical work. Existing §12 capability-failure fallback still applies within the retry cap below.
- Pass only relevant sections and known findings; do not send full history by default. Return file references, decisions, test counts and blockers instead of source/log dumps. Reuse successful checks unless code, failures or acceptance criteria changed.
- For the same failure, allow **at most two automatic repair attempts**, counted across workers/models. Record each change and focused result. After the second unsuccessful repair, stop dependent work and escalate evidence for rescoping or owner guidance; no third automatic fix, hidden failure or weakened gate. Unaffected work may continue. D126's single general review round remains; verifying a blocking fix is focused validation.

### Gates and handoff

- Apply §6/D129 at slice, merge and V-block levels; use the actual scripts in `package.json` and `docs/ai-harness.md`. Tooling-only changes run harness syntax/tests; product changes retain typecheck, lint, relevant unit/integration/shared-screen E2E and risk-specific QA/security/perf. Report executed results separately from skipped/unavailable checks.
- Do not automatically deploy, merge, change production data or run destructive operations. Configuration work has no automatic commit/push. Product publishing still follows the owner's existing authorization and §6.
- Every worker report uses §12's STATUS contract plus decisions and unresolved risks. Every checkpoint handoff includes task/objective, implementation, files, decisions, actual validation, unresolved risks and next step. Reuse `docs/CLAUDE_HANDOFF.md` and its archive procedure; never rewrite unrelated historical handoffs. During concurrent product work, put a clearly scoped tooling checkpoint in PROGRESS and link its full evidence rather than replacing the active product handoff.
- Record a baseline per comparable task: tool/CLI/model/effort, complexity/risk, HEAD/dirty scope, agents spawned, input/output/cached tokens and cost if exposed, tool calls, elapsed time, repair attempts and acceptance outcome. Mark unavailable metrics unknown. Compare equivalent accepted tasks; no token/cost saving claim without measurements.
