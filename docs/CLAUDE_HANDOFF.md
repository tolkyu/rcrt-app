# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-20 night (Phase 2 closed, waiting for «go phase 3»)

- Claude coordinates and merges. Codex is stopped at its usage limit and will not auto-continue; when the owner resumes it, it reads the queued mail (PR 87 done, wait for an assignment). Only Claude edits this file.
- Merged: PR 83 (reject/withdraw at NEW, share), 84 (ADR-024, D194), 85 (attachments, migration 0034), 87 (former-employee flag, merge duplicates; Claude finished it), 88 (Phase 2 close: 107 recaptured card PNGs, [summary](phase-2-close.md)). No open PRs.
- Owner has to: approve copy proposals 1–7 in [phase-2-close](phase-2-close.md) (next decision D195), then say «go phase 3». No Phase 3 code before that. Slices and lanes: [ADR-024](adr/024-pipeline-phase-3-1.md). Next free migration 0035.
- Run `pnpm storage:ensure` in each environment: private `attachment` bucket.
- Local e2e/capture runs: checkouts may have `.env` with old 583xx ports; Playwright does not load `.env` (cv/photo specs need `SUPABASE_URL` exported). 5 candidate-list PNGs differ in height from fixture data, not recaptured.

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

| #   | Item                                                                                        | Source                 |
| --- | ------------------------------------------------------------------------------------------- | ---------------------- |
| 1   | Vacancy history filters; `vacancy.cloned` outside the D137 allowlist                        | VAC-04-5 gaps          |
| 2   | Hydration gating for table rows and other non-form targets                                  | PERF-04                |
| 3   | Candidate card has a 185 kB limit (D193), other routes 180 kB: new card UI must load lazily | PERF-04                |
| 4   | Not checked on real Android and iOS devices                                                 | PR 74 gap              |
| 5   | CI cause of the select keyboard flake is not proven                                         | PR 77                  |
| 6   | Confirm that candidate purge scrubs audit `after` free text (transfer/delete/merge reason)  | security note, Phase 5 |
| 7   | `SUPABASE_URL` in every Vercel env (CSP for files)                                          | release checklist      |
| 8   | A removed attachment object stays in storage until the purge job                            | security note, Phase 5 |
