# Handoff — current state only

> **Rule:** latest checkpoint only (≤ ~60 lines). Move the old checkpoint to the top of `docs/archive/handoff-log.md` before rewriting.

## Session start (owner rule, 2026-11-23)

GitHub is the source of truth. Every session ends with all work pushed. Every new session starts with `git fetch`, then reads open PRs, their CI and this file on the remote. Compare them with the local worktrees before work.

## Checkpoint — 2026-11-30 late (Claude, stopped by the owner)

The owner interrupted a load test and asked for a handoff. Nothing runs: no agents, no lock, local Supabase stopped. Start by asking nothing: read this, check PR state, continue at Next.

**Owner rules in force:** Claude owns everything, including D117 and TASK B, until told otherwise. All subagents Sonnet medium, orchestrator Opus medium, passed explicitly. The owner objects to time spent on CI: no doomed runs, at most 2 open PRs, documentation in one PR, no long local load tests.
**Approvals:** design plan DQ-1..DQ-11 and palette. Merge on green CI: #5, #9, and the content of #4, #6, #8. The CI change (#10) was requested; merged 2026-12-01 as `7304221` on the owner's word («на все так»); the owner also ordered unattended night work, with merges on green CI.

| PR / branch                                  | State                                                                                                                                                                                                                                              |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`                                       | `40d4221` = PR #7 merged; its CI is green                                                                                                                                                                                                          |
| **#10** `ci/faster-pipeline` (worktree `ci`) | Parallel CI + M1 tests + `positions:358` fix (replaces #8). First run: 13 min instead of 56. All five E2E groups, performance, static, tests and secrets green. **Only `api-screens` red:** `test:api` assertion «one own entry and an older page» |
| **#9** `phase-2-d117` (worktree `d117`)      | D117 with review and QA fixes; draft; head `6b57a65`. Old-format CI was still running at stop                                                                                                                                                      |
| **#5** `docs/design-audit`                   | All documentation: D134–D149, design audit, plan, v2 errata, Sonnet medium config (replaces #4, #6). Last run was cancelled on purpose, not failed                                                                                                 |
| `design/m3-colour-tokens` (worktree `m3`)    | M3, stacked on D117, no PR. Unit, lint, types only; no build, E2E, axe or visual check yet                                                                                                                                                         |
| `phase-2-candidates` (worktree `c1`)         | Pushed. Uncommitted review fixes equal `origin/wip/c1-fixes` (tree hash compared)                                                                                                                                                                  |

## Next (in order)

1. **#10:** likely cause, not proven: the API suite relied on audit entries left by earlier E2E; in its own database the second page is missing. Make the API test create its own history; do not restore the ordering. Then green, the owner's word, merge.
2. **#5:** merge main; the short documentation path applies only after #10. Merge on green.
3. **Unit flake on D117 (blocks #9):** `content-availability.test.ts` and `content-initialization.test.ts` failed in 3 full unit runs on a loaded machine and passed alone. Cause unknown; a suspicion is cold lazy imports against the 1 s `waitFor`. Read the failing assertion first.
4. **#9:** merge main (new CI), mark ready, green, merge. 14 failures of the wide local E2E run have no baseline: CI decides.
5. **M3:** build, size, E2E of shared screens, axe, before/after views. Findings to carry: menu highlight and disabled literal (M5), `destructive-hover` (M5a), urgent background (M7), alias removal (M11).
6. M4 and later: `docs/ux/design-migration-plan.md`. Then C1 fixes with a fresh agent, VAC-01-2, TASK B, C2–C10, V4. Never start Phase 3 automatically.

## Open and unproven

- Watch list: `vacancies:378`, `vacancies-draft-close:268`, `vacancies-denial-back:219`, `positions:185`. New `positions:358` passed 118 of 120 locally; the two failures were not reproduced.
- Editor race (PR #7) is ProseMirror behaviour: loss of text on a blocked page is unlikely, not excluded.
- Plan correction: the contrast test is `tests/unit/vacancies/urgent-contrast.test.ts`.
- D150: one vertical filter (M7). Physical phone checks are the owner's.
- Baseline: 107 PNGs committed; the other captures were only in a temporary folder.
- Codex could not be told that D117 moved (no active run). Its worktree is untouched; do not run D117 there.
- Q-45, Q-52, Q-152; Cyrillic trigram on hosted Supabase before release; Phase 7 demo-video reminder.

## Run notes

- `corepack pnpm ...`; leases per worktree via `scripts/ai-edit-lease.mjs` (all of today's are released).
- Lock `D:/recruiting-wt/.integration.lock` is a directory; remove only your own. Worktrees need `.env` copied from `D:/recruiting-app` for browser runs; delete it afterwards.
- Start the local stack with `docker start` of the `supabase_*_hris-recruiting` containers; no migration or reseed.
- The gitleaks allowlist pins SHAs: true merge commits only.
