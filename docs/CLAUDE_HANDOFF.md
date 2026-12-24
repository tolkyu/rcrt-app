# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-24 midday (3.1 closed, building 3.2)

- Claude coordinates and runs all lanes; Codex is stopped. Only Claude edits this file.
- Merged: PR 90 to 114. **Part 3.1 is closed** (PR 114, `a476baf2`, `main` run green). Last migration on `main`: 0040. The shared local stack has 0039.
- Owner decisions: D200 to D205. Open with the owner: company name for letters; two screen-reader names in the calendar («Вигляд календаря», «Ще 2 події, 24 грудня. Відкрити день»).
- Owner gallery: `D:/orca/recruiting-app/phase-3-gallery/index.html` (copy of `screenshots/phase-3` on `main`).

**Part 3.2** (slices of ADR-025 §15). On `main`: B0, M1c, D1a, D1b, E1a, E1b, E2a, E2b, E2c, C1a, C1b-1, B1a.

| Slice         | Branch                           | Checkout            | State                                                                                        |
| ------------- | -------------------------------- | ------------------- | -------------------------------------------------------------------------------------------- |
| C1b-2         | `tolkyu/p32-c1b2-calendar-grid`  | `c2a-create`        | PR 115, both reviews done                                                                    |
| B1b, B2a, B2b | `tolkyu/p32-b2b-reschedule`      | `pr55-finish-1213`  | Security and code review passed, findings fixed; held by the released list                   |
| B1c           | `tolkyu/p32-b1c-result`          | `c1-list-bootstrap` | Both reviews passed, small fixes in work; then one PR with B1b, B2a and B2b (migration 0041) |
| R1            | `tolkyu/p32-r1-card-read`        | `c1-list-bootstrap` | Started                                                                                      |
| W1            | `tolkyu/p32-w1-letters`          | `ba-p2-readiness`   | In progress (migration 0042 reserved)                                                        |
| T1            | `tolkyu/p32-t1-tasks`            | `pr55-finish-1213`  | In progress (migration 0043 reserved)                                                        |
| U1a, schedule | `tolkyu/p32-u1a-schedule-dialog` | `p3-s11-pr`         | Browser specs and images in progress; the result dialog waits for B1c and R1                 |

Next: U1a result dialog, U1b, U1c, U2, U3, Q1.

- Release steps are in `docs/ops/deploy-checklist.md`; `pnpm cron:schedule` is required before candidate email is switched on.
- The limit «200 ms» of the audit screen in `tests/perf/foundation.spec.ts` failed once with exactly 200 ms on `main` (run 51542370936); the next run was green.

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
