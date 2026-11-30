# Handoff — current state only

> **Rule:** latest checkpoint only (≤ ~60 lines). Move the old checkpoint to the top of `docs/archive/handoff-log.md` before rewriting.

## Session start (owner rule, 2026-11-23)

GitHub is the source of truth. Every session ends with all work pushed. Every new session starts with `git fetch`, then reads open PRs, their CI and this file on the remote. Compare them with the local worktrees before work.

## Checkpoint — 2026-11-30 (Claude)

- **`main`:** PR #1 (vacancy block), #2 (CI privacy, Codex) and #3 (test stability, Codex) are merged; #3 is `7d3904b`. Check the `main` CI result on GitHub. Merge only with true merge commits: `.gitleaksignore` pins SHAs.
- **Ownership, confirmed by the owner 2026-11-30:**
  - **Codex:** D117 (rich-text fields in the vacancy create and draft forms), worktree `D:/orca/recruiting-app/d117-codex`, backup `origin/wip/d117-codex`. Remaining gates are in its checkpoint document. Then TASK B (numeric performance summary in CI).
  - **Claude:** candidates C1, worktree `D:/recruiting-wt/c1`, branch `phase-2-candidates`. ADR-021 is security APPROVED; migration `0017`, folding and seeds are committed; code and security review findings are being fixed.
- **`D:/recruiting-app`** (branch `phase-2`) holds an obsolete D117 attempt, backup `origin/wip/phase2-next`. Do not continue it.
- **Owner decisions:** D134–D149 (this PR). D149 allows 185 kB for the vacancy create and draft forms only.

- **Design audit (2026-11-30, owner request, docs only):** branch `docs/design-audit`, stacked on PR #4. Results: `docs/ux/design-audit.md`, `docs/ux/design-migration-plan.md`. Owner ruling: v2 governs the look, current decisions govern behaviour. Owner accepted DQ-1..DQ-11 (2026-11-30). M2 errata: `docs/ux/design-v2-errata.md`. No M3 code before D117 merges and the owner sees the palette.
- **CI flakes:** editor race fixed by PR #7 (merged). `positions.spec.ts:358` fixed in PR #8 (old test bounced back 20/20 after 3 s; new 118/120, two failures not reproduced). Watch: `vacancies:378`, `vacancies-draft-close:268`, `vacancies-denial-back:219`, `positions:185`.
- **Owner, 2026-11-30:** Claude owns D117 and TASK B until further notice; palette approved; merging #8, #4, #6, #5 and #9 is approved, each only with green CI. D117: PR #9, worktree `D:/recruiting-wt/d117`; 14 wide-run E2E failures there have no baseline yet, CI decides.
- **Agents (owner, 2026-11-30):** every subagent runs Sonnet at medium effort, the orchestrator Opus at medium. Agent files and CLAUDE.md §12 (D128) still need a config PR.

## Next (in order)

0. PR #7 CI, M1 tests, D117 (Codex), then M3.

1. C1: finish review fixes, then repositories, scope predicates, `GET /candidates`, `POST /candidates/search`, card and history API, list and card UI, QA, PR.
2. D117 PR from Codex.
3. VAC-01-2: apply the ADR-018/012 and SEC-CORE-07 errata from `docs/security/review-d137-history-values.md` first.
4. Candidates C2–C10, then V4. ROLE-07-1 stays queued. Never advance to Phase 3 automatically.
5. Open questions that do not block C1: Q-45, Q-52, Q-152. Before release, check Cyrillic trigram search on hosted Supabase.
6. Owner physical-phone checks remain open. Keep the Phase 7 demo-video reminder.

## Run notes

- `corepack pnpm ...`; each worktree has its own edit lease (`scripts/ai-edit-lease.mjs`).
- Heavy-test lock `D:/recruiting-wt/.integration.lock` is a directory (`mkdir`), shared with Codex; remove only a lock you created.
- Limits: 30 vacancy writes per user per minute, 30 sign-ins per IP per 15 minutes. Never delete rate-limit rows. The shared dev DB must not be migrated or reseeded without coordination.
- Merging another PR needs the owner's word. Audit exemption expires 2026-12-18.
