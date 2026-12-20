# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-20

- Claude coordinates and merges (owner, 2026-12-20). Claude and Codex work in parallel on separate branches. Only Claude edits this file.
- Merged: PR 83 (reject and withdraw at NEW, share), PR 84 (ADR-024, D194), PR 85 (attachments, migration 0034).
- All 36 Phase 3 questions are answered (D177-D192); D193 is the card budget (owner: «так, 185 КБ погоджував»), D194 the part 3.1 details. Next free decision D195, next free migration 0035.
- No Phase 3 code before the owner says «go phase 3». The slices and lanes are in [ADR-024](adr/024-pipeline-phase-3-1.md).
- Run `pnpm storage:ensure` in each environment after PR 85: it creates the private `attachment` bucket.

## Remaining work for Phase 2

| Order | Work                                                                                                             | Owner  | State                                                                                                                                                                                                                                   |
| ----- | ---------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `tolkyu/cand-merge-flag-ui` (merge duplicates, former-employee flag), checkout `D:/orca/recruiting-app/c2b-edit` | Codex  | No PR yet. Merge main; keep both sides in `components/candidates/candidate-card-view.tsx`; regenerate OpenAPI and Postman; run the remaining native cases, mobile card specs, Newman and captures; measure the card budget; open the PR |
| 2     | Phase 2 close: recapture combined card states, gallery, report, demo script, new copy for approval               | Claude | After 1                                                                                                                                                                                                                                 |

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
