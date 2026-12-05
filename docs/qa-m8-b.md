# M8-B QA checkpoint

2026-12-05. MEDIUM complexity / standard visual risk. PRD VAC-01, UI-04, SHOT-01..03; M8/F10. QA worker shares root lease `codex-m8-positions-20261205`. No nested agents, build, server restart, commit or push.

## Scope and execution boundary

- Owned: this report, ignored `.cache/m8b-qa-*`; geometry-spec changes require root approval. Preserve other edits. Checkout HEAD `1a86530`; initial dirty scope: `app/globals.css`, positions view/rows, positions geometry spec.
- Server A: sibling `m8-detail`, port3100, root-reported PID18592, unchanged positions artifact. Used only for a temporary DOM/CSS prototype. This is **not actual B implementation acceptance**. M8-A's completed 1182 PASS / 94 SKIP ledger is separate and was not repeated.
- Shared lock atomically acquired/released for `M8-B worst-name before prototype`, owner `codex-m8-runtime-20261205`, 14:17 UTC, ten-minute limit. All contexts/browser closed normally. No session renewal needed; updated Admin storage persisted by the probe. API mutations aborted; no DB writes/reset/reseed or rate-limit deletion.
- Tool: Codex / configured Sol Medium, PowerShell + `corepack pnpm exec tsx`. Token/cost totals unavailable. No speed/cost claim.

## Worst-case prototype: FAIL before repair

Canonical `positionNameSchema` (80 characters) and `verticalNameSchema` (50) validated unbroken Ukrainian names. Read-only GET document/API response masks supplied these names to root's existing temporary layout probe. Only operational harness edit: browser launch moved after successful schema imports, avoiding an orphan if import resolution fails. `M8_B_WORST=1`, `M8_B_WRAP=0`.

| Viewport | Local horizontal overflow | Document overflow | Result |
| -------- | ------------------------: | ----------------: | ------ |
| 320×568  |                     104px |               0px | FAIL   |
| 390×400  |                      34px |               0px | FAIL   |
| 767×320  |                       0px |               0px | PASS   |
| 1024×900 |                       0px |               0px | PASS   |

All four cases: 16 action targets ≥44×44, initial target-size axe violations0, ordinary-scroll hit failures0, forward Tab16/16 with failures0. Mobile reverse Tab16/16 with failures0. The failure is internal horizontal scrolling; checking document width alone misses it. Root was notified before any product/test repair or proposed wrap flag.

Private original evidence in sibling `m8-detail/.cache/m8-runtime/`: `positions-worst-before-results.json`, `positions-worst-before-run.log`, `positions-layout-probe1.mjs`. Initial normal-data seven-size prototype results remain separate and unchanged.

Root then approved repair probe1, `M8_B_WRAP=1`, on the same dataset. **PASS4/4**: local overflow0 at every size, no target/axe/hit-test regression, all16 forward destinations clear and all16 reverse destinations clear on mobile. Original artifacts preserved; after evidence: `positions-worst-wrap-fix1-results.json` and `positions-worst-wrap-fix1-run.log`. Named lock acquired/released at14:19 UTC; no product source edited by QA. Root subsequently applied the heading wrap class. Fresh actual B evidence remains required.

## Actual B inventory and proposed gates

Collection only, **170 cases collected / none executed on B**. Evidence: ignored `.cache/m8b-qa-inventory/{collection,counts}.json`. Geometry repeats the explicitly configured sizes in both inherited projects; count them honestly, do not call duplicates distinct geometries.

| Spec                                 | Projects         |   Cases |
| ------------------------------------ | ---------------- | ------: |
| `positions.spec.ts`                  | desktop + mobile | 17 + 17 |
| `positions-screens.spec.ts`          | desktop + mobile | 30 + 30 |
| `positions-target-geometry.spec.ts`  | desktop + mobile | 36 + 36 |
| `settings-vacancy-open-work.spec.ts` | admin desktop    |       4 |

Route/component and `positionsEntry` searches identify only the three positions specs as direct consumers. The settings spec has no positions route/component/text; retain it as root-requested related open-work regression. Full-screen inventory covers grouping/filter URL history, mutations and focus fallback, pending/stale/MFA/access loss, empty/error/retry, dialogs and captures.

Root-approved additions now present: local `scrollWidth <= clientWidth` in initial geometry; four schema-bounded unbroken-name response-mask cases at320/390/767/1024, including local/document width and ordinary reachability. Masks are asserted visible; mutation requests are aborted and asserted absent. Existing geometry covers seven viewport sizes, initial axe/footer separation, both target dimensions, forward/reverse Tab, ordinary scroll and four bounded-dialog scroll-lock/focus cases. No centered-scroll rescue or relaxed threshold. Typecheck, focused ESLint and Prettier PASS. TypeScript frozen and root notified before its production build.

Actual B browser execution waits for a fresh build and root-owned B server GO. Then run all shared-screen cases serially under the shared lock, preserve failures and focused repairs, inspect required mobile light/dark and desktop evidence. Build/size, independent reviews and actual artifact evidence remain open. Physical-phone acceptance remains a separate hardware gate.

## Code quality (thermo-nuclear)

Schema-valid group heading overflow passed the first temporary wrap repair; root owns the source repair/review. No new structural finding from the bounded inspected diff; no QA approval of the unbuilt implementation. `positions-view.tsx` already exceeds400 lines; slice wraps existing content without a new state/handler abstraction. Full tracked diff after QA additions:330 insertions/98 deletions. Root notified that combined churn slightly exceeds the approximate400-line slice target and geometry file growth needs review. No assertions removed to meet a size target.

## Engineering self-check

- Checked: ownership/lease boundary, initial HEAD/dirty scope, shared lock, private logs, API mutation aborts, canonical validation, normal browser cleanup, preserved failure evidence and separate A/B ledgers.
- Checked: inventory collected without browser/server startup. Only approved geometry test additions; no accidental screenshots/tsconfig changes or full-suite repetition. Root-reported static/47-unit passes are inherited evidence, not rerun by this worker.
- Checked: additions pass typecheck (explicit exit0), focused ESLint and Prettier. Initial collection decoding corrected for PowerShell UTF-16 redirection; final collection is UTF-8. No application repair attempt spent on this operational issue.
- Pending: fresh B build/size and actual B E2E/visual gates. This checkpoint cannot close F10.
- N/a: submit/idempotency, editor, cache mutation, API authorization, database schema and lazy-code changes; this diagnostic changes none of them. Existing flows remain in the required full positions matrix.
- Checked: deslop/no-comments review: no new comments, `any`, casts, suppressions or duplicate domain rules;0 comments removed,0 HOLD/MUST KILL findings. Prototype provides failing-before/passing-after evidence. Actual React regression remains pending; product repair cap belongs to root.
