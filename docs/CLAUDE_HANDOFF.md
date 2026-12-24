# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-24 morning (closing 3.1, building 3.2)

- Claude coordinates and runs all lanes; Codex is stopped. Only Claude edits this file.
- Merged: PR 90 to 111. PR 112 (calendar page) is in CI. Last migration on `main`: 0039, applied to the shared local stack.
- Owner decisions: D200 to D204. Open question to the owner: two texts with the name of the Team Lead («Очікує рішення тімліда: {name}», «Ви фіксуєте рішення за тімліда ({name}). …»).

**Part 3.1, closing.** One PR joins the three branches, then the owner gets one report with gallery and demo script.

| Branch                   | Checkout           | State                                                                                       |
| ------------------------ | ------------------ | ------------------------------------------------------------------------------------------- |
| `tolkyu/p3-1-closing`    | `pr55-finish-1213` | QA check done; vacancy Team Lead dialogs (UX §5) and expired undo (UX §2.8) in browser runs |
| `tolkyu/p3-1-perf`       | `c2b-edit`         | Done, `6b9a119c`                                                                            |
| `tolkyu/p3-1-addressees` | -                  | Done, `c3ca29a9`; needs a short security look (`entity_event` allowlist)                    |

**Part 3.2** (slices of ADR-025 §15). On `main`: B0, M1c, D1a, D1b, E1a, E1b, E2a, E2b, E2c, C1a.

| Slice | Branch                          | Checkout            | State                                                                                     |
| ----- | ------------------------------- | ------------------- | ----------------------------------------------------------------------------------------- |
| C1b-1 | `tolkyu/p32-calendar-page`      | `c3a-cv-upload`     | PR 112                                                                                    |
| C1b-2 | `tolkyu/p32-c1b2-calendar-grid` | `c2a-create`        | In progress; only 1.2 kB of first-load budget is left                                     |
| B1a   | `tolkyu/p32-b1a-close`          | `c1-list-bootstrap` | Two review blockers in work: undo to the current Team Lead, reason of a decline on behalf |
| B1b   | `tolkyu/p32-b1b-schedule`       | `c1-list-bootstrap` | Done, `e6d343f4`, not reviewed; held until the dialog of U1a exists                       |
| B1c   | `tolkyu/p32-b1c-result`         | `c1-list-bootstrap` | After B1a                                                                                 |
| B2a   | `tolkyu/p32-b2a-change`         | `ba-p2-readiness`   | In progress                                                                               |

Next: B2b, W1 (letters from the actions), R1, T1, U1a to U3, Q1.

- Release steps are in `docs/ops/deploy-checklist.md`; `pnpm cron:schedule` is required before candidate email is switched on.
- The D188 leak (reason of an earlier Team Lead visible after undo) is on `main` until B1a merges.

## Working rules between the two lanes

- At most two open PRs. Merge only on green CI with a true merge commit.
- One build, browser or performance window at a time on this machine: `D:/recruiting-wt/.integration.lock`. Never remove the lock or the stack of the other lane.
- Do not touch `C:/Users/prwdi/orca/workspaces/recruiting-app/recruit`: it has uncommitted changes of unknown origin.

## Data the owner still has to give

| What                                           | Needed by                    |
| ---------------------------------------------- | ---------------------------- |
| Polygraph addresses                            | Part 3.4                     |
| Company name for candidate letters             | Before the first real letter |
| Offer text, logo                               | Part 3.5                     |
| Mail domain and the person who manages its DNS | Launch (Phase 7)             |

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
| 11  | No separate limit for resends of one candidate letter                                                                                                   | ADR-025 §7.3.3          |
| 12  | `verifyMagicLink`, `exchangeCode`, `currentAccessToken` still collapse Auth errors                                                                      | `server/auth/client.ts` |
