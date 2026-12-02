# Handoff — current state only

> **Rule:** latest checkpoint only (≤ ~60 lines). Move the old checkpoint to the top of `docs/archive/handoff-log.md` before rewriting.

Completion labels and remaining scope: [confirmed delivery boundaries, 2026-12-02](DELIVERY_STATUS.md). Read this reconciliation before carrying historical `pending` labels into new work; the product checkpoint below retains its recorded ownership.

## Session start (owner rule, 2026-11-23)

GitHub is the source of truth. Every session ends with all work pushed. Every new session starts with `git fetch`, then reads open PRs, their CI and this file on the remote. Compare them with the local worktrees before work.

## Checkpoint — 2026-12-01 20:30 (Claude coordinator)

**Owner orders in force:** work unattended, continue after a limit reset; Claude and Codex work in parallel without double work (2026-12-01); one owner per file, GO before each slice; merge only on green, by the coordinator; at most 2 open PRs (one each); no doomed CI runs; Claude subagents Sonnet medium, explicitly; never start Phase 3.

Merged on 2026-12-01: #10, #5, #9 (D117), #11 (M3), #12, #14, #21 (candidates: schema, list, card, history, D146 scope fix), #15, #16 (dead row menu), #17 (M4 Inter), #18 (TASK B, Codex), #20 (M5), #22 (M6). `main` = `34c55bf`.

| Work                                                  | Owner        | Where                                                               | State                                                                                             |
| ----------------------------------------------------- | ------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| M7 vacancies list, D150                               | Claude agent | `D:/recruiting-wt/m7`, `design/m7-list`                             | running                                                                                           |
| M10 settings, profile, auth                           | Claude agent | `D:/recruiting-wt/m10`, `design/m10-settings` (base M5, merge main) | running                                                                                           |
| VAC-01-2 A, `PATCH /vacancies/{id}/fields`, ADR-022   | Codex 1      | `D:/orca/recruiting-app/vacancy-published-fields`                   | integration tests pending. Coordinator regenerates openapi and Postman. Then slice B, separate GO |
| HYDRATION-FIX-1 (conditions, urgency, headers, Clear) | Codex 2      | `D:/orca/recruiting-app/vacancy-hydration-fix`                      | diff read and accepted in structure; needs early import, browser proof and timing numbers         |

## Next (in order)

1. PRs as they get ready: Codex slot (A or hydration), Claude slot (M10, then M7). 2. M8 card, request, positions (after hydration merges), M9 forms, M11 clean-up. 3. Candidate list and card UI (M6 is merged, so it may start; navigation item and Ukrainian copy from STORY-CAND-04-1/2). 4. C2 and later (after Codex releases `server/events`, `server/audit`). 5. VAC-01-2 B.

## Lessons and notes

- A stopped agent can leave the shared lock: check the owner file and the processes, then remove only a dead lock of your own agent. One heavy phase at most 10 minutes. Never kill processes by name (an agent killed every chrome.exe once). Never `git stash` (shared stack).
- Delete `.next` before a build whose result you report: a stale build gave two false failures.
- `pnpm test:api` and dev-ui run only in CI. CI seeds demo candidates. After a bulk candidate load run `VACUUM` (GIN pending list).
- Local sign-in limit: 30 per 15 minutes per IP, reuse one sessions run.
- CI downloads (Supabase images, browser) retry; a red group that never reached a test may be re-run alone.
- Lost presses before hydration: never render a live control of a lazy chunk in the server HTML (`useHydrated` plus a same-size placeholder).
- C4 gate: `docs/security/c1-schema-review.md`. Full D137 archive purge and restore stay open after VAC-01-2 A.
- Vacancy history labels for the UI (from Codex): title «Назва вакансії», positionId «Посада», headcount «Кількість місць», seniority «Рівень», workFormat «Формат роботи», employmentType «Зайнятість», location «Локація», salary «Зарплатна вилка», probationDays «Випробувальний термін, днів».
- Open for the owner: probation `daysLeft` rule and `poolOnly` refusal (ADR-021 errata); physical phone checks; Q-45, Q-52, Q-152. Hosted Cyrillic trigram check before release. Phase 7 demo videos.
- M9: the create footer shows its loading reason for about a second at 1440. The hryvnia sign is not in the Inter subsets.
- Watch: `vacancies:378`, `positions:185`, `dialog.spec:372`, `vacancy-form-screens:224`.
