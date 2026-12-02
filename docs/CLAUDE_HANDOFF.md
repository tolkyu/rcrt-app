# Handoff ? current state only

> Latest checkpoint only; earlier checkpoints: [archive](archive/handoff-log.md).

## Checkpoint ? 2026-12-02 (Codex coordinator)

Owner appointed Codex coordinator and authorized continued Phase 2 work. Claude is stopped; do not depend on a Claude reply or resume duplicate writes. Never start Phase 3. Merge only on green CI, with a merge commit. At most two open PRs. D129 focused local checks; Newman and dev-ui remain CI-only.

Remote main: `e0efb19` (M10 / PR #24 merged). TASK B / PR #18 is done. Its green run `46674219350` summary was not captured; PR #25 adds identical validated summary output to stdout with a CLI equality test.

| Work               | Checkout / branch                                                                           | State                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| VAC-01-2 A         | `D:/orca/recruiting-app/vacancy-published-fields`, `tolkyu/vacancy-published-fields-review` | PR #25, source `adaee0b`; CI required. Generated contracts included by coordinator.             |
| HYDRATION-FIX-1    | `D:/orca/recruiting-app/vacancy-hydration-fix`, `tolkyu/vacancy-hydration-fix`              | `8a895be` on main; static/build/size pass, browser/runtime verification in progress.            |
| Hydration baseline | `D:/orca/recruiting-app/vacancy-hydration-baseline`                                         | Pure main `e0efb19`, fresh build ready.                                                         |
| M7                 | `D:/recruiting-wt/m7`, `design/m7-list`                                                     | Stopped dirty checkout preserved; source and 876 PNG changes need isolated recovery and review. |

A evidence: 129 focused feature units, 14 summary units, 140 unique integration cases, 306 affected regressions; 16 unit and 12 service mutation guards proved. Critical code/security/QA passed. Mutations restored; shared vacancy helper diff empty. Full attribution and initial test-only failures: [contract](vacancy-published-edit-contract.md). Purge/restore, timeline reader, detail DTO and UI are outside A.

Hydration: same-size placeholders plus early shared chunk import; fresh baseline/fixed builds pass. Initial JS bytes create `181373 -> 181468` (+95), draft `181949 -> 182097` (+148), within +200 and route limits. Browser lost-press proof, CLS/LCP/readiness and shared-screen regressions remain open; do not claim runtime acceptance yet.

## Next

1. Finish PR #25 hosted gates and hydrate runtime evidence in parallel; fix real failures, merge only green.
2. Recover M7 without losing dirty source or screenshots; then M8, M9, M11, candidate UI and C2. VAC-01-2 B is a separate bounded slice after A; archive purge/restore remains an explicit dependency.
3. Keep Phase 2 open until remaining design/product/QA gates are met; report owner questions without inventing decisions.

## Shared resources

- Lock `D:/recruiting-wt/.integration.lock`, owner file. Only its owner releases it; stale recovery needs verified stopped owner and authorization. Owner authorized recovery of the old stopped M7 lock. Each heavy phase at most 10 minutes; queue marker `.lock-queue/codex` while waiting.
- Checkout edit leases remain held by Codex for A, hydration and baseline. Never stash; WIP backups are on origin (`tolkyu/vac-fields-wip-20261201`, `tolkyu/vac-hydration-wip-20261201`). Preserve them.
- Disposable integration DB: port 55332 / recruiting_test. Shared local Supabase: port 55322 / postgres; retained data, no user/vacancy reseed or rate-limit deletion. Migration 0018 remains reserved; A needs no migration.
- Reuse one auth-session run. Stop only own PIDs. Use a fresh active `.next` before reported builds; preserve old caches by moving them into ignored `.cache` if recursive deletion is blocked.
- M7 binary backup: ignored `.cache/m7-takeover/tracked.patch` and copied new phone filter in A checkout. Do not commit the bulk screenshot changes without inspection.
