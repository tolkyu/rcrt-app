# Candidate merge/flag continuation - 2026-12-20

STATUS: HISTORICAL 180000-byte gate failures below. D193 now permits 185000 bytes for the card; the unchanged 180067-byte build passes all 26 route budgets. Owner confirmed to Claude on 2026-12-20: «так, 185 КБ погоджував». Source optimizations are reviewed; actual native acceptance remains a separate gate.

## Result

| Source   | Scope                                                            | Card gzip bytes /180000 | List gzip bytes /180000 | Routes passing |
| -------- | ---------------------------------------------------------------- | ----------------------: | ----------------------: | -------------: |
| 36ccbac6 | Historical starting source                                       |             180276 FAIL |             177434 PASS |          25/26 |
| 623a465c | Five independent outer boundaries, shared lazy mutation renderer |             180147 FAIL |             177447 PASS |          25/26 |
| b97ed66b | Unchanged focus helper moved behind lazy boundary                |             180067 FAIL |             177448 PASS |          25/26 |

Each new row is one normal production build and one deterministic budget run, using the unchanged generator and per-file Node gzipSync level9 accounting. Native build exits 0, perf:size exits 1, accounting exits 0 for both attempts. No budget, dependency, config or environment waiver. The 209-byte total reduction is initial JavaScript size only, not elapsed-time improvement. All earlier failures remain retained.

Renderer extraction moved actual module80019/five individual form loaders into async chunks while retaining five independent initial error owners. Focus relocation preserves exact helper/predicate text, selectors, visibility/menu/heading fallbacks and null semantics; its only reverse dependency is import type. Parent original synchronous opening/history/access authority and close/share are unchanged.

## Source and validation

- Renderer ownership: candidate-card-view.tsx, new candidate-card-mutation-dialogs.tsx;242 production changed lines. High independent security/correctness plus performance-source review approved. Opening versions/tokens, actor/grant retirement, independent flags, held host, host/inner failures and unflag focus have controlled actual-parent/provider proofs. These mock leaf imports and are not network/browser evidence.
- Renderer static gates pass.281 owning tests from10 unchanged files pass; final 19 host tests pass separately. Initial broad invocation 297 pass / 1 timeout remains RED; final host replacement does not fabricate a single full green run. Static fixture/lint/module-mock repairs and their initial failures are retained.
- Focus ownership: candidate-card-actions.tsx, new candidate-card-action-focus.ts, renderer import;31 production changed lines. Independent exact-parity review approved. Baseline 11 helper tests and final 45 focus/host/actions/menu tests pass; final typecheck/lint/format/diff checks pass. No implementation repair required.
- Actual unchanged real-form after-dispatch/unmount tests support retained ID-only cleanup through source composition; no claim of newly executed whole-host mutation/browser coverage.
- Helpers were syntax-checked before use. Each window preserved prior .next/chunk/manifests before building; exact source/tree/config/env hashes and native exits bind the output. Final source b97ed66b/tree178f30f76593f3ab091fbe3ce2cf67183dcd59e1; BUILD_ID W5gIXPmKslwu7x8FOBPDz. Only hashes of private env data are retained.

Final emitted proof confirms renderer 79510 plus the inlined focus helper in async 4272, outside all 21 initial card chunks; all five forms and observer 10071 remain async. Independent verification checked 335 static files,125 manifests and all 26 canonical Node gzip9 totals. Entry 15603 to 15522 (-81) plus runtime 4056 to 4057 (+1) gives the second net reduction 80.

Detailed ignored evidence under `.cache/cand-merge-flag-final-1220/`: renderer commands/logs/hashes/self-check in lazy-renderer; High review in security/renderer-review.md; performance/parity reviews in perf-preflight; first exact build/accounting/module proof in build-size; focus checks in lazy-focus; final exact build/accounting/module proof in focus-build-size; unexecuted QA preparation in native. Prior 1218 artifacts are untouched.

## Stop and next scope

The final 67-byte excess remains blocking. After these two resumed automatic attempts, CLAUDE.md section 13 requires stopping dependent work and escalating for rescoping. A new bounded attribution/implementation contract needs owner guidance; no third automatic optimization, unchanged rebuild, threshold/compression workaround or target-saving estimate is authorized by this checkpoint.

Native shared-card desktop/mobile, held network host/form, focus/denial/one-write, remaining SQL/HTTP proofs, Newman, screenshots 116/117/gallery, final QA, PR/full hostedCI/merge remain incomplete. No runtime services or Docker stack were started; matching build locks were released and watchdogs completed normally. No foreign resources changed, source-checkout copies, production operations or Phase 3 implementation. Tokens/cost and comparable savings metrics are unknown.

Baseline: MEDIUM/critical renderer scope, then SIMPLE/small pure DOM-helper relocation; source commits and dirty scope above. Four specialist threads used sequentially/reused, at most two active workers and no nested helpers. Installed Node24.18.0/Python3.12 with corepack pnpm11.3.0; native commands/exits retained in ignored artifacts. Aggregate CLI/tool-call/elapsed/token/cost comparison is unavailable; no measured cost-saving claim.
