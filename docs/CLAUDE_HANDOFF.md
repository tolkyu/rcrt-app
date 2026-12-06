# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-06 (C1 B0/B1a recovered, unexposed)

Owner authorized continued Phase2 work with the same specialist models: Sol Medium ordinary roles, Sol High critical/security; max two active workers, no nesting. Existing green-CI merge-commit authorization persists. Max two open PRs; no deployment, Phase3, M9 or VAC-01-2 B advance.

- Recovery branch `tolkyu/c1-ui-recovery`, product head `6033b28`. Conflict-free main integration `12557fd` includes M8 A/B through `e02f251`. R1/R2-A helpers remain unexposed; do not bulk-copy original WIP.
- B0 `3ebe162`: callback-only scoped filters plus additive candidate messages; 12 mounted tests and static gates PASS. Independent critical code APPROVED, security four SSR/DOM proofs PASS, QA three mounted transitions PASS, 67-message translation proof PASS. [Evidence](c1-ui-recovery-r2b0.md).
- B1a `6033b28`: supplied-only candidate cells, native headers and all 11 stage icons; 264 production lines. Initial 35 mounted tests PASS. Review found missing design-required icons; repair1 has 11 FAIL before / 11 PASS after, 24 unchanged cases excluded. Final critical code/design APPROVED; security three SSR/DOM proofs PASS; independent QA three mounted transitions/semantics PASS. Root verified reviewed hashes. [Evidence](c1-ui-recovery-r2b1a.md).
- No list/view/route/navigation/API/provider exposure. No whole-C1, server authorization, browser geometry, actual assistive technology, route bundle or runtime performance acceptance. No successful full local suite repeated.
- M8-C PR33 merged `8dca2e1`, exact head `e940f7c`, after all13 full hosted jobs SUCCESS in run `47631954168`. Post-merge main run `47667135974` pending at this checkpoint. A/B pre/post hosted gates already PASS. Hydration draft PR28 retains its separate original CLS failure; no waiver.

## Next

1. Reconcile current main before integration; preserve reviewed candidate source and all original WIP. Complete M8 post-merge monitoring separately.
2. Implement [B1b measured list](architecture/c1-ui-r2b-list-plan.md) as a bounded slice: stable measured variable-height rows, natural window scrolling, native semantics and meaningful virtualization tests. Do not copy the old nonvirtualized list as final acceptance.
3. Recover remaining renderer states, then B3 consumer with collision-safe raw-query lifetime and the existing terminal access latch. Keep scope/session/denial/late-result tests in the [R2 plan](architecture/c1-ui-r2-integration-plan.md).
4. Return-path/server consumer and route/nav exposure require separate critical/security/QA/performance/browser/build gates. Candidate whole-screen specs are not yet recovered or passed. Do not open a third PR.

## Resources and preserved work

- Checkout lease `codex-c1-r2b0-20261206` covers this root and assigned workers; release after clean published handoff. M8 delivery uses its separate checkout lease.
- No shared build/integration/Playwright lock taken for these unexposed slices. Heavy work must acquire `D:/recruiting-wt/.integration.lock` atomically; never steal.
- Persistent Supabase55322 unchanged; no reset/reseed/rate-limit deletion, server launch or owner-server stop. Disposable55332 unused.
- Original candidate WIP lease/dirty PNGs, M7 dirty source/captures and unrelated larvacean D137 document preserved. Private caches/auth/env remain ignored.
- Token/cost unavailable; no savings or comparative speed claim. Actual phone/zoom remain owner checks.
