# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-17 (stopped by the owner because of usage limits)

- All workers and subagents are stopped. All work is pushed; no PR is open except the one that carries this file.
- Merged today: 78 Phase 2 gallery, 79 handoff, 80 D175, D176 and the Phase 3 question list, 81 decisions D177–D192.
- The owner answered all 36 Phase 3 questions. Phase 3 code starts only after Phase 2 is closed and the owner says «go phase 3».
- D176: the five Phase 2 functions below are finished before Phase 3.
- Next decision D193. Migration 0034 is used on `tolkyu/cand-attachments`; next free 0035.

## Unfinished branches (wip, pushed, no PR, no security review yet)

| Order | Branch and head                        | Scope                                                                                          | Passed                                                                                                                                         | Not done or not proven                                                                                                                                                                                                                                        |
| ----- | -------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `tolkyu/cand-close-ui` `11665d4f`      | Reject/withdraw at `NEW` (CAND-03-4), «Поділитися» (UI-09-2), new `GET /rejection-reasons`     | typecheck, lint, unit 2989, new E2E 18/18, card 177.22 kB                                                                                      | One plans timing check failed (194 ms, budget 150 ms, filter options), not rechecked. The last commit (icon-only share on a phone) has no typecheck, build or tests; its two phone shots are old. PROGRESS, gallery index, other card E2E and Newman not done |
| 2     | `tolkyu/cand-merge-flag-ui` `daeca072` | Former-employee flag (CAND-05-1), merge duplicates (CAND-02-3)                                 | typecheck, lint; before the last header change also unit 7504, integration, card E2E, card 178.06 kB                                           | After that change three card-actions unit expectations were edited but not run; E2E and size not rerun. Screenshots 116/117, gallery and PROGRESS not done                                                                                                    |
| 3     | `tolkyu/cand-attachments` `96220c05`   | Attachments, server and UI (CAND-01-3), migration 0034, permission `candidate.file.remove_any` | unit of candidates 1154, build, card 177.79 kB; integration 525/526, the failed privilege expectation then fixed and `candidates-schema` 58/58 | Its E2E spec was never run. Full unit had 14 failures from old fixtures, fixed but only the candidates folder rerun. Screenshots, gallery and Newman not done. Each environment needs `pnpm storage:ensure` for the new bucket                                |
| 4     | `docs/phase3-architecture` `3f1f4b07`  | Design docs aligned with D177–D192                                                             | —                                                                                                                                              | Unreviewed and possibly incomplete: the architect was stopped in the middle. ADR-024 (part 3.1 design and slice plan) is not started                                                                                                                          |

## Next steps

1. Finish branch 1, then 2, then 3: merge main, close the gaps in the table, independent security review, PR, green CI, merge. At most two open PRs.
2. All three edit the candidate card actions, the card DTO and `messages/uk.json`: expect conflicts. Each branch alone is near the 180 kB card budget, so measure the size again after every merge.
3. New copy of these branches needs the owner's approval.
4. Recapture the changed card shots, then send the Phase 2 closing report.
5. Review the design docs and write ADR-024.

## Data the owner still has to give

| What                                           | Needed by        |
| ---------------------------------------------- | ---------------- |
| Polygraph addresses                            | Part 3.4         |
| Offer text, company name, logo                 | Part 3.5         |
| Mail domain and the person who manages its DNS | Launch (Phase 7) |

## Other open items

| #   | Item                                                                                       | Source                 |
| --- | ------------------------------------------------------------------------------------------ | ---------------------- |
| 1   | Vacancy history filters; `vacancy.cloned` outside the D137 allowlist                       | VAC-04-5 gaps          |
| 2   | Hydration gating for table rows and other non-form targets                                 | PERF-04                |
| 3   | Candidate card route 177.41 kB and list 177.25 kB of 180 kB: new card UI must load lazily  | PERF-04                |
| 4   | Not checked on real Android and iOS devices                                                | PR 74 gap              |
| 5   | CI cause of the select keyboard flake is not proven                                        | PR 77                  |
| 6   | Confirm that candidate purge scrubs audit `after` free text (transfer/delete/merge reason) | security note, Phase 5 |
| 7   | `SUPABASE_URL` in every Vercel env (CSP for files)                                         | release checklist      |
