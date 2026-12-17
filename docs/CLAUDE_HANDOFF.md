# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-17 (Phase 2 gallery merged, report sent to the owner)

- Merged since PR 72: 73 handoff docs, 74 flaky tests + mobile PDF «Відкрити», 75 application owner picker + vite 8.3.7 + CI Postgres from ECR Public, 76 transfer dialog UI + phone «Ще дії», 77 select keyboard test, 78 Phase 2 gallery (1000 PNGs) and design review fixes (`8fc6688e`).
- Owner decisions: D172 the picker preselects the acting user if eligible; D173 a Recruiter who picks a colleague may lose sight of the application; D174 the application owner does not change the candidate «Відповідальний».
- Design review: [phase-2-gallery-review](ux/phase-2-gallery-review.md). Item 17 stays as is (D155); item 9 was not reproducible; the copy of items 13, 16, 19 and 20 waits for the owner.
- No worker holds work. Next migration 0034; next decision D175.
- Phase 3 does not start before the owner says so.

## Phase 2 functions with an API but no UI

| #   | Function                                              | Source               |
| --- | ----------------------------------------------------- | -------------------- |
| 1   | Reject or withdraw an application at `NEW`            | CAND-03-4, D142      |
| 2   | Merge duplicates                                      | CAND-02-3, D156      |
| 3   | Set or clear «Колишній працівник»                     | CAND-05-1, D161      |
| 4   | Attachments other than the CV                         | CAND-01-3            |
| 5   | «Поділитися» on the candidate card (no API is needed) | UI-09-2              |

## Other open items

| #   | Item                                                                                                  | Source                 |
| --- | ----------------------------------------------------------------------------------------------------- | ---------------------- |
| 1   | Vacancy history filters; `vacancy.cloned` outside the D137 allowlist                                   | VAC-04-5 gaps          |
| 2   | Hydration gating for table rows and other non-form targets                                            | PERF-04                |
| 3   | Candidate card route 177.41 kB and list 177.25 kB of 180 kB: new card UI must load lazily              | PERF-04                |
| 4   | Not checked on real Android and iOS devices                                                           | PR 74 gap              |
| 5   | CI cause of the select keyboard flake is not proven                                                   | PR 77                  |
| 6   | Confirm that candidate purge scrubs audit `after` free text (transfer/delete/merge reason)             | security note, Phase 5 |
| 7   | `SUPABASE_URL` in every Vercel env (CSP for files)                                                    | release checklist      |
| 8   | Open Phase 3 questions in [OPEN_QUESTIONS](OPEN_QUESTIONS.md), sections Б, Г, Ґ and Д                    | CLAUDE.md §6           |
