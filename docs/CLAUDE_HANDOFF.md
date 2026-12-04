# Handoff — current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Continue independent work during CI; never wait on GitHub when useful work is available.

## Checkpoint — 2026-12-04 (Codex coordinator)

Owner authorized Phase 2 continuation and merge after green CI, using merge commits; at most two open PRs. Phase 3 and VAC-01-2 B remain unauthorized. Preserve stopped trees/leases/data, no stash or reseed.

- Main `0344495`: M7-R1 PR #27 merged from `909ed57` with all 13 checks green. Post-merge CI `47283002487` also SUCCESS. Local R1 union: 925 PASS / 59 conditional SKIP (984 cases); source/security/UX and four header-state captures published. R1 lease released.
- Completed earlier: PR #26 tooling, PR #25 published-fields API, D117, M3–M6, M10, C1 read APIs/schema and TASK B. Do not rebuild these from old handoffs.
- **M7-R2 / PR #29:** `D:/orca/recruiting-app/m7-verify`, branch `tolkyu/m7-r2`. Source `1ef5729`, main integration `fd90416`, published progress `6bed0ec`; all 13 hosted checks passed on that progress head. Final captures/reports/checkpoint still need push and fresh CI before merge.
- R2 local gates COMPLETE: 75 focused units/typecheck/lint; independent code/security/performance PASS; 5 geometry cases and actual first-row Y426→294; 25-file shared-screen union 883 PASS / 63 conditional SKIP (946 cases). Initial duplicate-title locator failure/test-only repair and one stale MFA fixture/one named renewal retained separately. No unresolved test failure or full-suite repetition.
- R2 build compile/types/static/final summary and executable artifact verified; local process exit capture unavailable. Size exit0, all caps PASS: CLI-rounded list173.33/180kB, create181.52/185kB, draft182.1/185kB. No runtime speed/general CLS claim. Source bytes unchanged across checkpoints and main integration.
- R2 final visual PASS: eight images/16 paired paths, no bulk capture. Base Admin desktop/mobile and TL desktop plus selected urgent desktop, both themes. Corrected urgent images use scroll0/full page1533 high; ignored wrapper, not a production/helper patch. [QA](qa-m7-r2.md), [code](review-m7-r2.md), [security](security/review-m7-r2.md), [perf](perf/review-m7-r2.md), [UX](ux/review-m7-r2.md).
- **Hydration / draft PR #28:** `D:/orca/recruiting-app/vacancy-hydration-fix`, `df2512a`. Static/tests/quality PASS, draft browser/perf SKIPPED, not acceptance. Original repaired80-sample comparison FAIL (7/8groups; create/desktop maxCLS0.00365034→0.00488035). Ten diagnostic+30 controlled visits explain only common footer shifts; added shift not reproduced. No speculative fix/threshold waiver. Four repaired held-chunk checks pass; 767 regressions predate repair. Remaining21 create/draft files incl6screen specs:586 collected, not passes; interaction/originalCLS/final evidence gates open. [Evidence](https://github.com/tolkyu/rcrt-app/blob/df2512a/docs/qa-hydration-fix.md). Hydration lease released.
- **C1 UI recovery:** separate `D:/orca/recruiting-app/c1-ui-recovery`, branch `tolkyu/c1-ui-recovery`, checkpoint `586e985` from main0344495. R0 four helpers/tests (385lines), PII-in-ID serialization repaired before exposure, 25 units/typecheck/lint PASS plus independent critical code/security/QA PASS and four distinct QA proofs. No route consumer/UI/main merge; tags and Next/session/denial integration open. R1 POST transport recovery is active in six assigned files, no nav/render/API changes. No third PR.
- C1 API/schema/parser/scope match stopped WIP; reuse rather than recreate server. Original list WIP `a10f027` has real list sources; card WIP has helpers only, no card screen. Candidate denial/cache purge and late-response safety, single responsive virtualized renderer and scoped tags autocomplete remain blockers before UI exposure. Owner/card/history questions stay for their actual dependent slices, not R0/R1.
- **M8 plan:** [implementation plan](ux/m8-implementation-plan.md) published, no code yet. Card F12 widths remain max-w-3xl; F10 historical mobile target finding may already be partly fixed. A read-only baseline diagnostic may run; inspect its actual report before any target change. Stopped M7 has no dirty M8 detail/positions source in the checked paths. M8 shared vacancy implementation waits M7-R2 integration.
- Early account-menu interaction remains unconfirmed: navigation test waits for actual trigger hydration, not an early-press product repair. No full Phase 2 acceptance or Phase 3 advance.

## Next

1. Publish R2 final QA/UX/captures/gallery/checkpoint. Require all green on the new head, merge PR #29 with merge commit, confirm main CI while continuing independent work. Do not rerun passing local946 cases.
2. Finish bounded C1 R1 transport and independent critical reviews; keep unused helpers on checkpoint branch until real gated UI consumes them. Denial/nav changes later expand shared-screen gates. Preserve original WIP/captures.
3. After M7 integration, execute M8 by the plan, then M9/M11; independently continue candidate UI/C2 by verified dependencies. Hydration remains draft until its actual failed gate closes. D137 purge/restore and VAC-01-2 B boundaries remain explicit.

## Resources

- Active root leases: `codex-m7-r2-continue-20261204` (R2 publication, resumed by coordinator after confirming no other active Orca agent), `codex-c1-ui-recovery-20261204` (C1 stopped work preserved). Workers share root lease with disjoint files; two active workers max, no nested agents. R1/hydration leases released.
- Shared `D:/recruiting-wt/.integration.lock`: named owner, heavy phase <=10min, no overlapping build/Playwright/integration. Only own verified PIDs stopped. R2 servers10200/18476 remain for authorized read-only F10 check, then must be stopped and lock released. Reuse sessions; renew named expired identity only, coordinate rotating tokens.
- Persistent Supabase55322 preserved, never reseed users/vacancies or delete rate limits. Disposable DB55332; migration0018 reserved. Newman/dev-ui CI-only. No deployment.
- Preserve original `D:/recruiting-wt/m7` source/~876 dirty PNGs, older `m7-recovery`, stopped `c1-ui`/`c1-cardui` and unrelated larvacean D137 document. Metrics/cost unknown; no savings claim.
