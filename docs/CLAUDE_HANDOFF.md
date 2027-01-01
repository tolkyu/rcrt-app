# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Local reconciliation — 2027-01-01, statistics a1

- Local base: live `origin/main` `48e8c4d4` (ADR-033/statistics stories) plus pushed CSV `9be2e113`, merged without committing. Both source checkpoints below are historical evidence, not current GitHub acceptance. Statistics a1 only; a2/UI remain unstarted. Migration 0053 is retained; next is 0054. No main merge, push or deployment.
- a1 is implemented locally in `D:/orca/recruiting-app/p42-codex-a1`, branch `codex/p42-statistics-a1`; the merge is intentionally uncommitted. Domain, scoped options/filter service, event-day credit, migration 0054 and perf fixtures are ready for coordinator review. Slice evidence and the capped fixture failure are recorded at the top of [PROGRESS](PROGRESS.md).
- Actual checks: type generation/typecheck, focused ESLint, 1,627 units, migration metadata, fresh disposable migration and N1 INCLUDE inspection passed. Unaffected integration: 22 passed, 1 explicitly excluded after a known fixture failure; the last full run was 21 passed / 1 failed. Options repository P95 is 79.16 ms on the 50k/65k perf seed (30 warm samples); this is not an HTTP or future quarter/year result. Independent review/security/QA and N0–N9 query-specific validation/pruning remain required.

## Checkpoint - 2026-12-29, evening (Claude hands over to Codex)

- The owner stopped Claude and gives the work to Codex. No Claude agent, test, build or temporary stack is running. All leases and locks of Claude are released. The hourly Orca automation "Wake coordinator" is off.
- Merged: PR 90 to 183. Phase 3 is complete. Phase 4 has the owner's «go»: bonuses (4.1) first, then statistics (4.2).
- On `main` from 4.1: position bonuses page, fixed amount per application, Team Lead home, migrations `0051` and `0052`. Plans: [ADR-032](adr/032-bonuses-phase-4-1.md) §12, [stories 4.1](stories/phase-4-1.md), [ADR-033](adr/033-statistics-phase-4-2.md), [stories 4.2](stories/phase-4-2.md).
- The `main` runs of PR 182 (52529417995) and PR 183 (52530199811) were not finished at the hand-over: check them first.
- Next free: decision D329, question Q-305, migration 0054, capture 503 (496 to 502 are reserved below).

**Branches with unmerged work (all on GitHub, no PR)**

| Branch                         | HEAD       | Checkout in `D:/orca/recruiting-app` | Content                                                                                         | State                                                                                         |
| ------------------------------ | ---------- | ------------------------------------ | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `tolkyu/p41-bonus-requests-ui` | `88accc09` | `p41-claude-b`                       | Slices b, c1, c2: vacancy amount, requests API and UI. Contains `tolkyu/p41-bonus-requests-fix` | Reviewed. QA is not finished. After the last merge only typecheck was run                     |
| `tolkyu/p41-bonus-job`         | `a8a5e1f1` | `p41-claude-d2`                      | Slice e with fixes (`16642935`), D326 and D327 (`6706517c`), slice f draft (`a8a5e1f1`)         | First two commits: no recorded test result, no review. Last commit: unfinished, untested      |
| `tolkyu/p41-bonus-list`        | `670f1066` | none                                 | Slice g1: `GET /bonus/parts`, `GET /applications/{id}/bonus`                                    | Security review approved; low findings below are open                                         |
| `tolkyu/p41-bonus-screens`     | `5bb73c13` | `p41-claude-c`                       | `tolkyu/p41-bonus-list` plus the start of slice g2 (sort by recipient, filter options)          | Last commit: unfinished, untested                                                             |
| `tolkyu/p41-bonus-core`        | `8fdcacfc` | none                                 | Slices b, c, e merged, without the last QA test fixes of `requests-ui`                          | 12142 unit and 680 integration tests passed. It is already inside `job`, `list` and `screens` |

**Order of work**

1. Requests PR, from `tolkyu/p41-bonus-requests-ui`. Left for QA: Newman (Bonus, Vacancies, Tasks), captures 496 to 498 (vacancy amount) and 499 to 502 (requests), gallery, a repeat of the request and vacancy E2E specs on the merged HEAD.
2. Parts PR, from commits `16642935` and `6706517c`: run the tests, code and security review, performance check. Slice f must not go into this PR before it is ready.
3. Slice f: daily job, cron route (404 without the secret), one-time launch. Lock order: rows in work first, then `app_setting FOR UPDATE`, then select again. Security review.
4. Slice g: low findings, then the screens. Then h1 (mark paid and undo), h2 (payout screen, Finance menu), i (CSV). Security review for f, h1, i; performance check for g, h, i.
5. Statistics 4.2: a1, a2, then b, c, d, e, g in parallel, then f, j, i, then h.

**QA already done for the requests branch (on `c0988548`, without `requests-fix`)**

- Build passed. `perf:size`: vacancy card 177.58 kB of 180, vacancy edit 184.15 of 185, candidate edit 178.96 of 180. Card layout shift is at most 0.0006.
- E2E specs that failed in the long shared run passed when repeated: admin and request specs on desktop and phone, vacancies (52 passed, 1 skipped), 7 isolated phone cases.
- Not solved: a temporary probe spec (decline, lost races, focus, toast, admin change and removal, roles, axe) timed out on desktop. The cause is unknown: the probe or the product. Files: `D:/recruiting-wt/claude-p41-qa-stack/zz-qa-probe.spec.ts` and `pw-probe/`.

**Open low findings of slice g1**

- Bonus terms for the owner need an own `bonus.read` grant in the vertical of the application (`server/services/bonus-parts.ts:137`).
- A Finance grant must never open parts on `/applications/{id}/bonus`.
- Cursor year 0000 must give 400 (`lib/schemas/cursor.ts:54`).
- The plan test must check the row count, a cursor page, `payoutMonth`, `positionId`, `recipientId` and Finance.
- Tests to add: 404 for a recruiter after a vertical move, merged and soft-deleted candidates, totals under filters.

**Scope of slice g2**

- Menu «Статистика», tab «Бонуси»: Recruiter, Head Recruiter, Finance, Admin; 404 for Team Lead, HR, Head HR. Totals, filters in the URL, sort by recipient (name, date, id) with a cursor for the Head Recruiter.
- «Бонус» block on the candidate card: lazy, prefetched, stable height (card is at 180.36 of 185 kB).
- Finance sees only «Статистика» and «Профіль» and gets no links to cards. Captures from 503.
- Agreed: totals use all filters except the state; default states are PLANNED and EARNED, all states with `payoutMonth`; dates ascend; the name is null for a deleted, merged or purged candidate.

**Warnings**

- `tolkyu/p41-bonus-job` has a newer `0053` than `list` and `screens`: keep the `job` version. Run `node scripts/check-migrations.mjs` after every merge of branches.
- D326: nobody except Admin marks «Пройдено» for an own candidate. Text row 41 of stories 4.1 §13 was shown to the owner without an objection.
- Docs that are behind: `docs/erd.md` §1.6 and §2.6 (still describe summary tables), 403 cells in `docs/authz-matrix.md`.
- `p3-s11-pr` holds the shared `node_modules`; `D:/recruiting-app` holds the main `.git`: never delete them.
- The owner's folder is `C:/Users/prwdi/orca/workspaces/recruiting-app/recruit`: fast-forward it to `main` after a merge if it is clean, change nothing else there.
- Full redesign: after phase 6, before phase 7. Until then only usability defects.
- Keep the short Ukrainian overview at the top of [PROGRESS](PROGRESS.md) current.
- Moved to Phase 5: notices to people, settings screen for the reason lists (D298). A force move already stores its addressees (D300).
- Deployment: count `OPEN` vacancies with all places taken (expected 0), then migrations `0049` and `0050` outside working hours.

### Preserved CSV branch checkpoint

### Checkpoint - 2026-12-29 (phase 4.1, requests → parts → job)

- Objective: finish bonuses (4.1), then statistics. Phase 3 is complete; Phase 4 has the owner's go. The previously recorded merged baseline is PR 90–181; PRs 185 and 186 below are **open**, not merged.
- Codex coordinates this checkpoint under lease `codex-p41-job-handoff`; assigned workers edit only their owned files. Resume in `D:/orca/recruiting-app/p41-claude-d2`, branch `codex/p41-bonus-job-finish`, local and remote HEAD `edbee2d5`. Verify branch, dirty paths, lease and GitHub before continuing.
- Slices/dependencies: [ADR-032](adr/032-bonuses-phase-4-1.md) §12; stories: [phase-4-1](stories/phase-4-1.md). Earlier baseline includes a1–a4, d1, d2 and Team Lead home.

| Slice                                              | Current implementation and actual validation                                                                                                                                                                                                                                                                                                                                                                                        | Remaining gate                                                                                                                                                   |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| b, c1, c2: vacancy amounts and requests            | [PR 185](https://github.com/tolkyu/rcrt-app/pull/185), ready, `2f403852`; 178 focused integration tests; request gallery captures 496–502. Draft CI [52543277580](https://github.com/tolkyu/rcrt-app/actions/runs/52543277580) passed with draft-only skips. Ready CI [52550314581](https://github.com/tolkyu/rcrt-app/actions/runs/52550314581): static, unit, integration, desktop/mobile/admin E2E and dev-ui passed at recheck. | Performance, API/screens and request desktop/mobile E2E still running; full green CI required before merge.                                                      |
| e: bonus parts and guards, migration 0053          | [PR 186](https://github.com/tolkyu/rcrt-app/pull/186), **draft stacked on PR 185** (`tolkyu/p41-bonus-requests-ui`); guard fixes `4aea7ace`, static fixes `5dc0eb75`, `5b0ff23f`; 211 focused integration tests and independent review. Current HEAD `5b0ff23f`; [52552477669](https://github.com/tolkyu/rcrt-app/actions/runs/52552477669) static/secrets passed, unit/integration running.                                        | Finish CI; after 185 merges, reconcile stack/base and run ready/full gates. Draft skips do not satisfy final gates.                                              |
| f: daily earning, cron, one-time launch and screen | Commit `9be41462` on local+remote `codex/p41-bonus-job-finish`, integrated with 186 fixes at `edbee2d5`; 16 DB, 27 UI unit and 22 browser tests passed; axe/captures 504, generated OpenAPI/Postman. One-time launch safety validated.                                                                                                                                                                                              | No PR: both slots occupied. After prerequisites land, reconcile base/generated files, open PR and complete hosted gates. Local results are not merge acceptance. |
| g1: scoped parts list and application bonus API    | In progress in `D:/orca/recruiting-app/p41-codex-g1`.                                                                                                                                                                                                                                                                                                                                                                               | Finish implementation, security/performance review and focused validation before integration.                                                                    |

**Resume order**

1. Recheck 185's full ready CI; merge only when green and authorized, with a true merge commit. Then reconcile 186 against main, validate migration order and finish its ready/full gates before merging.
2. Once a PR slot is free and c2/e prerequisites are integrated, reconcile and submit f; regenerate OpenAPI/Postman after API merges. Continue g1 in its isolated worktree, serializing shared verification.
3. After g1: g2 (cards and «Статистика» → «Бонуси») and h1 (mark paid/undo API); then h2 (selection, dialogs, Finance menu), i (CSV), and final bonus acceptance. Statistics follows bonuses. Required security/performance and merge/V-block gates remain in force.

- Capture 503 is reserved for g2; 504 belongs to f; coordinate new captures from 505. Next migration is 0054. Reconcile decision/question allocation with the coordinator before assigning numbers; the old D319/Q-296 checkpoint is stale against later code references (including D326).
- A new migration must have a later journal time than its predecessor and a snapshot built on the final previous one: run `node scripts/check-migrations.mjs` after every branch merge.
- Full redesign: after phase 6, before phase 7. Until then only usability defects.
- Demo clicks and deployment notes: closing entries of 3.6 and 3.7 in [PROGRESS](PROGRESS.md). Design: [ADR-030](adr/030-probation-phase-3-6.md), [ADR-031](adr/031-admin-force-move.md); stories: [phase-3-7](stories/phase-3-7.md).
- Moved to Phase 5: notices to people, settings screen for reason lists (D298). A force move already stores its addressees (D300).
- `p3-s11-pr` holds shared `node_modules`: never delete it.

**Left over**

| Item                                                                                          | Where                                |
| --------------------------------------------------------------------------------------------- | ------------------------------------ |
| Vacancy create and edit have about 1.1 kB of bundle room; the leave guard (1.6 kB) could move | PROGRESS, bundle room step 1         |
| Count error, loading and not-found chunks in the size check: four routes would exceed         | `tolkyu/perf-segment-chunks` (local) |
| Screening walk E2E can get 429 next to other specs                                            | `candidates-pipeline.spec.ts`        |
| Newman needs a fresh seed for each run                                                        | `tests/postman`                      |
| Calendar scrolls 38 px more than needed at 1440 x 900                                         | PR 156                               |
| axe `aria-hidden-focus` while a desktop card menu is open                                     | PROGRESS 3.7                         |
| A clone card reads its source with up to three extra queries                                  | `server/services/vacancy.ts`         |
| `candidate-offer.spec.ts` fails if it runs after `candidates-board.spec.ts` on one database   | PROGRESS 3.7                         |

## Working rules between the two lanes

- At most two open PRs. Merge only on green CI with a true merge commit.
- One build, browser or performance window at a time on this machine: `D:/recruiting-wt/.integration.lock`. Never remove the lock or the stack of the other lane.

## Data the owner still has to give

| What                                           | Needed by        |
| ---------------------------------------------- | ---------------- |
| Real polygraph addresses                       | Launch           |
| Mail domain and the person who manages its DNS | Launch (Phase 7) |

## Other open items

| #   | Item                                                                                                                                                                                                  | Source                      |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 1   | Vacancy history filters; `vacancy.cloned` outside the D137 allowlist                                                                                                                                  | VAC-04-5 gaps               |
| 2   | Hydration gating for table rows and other non-form targets                                                                                                                                            | PERF-04                     |
| 3   | Candidate card has a 185 kB limit (D193), other routes 180 kB: new card UI must load lazily                                                                                                           | PERF-04                     |
| 4   | Not checked on real Android and iOS devices                                                                                                                                                           | PR 74 gap                   |
| 5   | Enter pressed while a select replaces its static trigger was lost; fixed 2026-12-29. A second case, focus on a wrong option in the phone force move spec (`main` run 52410999318), was not reproduced | PR 77, `select-content.tsx` |
| 6   | Confirm that candidate purge scrubs audit `after` free text (transfer/delete/merge reason)                                                                                                            | security note, Phase 5      |
| 7   | `SUPABASE_URL` in every Vercel env (CSP for files)                                                                                                                                                    | release checklist           |
| 8   | A removed attachment object stays in storage until the purge job                                                                                                                                      | security note, Phase 5      |
| 9   | The local Auth server sometimes answers 500 to a TOTP challenge; the app repeats it once (PR 109). The cause is unknown; CI now prints the server error                                               | CI                          |
| 10  | Phone candidate card LCP is 2.45-2.47 s of 2.5 s: the name appears only after the client read-access check; needs a design and a security review                                                      | Phase 7                     |
| 12  | `verifyMagicLink`, `exchangeCode`, `currentAccessToken` still collapse Auth errors                                                                                                                    | `server/auth/client.ts`     |
