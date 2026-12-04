# Handoff — current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Read GitHub state before continuing; old task labels below the latest PROGRESS checkpoint are historical.

## Checkpoint — 2026-12-04 (Codex coordinator)

Owner authorized autonomous Phase 2 continuation and merge after green CI, using merge commits; at most two open PRs. Phase 3 and VAC-01-2 B remain unauthorized. Preserve stopped trees and persistent data; no stash, reset or reseed.

- **M7 COMPLETE:** PR #27 / R1 merged `0344495`; PR #29 / R2 merged `0bdfa23` from final `8c45c61` after all 13 hosted checks passed (`47328909218`). Post-merge main CI `47331211915` also passed all 13 checks. No source conflict resolution or local full-suite repetition.
- R2 final local union **883 PASS / 63 conditional SKIP, 946 unique cases**, 75 focused units, five geometry cases, independent code/security/performance and eight-image visual PASS. Paired latest copies match; gallery regenerated. [QA](qa-m7-r2.md), [UX](ux/review-m7-r2.md), [gallery](../screenshots/phase-2/index.html). Historical failures/build-exit limitation retained; no timing/general CLS claim.
- Completed earlier: PR #26 tooling, PR #25 published-fields API, D117, M3–M6, M10, C1 read APIs/schema, TASK B. Do not recreate them from old handoffs.
- **C1-R0/R1 checkpoint:** `D:/orca/recruiting-app/c1-ui-recovery`, branch `tolkyu/c1-ui-recovery`, pushed `591430a`. Validated filter/navigation helpers plus GET/POST search transport and local debounce. Final 177/177 units, typecheck/lint/format, independent critical code/security/QA PASS. QA ran 15 scenarios / 16 real loopback HTTP requests. [Evidence](https://github.com/tolkyu/rcrt-app/blob/591430a/docs/c1-ui-recovery-r1.md).
- C1 remains unexposed: no route consumer or main merge. Hash is not encryption; q remains in component/query closure memory. Tags, validated consumer/READY gating, session/denial/cache/late-response handling, RSC/Next navigation and responsive virtualized UI remain gates. [R2 plan](https://github.com/tolkyu/rcrt-app/blob/3e3c41e/docs/architecture/c1-ui-r2-integration-plan.md) is published; first slice is the candidate-local access controller with real provider/QueryClient consumer tests. Branch integrates main without conflicts at `746b49c`; source is unchanged from accepted R1.
- **C1-R2-A scoped PASS**, pushed `ebb17ea`: [controller checkpoint](https://github.com/tolkyu/rcrt-app/blob/ebb17ea/docs/c1-ui-recovery-r2a.md). 26 mounted access cases PASS on final source, plus 81 unchanged earlier passes; final typecheck/lint/format PASS. Independent critical code/security/QA PASS with distinct 3/2/3 proofs. Added-key hydration and throwing local-reset cleanup repaired once each; failures preserved. No real UI/server/Next exposure or main merge. Equal-key raw-query changes, unavailable-buffer hiding and actual consumer integration remain R2-B gates.
- **M8 next:** [implementation plan](ux/m8-implementation-plan.md), [fresh F10 diagnostic](ux/m8-f10-baseline.md). At coarse 768px, 16 table actions are 40×44 instead of 44×44. Mobile actions have 44px layout height, but the sticky create button initially obscures two; centered scrolling clears axe. No speculative fix. M7 integration prerequisite is satisfied; M8 code has not started. M9/M11 follow dependencies.
- **Hydration draft PR #28:** `df2512a`, still blocked. Repaired 80-visit comparison FAIL: 7/8 groups; create/desktop max CLS 0.00365034→0.00488035. Forty diagnostic visits explain common footer shifts only. Four repaired held-chunk checks PASS; 767 old regressions predate repair; 586 remaining cases are collected, not passes. Original CLS, functional/interaction and final acceptance gates stay open. [Evidence](https://github.com/tolkyu/rcrt-app/blob/df2512a/docs/qa-hydration-fix.md).
- Early account-menu interaction remains unconfirmed; readiness-waiting test is not a product repair. D137 purge/restore explicit; VAC-01-2 B needs separate GO. No Phase 2 acceptance or deployment.

## Next

1. Confirm post-merge main CI, then continue M8 by its plan with focused source/review/QA/performance gates. Do not repeat the completed M7 matrix.
2. Continue C1-R2-B by the published plan: recover bounded renderer pieces and connect the reviewed access controller without page/nav exposure; explicitly dispose raw-query generations even with equal hash keys. R2-C canonical return and R2-D server hydration follow. Keep unused helpers off main until actual consumer gates pass.
3. Keep hydration draft until its original failed gate closes. Continue C2 and remaining Phase 2 work by verified dependencies.

## Resources

- M7-R2/C1 product leases released after clean pushed checkpoints. Documentation lease `codex-phase2-checkpoint-20261204` releases after publication. No active build/browser/integration lock or owned application server.
- M7 server PID10200/18476 verified against metadata/command roots and stopped after F10 diagnostics. No other process stopped.
- Shared heavy lock `D:/recruiting-wt/.integration.lock`: named owner, phase <=10min, serial build/Playwright/integration. Reuse sessions; renew only a named expired fixture. Never delete rate-limit rows.
- Persistent Supabase55322 preserved; disposable DB55332; migration0018 reserved. Newman/dev-ui CI-only. Preserve original M7 source/~876 dirty PNGs, stopped candidate WIP/captures, and unrelated larvacean D137 document.
- Scope: M7 docs SIMPLE/small; C1 MEDIUM/critical PII with independent code/security/QA. At most two active workers, no nested agents. Usage/cost unknown; no savings claim.
