# C1-UI-R2-B1a — candidate cells, headings and stage chip

2026-12-06. CAND-04, VIS-01/02, ADR-021 B-2; MEDIUM complexity / critical scoped PII risk. Unexposed renderer recovery on `3ebe162`; no list, view, route, provider, API or navigation changes.

## Implementation and repair

- Recovered `candidate-cells.tsx`, `candidates-table-head.tsx` and `components/ui/stage-chip.tsx`, with schema-derived DTOs and the shared stage list/palette. Final production additions: 140 + 35 + 89 = 264 lines, below the 400-line slice limit.
- Pool appears only for explicit `status: POOL`; probation only for supplied application data. No contacts, inferred hidden counts, selection, links or new controls. Tags retain readable overflow text and empty values have accessible explanations.
- Independent critical code review found one design-contract blocker: chips lacked the stage icons required by design-system section 1.2 and the v2 errata. Repair1 added all 11 explicit Lucide icons, including `PROBATION_FAILED: CircleSlash`, retaining decorative dot/icon and visible text. No new motion.
- Regression proof: 11 missing-icon tests FAIL before repair (`Expected 1 / Received 0`), then 11 PASS after repair. The 24 unchanged mounted cases were deselected rather than repeated.

## Actual gates

| Gate                        | Evidence                                                                                                                                                                                                                                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engineer baseline           | 35/35 mounted tests in `cells-render.test.ts`; direct typecheck, focused ESLint/Prettier and diff checks PASS, zero initial repairs                                                                                                                                                                        |
| Icon repair1                | Focused 11 stage cases PASS after the recorded failures; typecheck/lint/format/diff PASS                                                                                                                                                                                                                   |
| Critical code/design review | Final APPROVED, no remaining findings. Independent SSR of all 11 stages derived expected icons from the actual design table; text, decorative SVG/dot, forwarded title/aria-label/classes and absence of interactions PASS                                                                                 |
| Security                    | Independent review PASS with three real SSR/DOM proofs: unowned contact/photo/hidden-app/count getters unread, supplied frozen application without inferred probation, hostile label/title escaping. Subsequent product delta is static icon imports/map/rendering only; scoped data flow stayed unchanged |
| Independent QA              | Three distinct real mounted proofs PASS: identity/permission-field withdrawal, application/tag replacement and clearing, six scoped native headers and accessible empty/decorative semantics                                                                                                               |

QA initially passed two proofs and hit one matcher-only failure; the corrected matcher passed the remaining proof, with both earlier passes deselected. The security proof needed one loader correction; application code was unchanged by those harness fixes. No successful full suite was repeated.

Root verified final hashes against the engineer, focused reviewer and QA snapshots:

```text
cells: 5D85BE65D504F40B7FA8BD045B61FAEEC8A302AA3CAA5F2886C70BDF65DC1A83
head: C3C67206D9A80A12711C89264EA37435A470EB52385FFA10BFA00251C6A3902A
stage: 758851397787C0ADA3C3E0F96A0A621FD51A63D6F9BF1D92CCF47F15877F28FB
tests: E90F17449202F9EE4206BD96631808CF51D999C7A33FC507A1B7D952BFDC2416
```

## Limits and next step

The renderer contract is complete. Build/size/browser/E2E/screenshots, real assistive technology, CSS geometry and server authorization were not run or established by this unexposed slice. No whole-C1 acceptance.

Next: the [measured virtualized list](architecture/c1-ui-r2b-list-plan.md), remaining renderer states and access/search consumer integration. Preserve raw-query collision/session/scope gates in the [R2 plan](architecture/c1-ui-r2-integration-plan.md). No original WIP edits, new PR, deployment or Phase 3 advance. Root lease `codex-c1-r2b0-20261206` covers assigned workers; token/cost totals unavailable.
