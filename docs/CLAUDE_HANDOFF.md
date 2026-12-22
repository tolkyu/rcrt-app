# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-22 evening (Phase 3.1 in progress)

- Claude coordinates, merges and now also runs the slices that Codex had (owner request 2026-12-22). Codex is stopped. Only Claude edits this file.
- Merged: PR 90 (S3), 91 (D195 copy), 92 (S1, S2, S4), 93 (S5a, S6, S7), 94 (S5b undo, D197 copy), 95 (S9 board read API), 96 (S13 vacancy Team Lead), 97 (S11 live updates). `main` is `fac8ab1e`. Last migration on `main`: 0036; S12 uses 0037.
- Owner decisions: D196 (items 1-20) and D197 (items 21-23).

| Slice            | Branch                   | Checkout           | State                                                                                         |
| ---------------- | ------------------------ | ------------------ | --------------------------------------------------------------------------------------------- |
| S8 card UI       | `tolkyu/p3-s8-card-ui`   | `c2a-create`       | Review fixes in progress. S10 and S12 wait for its final SHA                                  |
| S10 board UI     | `tolkyu/p3-s10-board-ui` | `p3-s10-board`     | In progress. Merge S8, then measure, test, security, performance and code review              |
| S12 «Мої задачі» | `tolkyu/p3-s12-my-tasks` | `pr55-finish-1213` | Review fixes done. Merge S8, add Team Lead mobile buttons, run E2E, capture Team Lead screens |
| S14              | -                        | -                  | Not started: move to another vacancy in the delete dialog; the ADR needs the event            |
| S15              | -                        | -                  | Not started: full E2E, Newman, gallery, `perf:check`, live Realtime server check              |

- Merge order: S8, then S12 and S10, then S14, S15.
- The owner accepted the screenshots: recapture only screens whose look changes.
- Deploy steps: run `pnpm storage:ensure`; set the Supabase Realtime option "private channels only"; run `pnpm realtime:drift`.
- `mutation-dialogs-host.test.ts` timed out twice in CI and never locally. PR 96 settles the held import at teardown, but the cause is not proven. The inner wait is now 3 s, so a new failure names the step.

## Working rules between the two lanes

- At most two open PRs. Merge only on green CI with a true merge commit.
- One build, browser or performance window at a time on this machine: `D:/recruiting-wt/.integration.lock`. Never remove the lock or the stack of the other lane.
- Do not touch `C:/Users/prwdi/orca/workspaces/recruiting-app/recruit`: it has uncommitted changes of unknown origin.

## Data the owner still has to give

| What                                           | Needed by        |
| ---------------------------------------------- | ---------------- |
| Polygraph addresses                            | Part 3.4         |
| Offer text, company name, logo                 | Part 3.5         |
| Mail domain and the person who manages its DNS | Launch (Phase 7) |

## Other open items

| #   | Item                                                                                                                                                         | Source                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| 1   | Vacancy history filters; `vacancy.cloned` outside the D137 allowlist                                                                                         | VAC-04-5 gaps           |
| 2   | Hydration gating for table rows and other non-form targets                                                                                                   | PERF-04                 |
| 3   | Candidate card has a 185 kB limit (D193), other routes 180 kB: new card UI must load lazily                                                                  | PERF-04                 |
| 4   | Not checked on real Android and iOS devices                                                                                                                  | PR 74 gap               |
| 5   | CI cause of the select keyboard flake is not proven                                                                                                          | PR 77                   |
| 6   | Confirm that candidate purge scrubs audit `after` free text (transfer/delete/merge reason)                                                                   | security note, Phase 5  |
| 7   | `SUPABASE_URL` in every Vercel env (CSP for files)                                                                                                           | release checklist       |
| 8   | A removed attachment object stays in storage until the purge job                                                                                             | security note, Phase 5  |
| 9   | API test sign-in got `MFA_CODE_INVALID` with a fresh code (PR 83 run, `main` run 51120475969); cause unknown. CI now lists rejected Auth requests on failure | CI                      |
| 10  | `verifyTotp` reports every Auth error as a wrong code, also a limit or an outage; needs a security-reviewed fix                                              | `server/auth/client.ts` |
