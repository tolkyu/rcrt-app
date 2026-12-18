# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-18 (branch 1 locally verified, hosted CI pending)

- Owner assigned Codex to finish the three remaining Phase 2 branches sequentially, then the closing gallery/report and Phase 3 architecture documents only. Use existing named checkouts; do not touch `C:/Users/prwdi/orca/workspaces/recruiting-app/recruit`.
- Verified GitHub main `0fcd7000`; PR 78-82 are merged. No open PR at this checkpoint before branch-1 publication. No main merge or deployment performed by this checkpoint.
- `tolkyu/cand-close-ui` in `D:/orca/recruiting-app/pr55-finish-1213` true-merged main as `ea99b608`. Source `c87f358a`, gallery/PROGRESS `fdc26cbd`: locally verified, independent security/code/performance reviews approved. Next: publish PR, require green full CI, true merge commit, update this handoff and PROGRESS before branch 2.
- Close/share lifecycle now retires private state and held work on actor/grant/access/application changes. Safe 409 feedback survives canonical refetch; delayed dialog loading retains the opening version. Original failures and separate repairs remain in ignored reports; no suppressed checks.
- PR [83](https://github.com/tolkyu/rcrt-app/pull/83) is open. First hosted run `50366158021`: 11 success, API bootstrap MFA 400 failure and downstream quality failure. Cause UNKNOWN; test-only allowlisted diagnostics `e2cdc34f` passed 23 tests/static checks and independent privacy review without changing authentication. Publish this diagnostic checkpoint and require a new green CI; do not call the MFA cause fixed or merge on the earlier local passes.
- Final build and all 26 size budgets pass: candidate card 178529, list 177337 gzip bytes, limit 180000. Final affected mobile 22/22 (11 session setups), desktop 11/11; four real captures inspected and gallery updated. Prior full desktop 170 passed/2 skipped and full mobile 167 passed/5 skipped each retained one stale failure, now corrected and passed in both affected runs. Historical skips remain unverified by the targeted continuation. Physical devices/manual AT not checked.
- Newman on unchanged server/contracts: 1018 scripts, 5875 assertions, zero failures. Scoped vacancy-options rewrite `164f29a0`: first cold PG17 Execution 140.833ms, wall 149.833ms, unchanged 150ms gate; 9 role budgets and 31 initial plus 2 separately repaired fixture cases pass. Original 194/165.796/203.619ms failures retained. These are source-bound executions, not a universal latency claim or a fabricated final full-suite rerun.
- Reports: `.cache/cand-close-ui-final-1218/final-c87/report.md`, `.cache/cand-close-ui-security-1218/terminal-c87f358a-review.md` and `query-164f29a0-review.md`. Disposable runtime, auth, listeners and singleton integration lock cleaned. Root checkout lease remains `codex-phase2-close-20261218-root` during publication; inspect status before editing.
- All 36 Phase 3 questions are answered (D177-D192). No Phase 3 code before owner says «go phase 3». Next decision D193; attachments owns migration 0034, next free 0035.

## Remaining ordered work

| Order | Branch / unchanged remote head                                                           | Existing checkout                                  | Remaining                                                                                                                                                                                                                                                                 |
| ----- | ---------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `tolkyu/cand-close-ui` (remote `11665d4f`, local `fdc26cbd` before this docs checkpoint) | `D:/orca/recruiting-app/pr55-finish-1213`          | PR, green full hosted CI, true merge, main checkpoint. Local validation above; do not claim CI before it runs.                                                                                                                                                            |
| 2     | `tolkyu/cand-merge-flag-ui` `daeca072`                                                   | `D:/orca/recruiting-app/c2b-edit`                  | Merge latest main; run changed card-actions expectations, build/180000-byte budget, card E2E, independent security review, screenshots 116/117, gallery/PROGRESS; PR, green CI, true merge. Not started in this checkpoint.                                               |
| 3     | `tolkyu/cand-attachments` `96220c05`                                                     | `D:/orca/recruiting-app/pr54-preview-privacy-1213` | Merge latest main; typecheck and full unit requested by owner, never-run attachments E2E, remaining card E2E/Newman, independent security review, screenshots/gallery/PROGRESS; PR, green CI, true merge. Run `pnpm storage:ensure` in each new environment. Not started. |
| 4     | Phase 2 closure                                                                          | after all three merges                             | Recapture affected combined card states, gallery, demo script and proposed new copy for owner; no premature Phase 2 completion.                                                                                                                                           |
| 5     | `docs/phase3-architecture` `3f1f4b07`                                                    | verify existing checkout before use                | Review incomplete docs against D177-D192, write `docs/adr/024-pipeline-phase-3-1.md` as small slices. Documents only.                                                                                                                                                     |

At most two open PRs. These branches overlap card actions, DTO and `messages/uk.json`; integrate sequentially and remeasure after every merge. New checkout copies require owner approval. Server enforces permissions; no PII in logs. Do not raise budgets or change PRD/stack without owner decision.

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
