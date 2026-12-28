# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-28, 22:40 (part 3.6 closing)

- Claude coordinates; the owner keeps Codex on pause until part 3.6 is closed. Agents: Sonnet, effort medium. Only Claude edits this file.
- Merged: PR 90 to 173. The last PR of part 3.6 is `tolkyu/p36-s16-final` (tasks, D295, demo people, E2E, captures 449 to 469).
- Next: merge it on green CI, then the phase 3 report to the owner. Phase 4 starts only after the owner's «go».
- Next free: decision D296, question Q-275, capture 470.
- Demo clicks and deployment notes: closing entries in [PROGRESS](PROGRESS.md). Design: [ADR-030](adr/030-probation-phase-3-6.md); stories: [phase-3-6](stories/phase-3-6.md).
- Checkouts in use: `p36-claude-s16`, `p36-claude-w3`. `p3-s11-pr` holds the shared `node_modules`: never delete it.

**Left over**

| Item                                                                                          | Where                                |
| --------------------------------------------------------------------------------------------- | ------------------------------------ |
| Vacancy create and edit have about 1.1 kB of bundle room; the leave guard (1.6 kB) could move | PROGRESS, bundle room step 1         |
| Count error, loading and not-found chunks in the size check: four routes would exceed         | `tolkyu/perf-segment-chunks` (local) |
| Screening walk E2E can get 429 next to other specs                                            | `candidates-pipeline.spec.ts`        |
| Newman needs a fresh seed for each run                                                        | `tests/postman`                      |
| Calendar scrolls 38 px more than needed at 1440 x 900                                         | PR 156                               |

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

| #   | Item                                                                                                                                                    | Source                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 1   | Vacancy history filters; `vacancy.cloned` outside the D137 allowlist                                                                                    | VAC-04-5 gaps           |
| 2   | Hydration gating for table rows and other non-form targets                                                                                              | PERF-04                 |
| 3   | Candidate card has a 185 kB limit (D193), other routes 180 kB: new card UI must load lazily                                                             | PERF-04                 |
| 4   | Not checked on real Android and iOS devices                                                                                                             | PR 74 gap               |
| 5   | CI cause of the select keyboard flake is not proven                                                                                                     | PR 77                   |
| 6   | Confirm that candidate purge scrubs audit `after` free text (transfer/delete/merge reason)                                                              | security note, Phase 5  |
| 7   | `SUPABASE_URL` in every Vercel env (CSP for files)                                                                                                      | release checklist       |
| 8   | A removed attachment object stays in storage until the purge job                                                                                        | security note, Phase 5  |
| 9   | The local Auth server sometimes answers 500 to a TOTP challenge; the app repeats it once (PR 109). The cause is unknown; CI now prints the server error | CI                      |
| 10  | Phone candidate card LCP is 2.45-2.47 s of 2.5 s: the name appears only after the client read-access check; needs a design and a security review        | Phase 7                 |
| 12  | `verifyMagicLink`, `exchangeCode`, `currentAccessToken` still collapse Auth errors                                                                      | `server/auth/client.ts` |
