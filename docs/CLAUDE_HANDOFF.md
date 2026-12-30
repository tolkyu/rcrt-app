# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-29 (phase 4.1, requests → parts → job)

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
- Do not touch `C:/Users/prwdi/orca/workspaces/recruiting-app/recruit`: it has uncommitted changes of unknown origin.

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
