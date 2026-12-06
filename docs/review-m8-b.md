# M8-B — source and build review

2026-12-05; MEDIUM complexity, standard visual risk; base `56d482d`, R1 `1a86530`. Actual React browser acceptance is open. Root lease `codex-m8-positions-20261205`.

## Implementation

- Row-local coarse minimum width44; 12px catalog cards/skeleton; decorative catalog shadow removed. Shared Button defaults unchanged.
- The `positions-pane` CSS variant bounds this route's main below768px when height is at least320px. All pre-footer content shares one native scrollport; the create action has a separate flow slot. Desktop and short-landscape use ordinary document flow. No viewport hook or scroll interception.
- The same48px inner create wrapper retains `useStickyBar(8)`. Mobile group headings are static and wrap unbroken names. Dialog portals, DOM action order, handlers, grants, URL/cache and content-visibility remain intact.

## Executed evidence

| Gate                     | Result                                                                                                                                                                                                                     |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engineer                 | 47/47 units across positions-view, positions-ui, position-list, positions-query; typecheck/lint/format/diff PASS                                                                                                           |
| Independent code         | R1 source PASS; R2 blocked once on local horizontal overflow, then APPROVED after the mobile-only wrap fix and regression guard                                                                                            |
| Security source          | PASS; independent AST proof:43 non-return logic statements, focus keys and3 create call sites unchanged; [limits](security/review-m8-b.md)                                                                                 |
| Source/build performance | PASS; fresh production build exit0, all initial-JS caps PASS; positions163.71kB gzip/180kB (rounded CLI), artifact `WnvZD_uSc2cJEFY_J_DpC`; [scope](perf/review-m8-b.md)                                                   |
| Prototype                | Seven normal sizes PASS with initial axe0, ordinary scrolling, all16 forward focus targets and reverse mobile targets; supported phone mode has one local scroller and no outer scroll; short landscape uses document flow |
| Worst-data prototype     | Canonical80-character position/50-character vertical: initial local overflow104px/34px at320/390; first wrap repair PASS4/4 with overflow0, target/focus/axe checks preserved                                              |

Prototype results come from temporary DOM/CSS and read-only GET response masks against the owner's unchanged M8-A server, not the built B application. Original failures/results remain in ignored sibling `m8-detail/.cache/m8-runtime/positions-*`. No database mutation, reset/reseed, rate-limit deletion, global policy change or server relaunch occurred in those probes.

## Remaining gates

- Owner-started fresh B artifact, then the complete170-case positions/related regression matrix and actual React initial geometry, modal scroll lock/unlock, focus return, navigation/denial cleanup, worst data and screenshots/UX.
- The 170 cases are collected, not executed. The four user-settings cases are explicitly related regressions, not direct positions consumers. [QA inventory](qa-m8-b.md).
- Runtime performance and actual phone/browser zoom remain separate; no latency/CLS/speedup or full F10/M8 acceptance claim. No merge/deployment. Keep no more than two PRs open; #28/#31 currently occupy the slots.

All worker roles retained their configured Sol Medium/High settings. Usage/cost unknown; no savings claim. The original focus-only repair left initial axe failures open; the subsequent layout prototype resolves that separate condition without centered scrolling or relaxed target thresholds.
