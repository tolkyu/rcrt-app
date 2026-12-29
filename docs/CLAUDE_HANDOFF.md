# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-29 (phase 4.1 in work)

- Claude coordinates; Codex is on pause. Agents: Sonnet, effort medium. Only Claude edits this file.
- Merged: PR 90 to 181. Phase 3 is complete. Phase 4 has the owner's «go»; bonuses (4.1) first, then statistics.
- 4.1 slices are in [ADR-032](adr/032-bonuses-phase-4-1.md) §12. Done here: a1 to a4, d1, d2, Team Lead home. In work on separate branches: b (vacancy amount, reviewed), c1 (requests API), e (bonus parts, migration 0053). Next: c2, f, g, h, i.
- Next free: decision D319, question Q-296, capture 496 (496 to 498 belong to slice b), migration 0054.
- A new migration must have a later journal time than the one before it and a snapshot built on the final previous one: run `node scripts/check-migrations.mjs` after every merge of branches.
- Full redesign: after phase 6, before phase 7. Until then only usability defects.
- Demo clicks and deployment notes: closing entries of 3.6 and 3.7 in [PROGRESS](PROGRESS.md). Design: [ADR-030](adr/030-probation-phase-3-6.md), [ADR-031](adr/031-admin-force-move.md); stories: [phase-3-7](stories/phase-3-7.md).
- Moved to Phase 5: notices to people, settings screen for the reason lists (D298). A force move already stores its addressees (D300).
- `p3-s11-pr` holds the shared `node_modules`: never delete it.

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
