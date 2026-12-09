# C1-R2-B1b-0 — scoped list bootstrap, source gates complete

2026-12-06. MEDIUM complexity / critical scoped PII risk. CAND-04, VIS-01/02, ADR-021 B-2. This records source acceptance only; native/runtime and production performance remain open.

## Implementation and integration

- Claude's one Sonnet High engineer implemented `374a6da035f994e231fd941ba30c8f0515fd744e` from `44f7ccc`: list 156 lines, layout hook 111, mounted tests 635. Production total 267/400; no route/view/API/provider/shared changes.
- Server and first hydration pass render CSS-gated real scoped data in table/cards; client prunes the hidden tree with visible keyed row identity retained. Fractional widths use the same `min-width:48rem` condition as CSS. Geometry contains numeric visible-body origin/available width only.
- The candidate-local frame tracker samples while visible, updates changed geometry only, uses the latest callback and cleans up. Cost is unmeasured; a geometry read is not itself proof of a forced reflow.
- Fixed first-header-row widths use activity10rem and minima54/71rem, arithmetically consistent with the plan's allowed adjustment. Actual label/date fit is unmeasured. No virtualizer or estimated spacers are implemented yet.
- Root integrated the source conflict-free as `f88a5e3`; compared all three reviewed files byte-for-byte against `374a6da`. Feedback widgets remain the independent `f6425f8` integration. No successful suite was repeated for integration.

## Evidence and independent gates

| Gate                 | Actual result                                                                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engineer             | Typegen/typecheck, focused lint/format/diff PASS; 17 mounted cases PASS after one wrong-ul test-only repair. Six caught mutation probes restored byte-identical                                                                 |
| Claude verification  | Exact pushed ref/clean tree checked; repeated 17-case suite PASS once. No further repetition authorized without a code/failure change                                                                                           |
| Critical code/design | Independent Sol High APPROVED; full bounded source/test inspection, source consumer census, hashes/diff PASS; no new tests needed                                                                                               |
| Performance source   | Independent Sol Medium: no source blocker or required repair; concrete controlled-native/production measurement recipe. No runtime cost or budget acceptance                                                                    |
| Security             | Independent Sol High PASS: supplied-only DTO/text/title sinks, no inferred hidden counts/contacts, numeric geometry only, no exposed consumer/network/storage/logs; no suite repetition                                         |
| Independent QA       | Sol High: two distinct real-provider proofs PASS first attempt, zero repairs: scoped candidate/application/status/tag withdrawal with keyed node retention and no responsive resurrection; winter/summer Kyiv midnight rollover |

Root verified all three expected SHA256 values against the engineer/code/security/performance/QA snapshots:

```text
list: 48D8408797EFB08FF2E69A8823890D3BBCB057A612CC57928DCC6653DC8211F8
hook: 2D51862FE39B9C0E20A940156288D48CE2C0EF5E7623774A4E8298D58D3FBBDE
test: C9974B88E33176710983319DE89ACDF250439328AB586E8CDE6F05C88C1881D1
```

Optional non-UI D126 wording item: the missing-matchMedia fallback comment should describe any intended compatibility policy rather than jsdom when that code is next touched. No behavior/style repair was required by review. No UI/geometry defect has been waived.

## Next runtime gates

1. Prepare and independently inspect a non-shipping actual-component SSR→hydrate harness, bound to reviewed source, real `uk`/Kyiv provider/messages, compiled project CSS and exact local Inter assets. Use synthetic schema-valid data only. No product route, owner server or DB involvement.
2. Root GO and the shared heavy lock are required before building/running it. Native fixed-table4/6 topology, activity fit, CSS-gated pruning/DOM identity, no component-induced hydration shift and upstream movement without document resize remain unproved.
3. Measure idle/scroll/resize/upstream movement with ordinary/worst50-row fixtures; record dimensions, total applications/DOM nodes, browser/refresh/CPU settings, callbacks/commits/layout initiators and diagnostic overhead. Compare paired tracker/control traces without inventing a CPU allowance. Include visibility pause/resume and cleanup. This can establish controlled component evidence only.
4. Then separately authorize persistent virtualization B1b-1, later scope/search/return/server consumers and whole-screen E2E. Actual route PERF-03 and initial JS ≤180000 bytes require the real connected production route; a standalone artifact cannot satisfy them.

No whole-C1, server authorization, native geometry, production timing, browser zoom, physical phone or actual assistive-technology acceptance. No build/browser/DB/shared lock was used for these source gates. Token/cost totals unavailable; no savings or speedup claim. Original WIP/captures/leases and persistent data preserved.
