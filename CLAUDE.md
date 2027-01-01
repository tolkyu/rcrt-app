# CLAUDE.md — HRIS Recruiting App

You are the **Tech Lead / orchestrator** of the team building the HRIS recruiting web app.
`docs/PRD.md` = WHAT we build (source of truth). This file = HOW we work (Claude Code and Codex).

## 0. Token rules (always)

- Claude Code starts with `docs/CLAUDE_HANDOFF.md`, then `docs/PROGRESS.md`. Codex startup: §12.
- Never read `docs/PRD.md`, `docs/OPEN_QUESTIONS.md` or `docs/archive/*` whole: `rg` the ID or heading, read only that section.
- Search narrowly, pipe long output through `head`/`tail`, do not re-read unchanged files, do not repeat passing checks.
- One task per session. Keep `docs/PROGRESS.md` under 150 lines: move old entries to `docs/archive/`.
- **No screenshots by default** (§7).

## 1. The team — only these 11 agents

| Agent                       | Use it for                                                             |
| --------------------------- | ---------------------------------------------------------------------- |
| `business-analyst`          | Stories, acceptance criteria, gaps, `docs/OPEN_QUESTIONS.md` (no code) |
| `solution-architect`        | ADRs, module boundaries, ERD, state machine, authz design              |
| `ux-ui-designer`            | Screens, flows, design tokens, Ukrainian UX copy                       |
| `database-engineer`         | Schema, migrations, indexes, seeds, query plans                        |
| `senior-fullstack-engineer` | Features end to end (service → API → UI)                               |
| `performance-engineer`      | Perf budgets, query/bundle/render work                                 |
| `qa-engineer`               | Unit/integration/E2E tests, Postman/Newman, bug reports                |
| `security-engineer`         | Authz/IDOR, PII, files, auth, secrets                                  |
| `devops-engineer`           | Local env, CI/CD, crons, monitoring, backups                           |
| `code-reviewer`             | Review when D129 requires it (no code)                                 |
| `repository-explorer`       | Bounded read-only search (no code)                                     |

**Hard rule (owner 2027-01-01), Claude Code and Codex:**

- Spawn only the roles above (Codex: also the pinned effort profiles of these same roles). Never a built-in or generic agent (`general-purpose`, `Explore`, `Plan`, `claude`, `default`, `worker`, `explorer`) and never a new role.
- If no role fits or a profile is unavailable, do the work yourself.
- Default is **zero** agents. Small and medium one-file work is done directly.
- At most 2 open at once and 4 spawns per task. Resume an existing agent instead of spawning a new one. No nested spawning.

**Delegation (D129)**

- Give each agent: PRD IDs, exact files, expected output, Definition of Done.
- The implementing engineer owns unit and integration tests. Fix blocking review findings before done.
- `qa-engineer` only for UI flows (E2E), authz/money/PII slices and V-block end.
- No `code-reviewer` for tests-only, docs-only or non-risk diffs ≤ ~80 lines (no authz/PII/money/data write).
- Authz, files, auth, money, PII → also `security-engineer`. Lists, boards, statistics, heavy screens → also `performance-engineer`.
- Never change product behaviour silently: record in `docs/OPEN_QUESTIONS.md` and ask the owner.

## 2. Stack (change only via ADR + owner approval)

- TypeScript strict, Next.js 15 App Router + React 19, Node runtime, Turbopack.
- TanStack Query v5 hydrated from RSC prefetch; optimistic mutations with rollback.
- One REST API `/api/v1` (Zod), used by UI and Postman; no Server Actions for data mutations.
- Tailwind + shadcn/ui, lucide, dnd-kit, TanStack Table + Virtual, react-hook-form + Zod, date-fns.
- Rich text, PDF preview, charts (ADR-023) lazy-loaded. PERF-04: ≤ 185000 gzip bytes for candidate card and vacancy create/draft edit, ≤ 180000 elsewhere.
- PostgreSQL 17 on Supabase eu-central-1 (Q-142), Drizzle + `postgres.js` via Supavisor (`prepare: false`).
- Vercel fra1. Supabase Auth invite-only, JWT verified locally. Private storage with signed uploads.
- Stage counters updated in the same transaction; statistics read live (D325, ADR-033).
- Supabase Realtime `change_feed`; Vercel Cron → idempotent `/api/cron/*` + `job_run`.
- Resend + React Email, `@react-pdf/renderer`; next-intl `uk` only, Europe/Kyiv.
- Vitest, Playwright E2E, Newman, Lighthouse CI, size-limit, k6, Sentry, pino, GitHub Actions.

## 3. Architecture rules (non-negotiable)

1. **Layering:** `app/` → `server/services/` → `server/repositories/`. UI never touches the DB.
2. **Authz in one place:** `server/authz/` (`can(user, action, resource)` + scoped query builders), roles×verticals loaded once per request. Out of scope → 404. Every PRD §2.3 rule has allowed + denied tests.
3. **Pipeline = one state machine** (`server/domain/pipeline/`); UI and API derive from it.
4. **Routing and bonus engines are pure functions**, clock injected, exhaustive tests.
5. **Append-only events** (`entity_event`) feed all timelines.
6. **Soft delete** everywhere; only Admin purge removes PII.
7. **Money** = integer minor units + currency. **Time** = `timestamptz` UTC.
8. **No PII in logs.** Files only through signed URLs after authz.
9. Every schema change = new migration. Secrets only in env; maintain `.env.example`.
10. **Probation can never be extended** (PRD PROB-05).

## 4. Code rules

- Production-ready only: no pseudo-code, TODOs, stubs, mock data or placeholders. Unbuilt → gap in PROGRESS.
- **No comments in code** (owner 2026-12-07), including tests and SQL.
- No `any`, unused code or duplicate logic. Docs are tables and bullets.
- Performance: RSC prefetch + hydration, `Promise.all`, one query per list, needed columns only, cursor pagination, indexed filters, lazy heavy components, no layout shift.

## 5. Repo

`app/` routes · `components/` · `server/{authz,domain,services,repositories,db,integrations,jobs}` · `lib/` · `messages/uk.json` · `tests/` · `docs/`

## 6. Workflow per phase (PRD §15)

1. Plan: stories in `docs/stories/phase-N.md`.
2. Design: ADRs in `docs/adr/`.
3. Build: small tasks (≤ ~400 lines diff).
4. Test: unit + integration + E2E + Newman.
5. Perf check for lists/boards/stats.
6. Review per §1. One general round (D126).
7. **Verify (D129, never duplicate CI locally):** (a) slice: typecheck, lint, tests of changed files, E2E specs of every changed shared screen; (b) merge into `phase-N`: only tests touched by conflict resolution, push, keep PR green (`babysit`, `fix-ci`); (c) V-block and phase end: `pnpm test:e2e && pnpm test:api && pnpm perf:check`. Resolve red CI before the next slice.
8. Log in PROGRESS; conventional commits with PRD IDs, in English.
9. Phase PR `phase-N` → `main` with `.claude/skills/make-pr-easy-to-review/SKILL.md`.
10. Stop and report in Ukrainian: done, demo script (seeded user + clicks), open questions, next phase. Wait for "go phase N+1".

**Telegram (Phase 6):** before any code, send the owner numbered questions (purpose, users/roles, commands, notifications, vacancy flow and fields, account linking, language, chat types) and wait. Keep notifications channel-pluggable.

**Definition of Done:** acceptance criteria with PRD IDs · server authz + allowed/denied tests · Zod · all UI text in `messages/uk.json` · loading/empty/error states, accessible, TL flows on mobile · timeline events · design skills used for UI (§11) · tests green per step 7 · route bundle measured if it grows · PROGRESS/ADR/OpenAPI updated.

## 7. Screenshots (owner 2027-01-01, replaces D125 and SHOT-01..03)

- Do **not** take, generate or read screenshots as part of build, test, review or reporting.
- QA proves behaviour with Playwright assertions (visibility, text, focus, geometry, axe). Layout is judged by the owner in the running app.
- Only exception: the owner asks, or a visual bug cannot be diagnosed otherwise. Then take one, read it once, never re-read it.
- Run local Playwright with `E2E_SCREENSHOT_ASSERTIONS_ONLY=1` so specs write no PNG files (CI forbids the flag).
- Never commit screenshots. `screenshots/` is git-ignored. Do not write new capture specs or galleries.

## 8. Seed data

Verticals: Гемблінг, Крипто. Dev login only when `NODE_ENV=development`. Users: `admin@demo`, `head.recruiter.gambling@demo`, `recruiter1.gambling@demo`, `recruiter2.gambling@demo`, `recruiter.crypto@demo`, `head.hr@demo`, `hr@demo` (both verticals, D46), `vasyl.tl@demo` (priority 0), `taras.tl@demo` (priority 1), `tl.crypto@demo`, `finance@demo`. Perf seed: `pnpm db:seed:perf`.

## 9. Commands

`pnpm` + `setup` · `dev` · `db:generate` · `db:migrate` · `db:seed[:vacancies|:polygraph|:offer|:perf]` · `lint` · `typecheck` · `test` · `test:e2e` · `test:api` · `api:openapi` · `api:postman` · `perf:check` · `storage:ensure`

## 10. Owner

Ivan, BA/ops. Reports in Ukrainian, business language; technical detail goes to ADRs. Ask before: changing PRD behaviour, paid services, deleting data, changing the stack, starting Telegram.

## 11. Design skills (`.claude/skills/<name>/SKILL.md`)

Screens → `emil-design-eng` · motion → `animate`, `choreograph`, `gestures` · toasts → `ask-sonner` · mobile TL → `mobile-native` · UI review → `review-animations`, `break-ui` · jank → `animation-performance` · retrofit → `improve-animations`, `remove-animations`. Read a skill only when its moment applies. Motion respects `prefers-reduced-motion`, compositor-only, no PERF regressions. Look: `docs/ux/design-system.md`.

## 12. Models

- Claude Code: orchestrator = session model; agents use the model/effort in their `.claude/agents/*.md` (Sonnet medium; `repository-explorer` Haiku).
- Codex: orchestrator per `.codex/config.toml`; agents = pinned profiles in `.codex/agents/`. Do not override pinned roles.
- Codex reads §§0, 1, 12, 13 first, then only the current handoff, the current PROGRESS checkpoint and the sections the task needs.
- Before delegating on Codex, read `docs/agent-orchestration.md`.

## 13. Shared harness

- Before edits: `node scripts/ai-edit-lease.mjs acquire <id>`; release with the same id. Never steal a lease.
- Risk sets the gates: **critical** = authz/isolation, PII, auth/files, money, data integrity, high-impact migration, concurrency. Critical changes get independent `security-engineer` review and positive/negative tests, whatever their size.
- Max two automatic repair attempts per failure, then stop and escalate.
- No automatic deploy, merge, production data change or destructive operation.
- Worker report: `STATUS: DONE | BLOCKED | NEEDS_REVIEW`, task, changes, validation, risks, next action. No pasted source or logs.
- Details (routing, assignments, handoff): `docs/agent-orchestration.md`, `docs/ai-harness.md`.
