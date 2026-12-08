# C1-UI-R2-B0 — scoped filter renderer

2026-12-06. CAND-04, VIS-01/02, D143; MEDIUM complexity / critical scoped PII risk. Renderer only, without route or navigation exposure. Base `12557fd` includes main through `e02f251`; main integration was conflict-free.

## Implementation

- Recovered `components/candidates/candidates-filters.tsx` and only the `candidates` namespace in `messages/uk.json` from the preserved original WIP. Production additions: 227 + 85 = 312 lines.
- Reused current shared controls, schema-derived options and canonical search minimum/maximum constants. Restricted readers get the name-only search hint and no pool checkbox. Missing scoped values use a generic unavailable label, including while options are absent.
- Search and filter changes call their current parent callbacks. No API, query, URL, storage, provider, navigation or access-controller change. The only component consumer is its mounted test.
- Original WIP lease and dirty captures were untouched. Root checkout lease: `codex-c1-r2b0-20261206`; workers shared disjoint ownership, with no nested delegation.

## Validation and independent review

| Gate                 | Actual evidence                                                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engineer             | `node node_modules/next/dist/bin/next typegen`; `node node_modules/typescript/bin/tsc --noEmit`; direct ESLint/Prettier for the three owned files; `git diff --check`: PASS  |
| Mounted tests        | `node node_modules/vitest/vitest.mjs run --project unit tests/unit/candidates/filters-render.test.ts`: 12/12 PASS                                                            |
| Namespace isolation  | Parsed JSON comparison: every existing namespace equals the base; only `candidates` added                                                                                    |
| Critical code review | Independent Sol High code-reviewer assignment: APPROVED, no findings; 67 real next-intl messages render without ICU errors                                                   |
| Security             | Independent Sol High security review: PASS, no findings; four real SSR/DOM proofs cover restricted/allowed controls and hints, stale IDs and hostile-label escaping          |
| QA                   | Independent Sol High QA assignment: three distinct mounted proofs PASS for open-option replacement, latest callbacks after rerender and conditional-control removal/clearing |
| Design source review | Shared labelled controls and responsive primitives preserved; no introduced motion or source design defect                                                                   |

No passing suite was repeated. Engineer made one test-only tuple typing repair (`satisfies`); production stayed unchanged. Review proofs each needed one stdin encoding correction; QA needed virtual-path and stdin encoding harness corrections. These diagnostics did not change application code or weaken checks.

Root verified final SHA256 against the independently reviewed snapshot:

```text
filters: DAB0C9AD214AEAE01E34EB39B9DDCC690A1250500ED90CA5A1C2B97616BBE5D8
messages: 652E85DD1A436210CAA076E81CD914F47CDACFAA6F4EFEBC0CDC32E97E3B8EB0
tests: 18E379F6D51FCAF94A097328D410CD502FC75AB5BF81FB061B631DE220DD5E02
```

## Remaining gates

This establishes the renderer contract only. It does not establish server authorization, scoped consumer/cache lifetime, browser geometry/keyboard/worst-case layout, route bundle size or complete candidate-screen acceptance. Build, API/DB and browser suites were not run for the unexposed component.

Next recover cells/head/stage chip separately, then resolve the virtualized list and consumer dependencies in the [R2 plan](architecture/c1-ui-r2-integration-plan.md). Keep same-hash raw-query lifetime, scope/session denials, real API/browser gates and route exposure separate. No third PR, deployment, Phase 3 or VAC-01-2 B advance. Token/cost totals unavailable; no savings claim.
