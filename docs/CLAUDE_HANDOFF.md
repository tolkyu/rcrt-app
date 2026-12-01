# Handoff — current state only

> **Rule:** latest checkpoint only (≤ ~60 lines). Move the old checkpoint to the top of `docs/archive/handoff-log.md` before rewriting.

## Session start (owner rule, 2026-11-23)

GitHub is the source of truth. Every session ends with all work pushed. Every new session starts with `git fetch`, then reads open PRs, their CI and this file on the remote. Compare them with the local worktrees before work.

## Checkpoint — 2026-12-01 02:15 (Claude, unattended night work)

**Owner orders in force:** work alone all night, continue after a limit reset; merge on green CI; at most 2 open PRs; no doomed runs; all subagents Sonnet medium, passed explicitly; Claude owns everything, including the former Codex tasks; never start Phase 3.

Merged: #10 parallel CI, #5 documentation, #9 D117, #11 M3 colours, #12 C1 schema, #14 candidate read API (`main` = `138bc64`). Closed as superseded: #4, #6, #8, #13.

| Work                              | Where                     | State                                                                                                                                                                             |
| --------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M4 Inter and type scale           | `m4`, `design/m4-inter`   | Agent running. Contains the closed #13 (skeletons, dev-ui job in CI). Skeleton widths must come from invisible label text, not font-measured numbers: Linux CI showed 18 failures |
| E2E flake `vacancies-draft-close` | `flakes`, `fix/ci-flakes` | Agent running. Cause unknown. The branch also starts the local stack a second time after a failed start                                                                           |
| `main` history                    |                           | `5fc8701` failed on the Supabase start, `acf20d6` on that flake; not proven to be product defects                                                                                 |

## Next (in order)

1. Finish the flake, PR, merge. 2. M4 PR, merge. 3. M5a, M5b, M6 per `docs/ux/design-migration-plan.md`. 4. In parallel, server only: candidate card and history API (STORY-CAND-04-2). Candidate UI after M6. 5. VAC-01-2, TASK B, C2 and later.

## Lessons and notes

- `pnpm test:api` and dev-ui run only in CI: check that CI data covers new cases before pushing. CI now seeds demo candidates.
- After a bulk candidate load run `VACUUM`: the GIN pending list hides the search indexes (ADR-021).
- C4 gate (position and team-lead trigger, deadlock and isolation tests): `docs/security/c1-schema-review.md`.
- Open for the owner: probation `daysLeft` rule and the `poolOnly` refusal (ADR-021 errata). M9: the create footer shows its loading reason for about a second at 1440. The hryvnia sign is not in the chosen Inter subsets.
- Watch: `vacancies:378`, `vacancies-denial-back:219`, `positions:185`, `dialog.spec:372`.
- D150: one vertical filter (M7). Physical phone checks are the owner's. Q-45, Q-52, Q-152; hosted Cyrillic trigram check before release; Phase 7 demo videos.
- Lock `D:/recruiting-wt/.integration.lock` is a directory; remove only your own. Browser runs need `.env` copied from `D:/recruiting-app`. True merge commits only.
