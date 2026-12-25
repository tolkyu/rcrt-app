# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-25 night (3.2 closing, 3.3 started)

- Claude coordinates and runs all lanes; Codex is stopped. Only Claude edits this file.
- Merged: PR 90 to 122. All slices of part 3.2 are on `main`. Last migration on `main`: 0043.
- Closing PR of 3.2: branch `tolkyu/p32-closing-docs` (documents, theme menu, task rows, D222, lazy card history).
- Decisions D214 to D223 were taken by recommendation; show them to the owner. Next free: D224, migration 0045.
- Owner gallery: `D:/orca/recruiting-app/phase-3-gallery/index.html` (copy of `screenshots/phase-3` on `main`).

**Part 3.3** (stories `docs/stories/phase-3-3.md`, ADR-026, slices in its section 12; both on `tolkyu/p33-stories`). Not merged.

| Slice        | Branch                      | Checkout            | State                           |
| ------------ | --------------------------- | ------------------- | ------------------------------- |
| R1, R2a, R2b | `tolkyu/p33-r2b-contract`   | `pr55-finish-1213`  | Reviews passed (migration 0044) |
| R6           | `tolkyu/p33-r6-handover`    | `c2a-create`        | In progress                     |
| R4, R3       | `tolkyu/p33-r4-r3-settings` | `c1-list-bootstrap` | In progress                     |
| R0           | `tolkyu/p32-closing`        | `ba-p2-readiness`   | In progress, ships with 3.2     |

Next: R10, R8, R12, R14, then R7, R9, R11, R13 one after another (shared card files), R15.

## Working rules between the two lanes

- At most two open PRs. Merge only on green CI with a true merge commit.
- One build, browser or performance window at a time on this machine: `D:/recruiting-wt/.integration.lock`. Never remove the lock or the stack of the other lane.
- Do not touch `C:/Users/prwdi/orca/workspaces/recruiting-app/recruit`: it has uncommitted changes of unknown origin.

## Data the owner still has to give

| What                                           | Needed by        |
| ---------------------------------------------- | ---------------- |
| Polygraph addresses                            | Part 3.4         |
| Offer text, logo                               | Part 3.5         |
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
