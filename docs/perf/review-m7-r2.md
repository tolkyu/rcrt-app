# M7-R2 performance review

**Scoped PASS — no blocking performance finding in the reviewed diff.** Full M7 acceptance remains pending shared-screen QA, runtime UX/screenshots and hosted CI. This review does not establish PERF-02/PERF-03 timings or CLS.

- Task: M7/F11, PERF-04; MEDIUM complexity, standard risk; reviewed 2026-12-04 against `053991b`, branch `tolkyu/m7-r2`.
- Ownership: this report only, under coordinator lease `codex-m7-r2-20261203`. No source/test edits, build, server, browser, integration or benchmark execution by reviewer.
- Reviewed: six changed vacancy components, existing geometry assertions/scripts, [QA evidence](../qa-m7-r2.md), [code review](../review-m7-r2.md), applicable PRD budgets and M7 acceptance contract.

## Initial JavaScript

QA artifact `JaVv_QHNHWH9mlCv-AkSr`; one completed deterministic size evaluation, native exit **0**, all route caps pass. Values below are CLI-rounded decimal kB, not exact byte counts.

| Route                                 | Gzip initial JS | Cap    | Verdict |
| ------------------------------------- | --------------- | ------ | ------- |
| `/vacancies`                          | 173.33 kB       | 180 kB | PASS    |
| `/vacancies/new`                      | 181.52 kB       | 185 kB | PASS    |
| `/vacancies/[vacancyId]/edit`         | 182.1 kB        | 185 kB | PASS    |
| `/vacancies/[vacancyId]`              | 167.66 kB       | 180 kB | PASS    |
| `/vacancies/[vacancyId]/content/edit` | 169.79 kB       | 180 kB | PASS    |
| `/vacancies/request`                  | 162.07 kB       | 180 kB | PASS    |
| `/vacancies/positions`                | 163.55 kB       | 180 kB | PASS    |

Evidence: `.cache/m7-r2-qa-runtime/size.log`, `build-size-result.json`, `build.log` and `server-3100.json`. Build log reaches compilation, type/static checks and final route summary. Wrapper lost the build exit code (`buildExit: null`); it must not be reported as exit 0. The matching executable server and geometry passes corroborate artifact completion. The earlier PowerShell/native-stderr size interruption is retained in QA history; final recorded size exit is 0.

Read `scripts/client-size-config.mjs`: the measured work is unique initial page plus ancestor layout/template JS, gzip enabled, with each chunk glob required to resolve exactly once. Only create and own-draft edit receive the higher cap. CSS, deferred chunks and runtime latency are outside this measurement. No exact-byte arithmetic or bundle speedup claim is made.

## Geometry and loading

- One baseline/fixed DOM measurement pair at 1440×900: first-row Y **426 px → 294 px**, a **132 px** upward position change; toolbar height **188 px → 60 px**. Visible headers match. These are spatial coordinates, not elapsed time or a latency gain.
- Evidence: `.cache/m7-r2-qa-baseline-geometry.json`, `.cache/m7-r2-qa-fixed-geometry.json`, `.cache/m7-r2-qa-runtime/{baseline,fixed-geometry}.log`, `urgency-comparison-result.json`; measurement implementation `.cache/m7-r2-qa-geometry.mjs`.
- Script waits for real rows, inspector and fonts, validates a working saved session, and asserts equal viewport/visible headers plus upward movement. QA records coordinated same-session/data use on baseline R1 and fixed R2. The numeric artifacts do not independently fingerprint dataset identity. One pair supports this sampled layout only; no timing distribution or range was measured.
- Five unique desktop geometry cases pass: four initial passes plus the failed urgency case's focused successful recheck. Evidence: `.cache/m7-r2-qa-runtime/geometry.log`, `urgency-recheck.log`; assertions in `tests/e2e/vacancy-list-geometry.spec.ts`. Initial urgency failure was an ambiguous duplicate-title locator; UUID-scoped test repair preserved styling assertions and required no application rebuild.
- Covered: Admin/TL role columns and equal loading/loaded header geometry across 768/1024/1440/1920 widths; controlled single-line loading/loaded body height at Admin 1920; longest seed title capped at three lines with full text/title/focus at 1440; selected urgent surface and marker in both themes.
- Limitation: body parity is a controlled single-line case, not every variable-height row. Long-title wrapping can still make loaded rows taller than the single-line skeleton. This existed before R2; matching reduced cell padding adds no observed regression in the covered case. Neither those assertions nor the first-row comparison measure actual loading-transition CLS, mobile reflow or general runtime responsiveness.

## Source and blast radius

- Vacancy-local flex wrapping replaces the shared toolbar wrapper; no shared FilterBar implementation change. `UrgencyFilter` has only the vacancy-view consumer. Responsive widths use CSS; no resize observer, layout read loop or new viewport-dependent render branch.
- Search debounce, query keys/cache, previous-data retention, URL/filter/reset/Back handlers, preview prefetch and RSC hydration remain unchanged. No added fetch, effect, dependency, heavy import, animation or server/query work.
- Existing list memoization and bounded page of at most 100 items remain; R2 adds no unbounded rendering or reason for new virtualization/memoization.
- Desktop title clamping and native full-title attribute add no JS measurement; static urgency/selection shadows add no per-frame paint work. `urgentRow` also styles mobile cards, so the mobile list matrix remains required.
- Role/viewport column predicates, horizontal overflow, sticky actions and 22rem inspector remain. Matching loaded/skeleton padding and the shared table head are preserved. Toolbar wrapping and conditional reset can change height by viewport/filter state; full shared-screen and UX checks remain the appropriate gates.

## Benchmark checklist and self-check

- Checked errors/work: actual size route entries and exit status, completed build stages with exit-code limitation, executable artifact metadata, geometry outputs, initial failure and focused repair preserved.
- Repeatability/limiter: initial-size accounting is deterministic; one completed evaluation suffices per project checklist. Geometry is a single sampled layout pair, constrained by CSS wrapping/padding. No CPU/network throughput or timing limiter is inferred; timing repetitions/profiling are inapplicable to the claims made here.
- Checked budget/structure: source diff, relevant consumers, retained loading/cache/prefetch/navigation paths, bounded rows, no new lazy or mutation paths, no new motion/imports/comments/casts. Reviewer changed only this report; focused Markdown formatting and diff checks apply.
- Existing unit/lint/typecheck results are attributed to QA/code review, not rerun here. Shared-screen matrix is in progress; its collection count is not a pass count. Actual UX/screenshots and CI remain open.
- N/A for this report/diff: submit/idempotency, writes/rollback, editor lifecycle, audit labels, schemas, authz/PII, migrations, new lazy-chunk failures and server isolation rules; those paths are unchanged. No heavyweight validation was duplicated while QA owns execution.
- No deferred performance finding or source repair. Final acceptance belongs to the coordinator after the outstanding gates.
