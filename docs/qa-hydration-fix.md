# HYDRATION-FIX-1 — local verification, 2026-12-02

**STATUS: NEEDS_REVIEW.** Behavioral proof and scoped source reviews pass; performance acceptance remains open. Do not merge or call the whole slice complete from the passing subset.

Baseline: main e0efb19; fixed: 8a895be plus urgency geometry and E2E repairs. Independent source/security reviews approved the five component changes; a separate QA review verified the bounded browser evidence. These are scoped approvals, not Phase 2 or release acceptance.

Worktree: `D:/orca/recruiting-app/vacancy-hydration-fix`, branch `tolkyu/vacancy-hydration-fix`. This checkpoint changes `urgency-section.tsx`, `vacancy-hydration.spec.ts` and evidence only; the five-component guards/preloads were already committed in this WIP branch. Complexity MEDIUM; UI behavior risk standard, with an additional independent security review of the private-state boundary.

## Behavior and repair evidence

- Origin/main versions of the five components were loaded through an ignored Vite source-loader into the actual SSR regression suite: six expected assertion failures. Current components: six passes. Production source was not temporarily overwritten.
- New SSR/preload suites: 11 passes (reviewer run); affected conditions/urgency/status/draft suites: 96 passes; content form/editor suites: 49 passes. 156 distinct unit cases; the additional six-case SSR rerun is not counted twice.
- Fresh production builds completed for both checkouts. Stored sessions setup: 11 passes, reused thereafter.
- Held chunks: desktop six passes, mobile six passes, run serially. Create/draft conditions, Publish, Clear/Undo, urgency and Hold are covered. Publish/urgency/Hold assert exactly one write, HTTP 200 and canonical GET values.
- Initial urgency test used Playwright check on a visually hidden radio; repaired to press the visible label. The first resulting desktop run passed five cases but found a real 2 px placeholder height difference. The placeholder now includes the native control's border: 54 px mobile / 50 px desktop. The <=1 px geometry threshold was retained and passes on both viewports. No third automatic repair was used.
- New geometry/source and exact-one assertions received a focused independent code review. No authorization, persistence or API behavior changed.

| Before                                                                  | After                                                                                                         | Why                                                                                           |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Lazy controls could appear in server HTML before their handlers existed | Existing-size placeholders remain until the client boundary is hydrated; imports begin before that gate opens | A visible action must accept its first deliberate press                                       |
| Urgency placeholder reserved 52/48 px without the control's border      | Border-inclusive 54/50 px frame                                                                               | Held-chunk tests demonstrated and then eliminated a 2 px shift without relaxing the assertion |

No motion was added or retuned. The geometry change is immediate; existing reduced-motion rules are unaffected. No new data-rendering surface or worst-case fixture was introduced.

## Deterministic bundle comparison

Both production builds use the same main product base. All route caps pass. Gzip byte deltas: list +147, create +93, card +148, content edit +39, draft edit +145. Create 181468 and draft edit 182097 bytes remain under D149's 185000-byte caps; other routes retain 180000-byte caps.

## Performance and remaining gates

The first comparison attempt produced 79/80 valid samples and failed closed; the reporter was not run. Its original artifact remains `.cache/hydration-perf-attempt1.json`. A diagnostic mobile card batch then completed ten alternating visits, but does not replace the failed comparison or identify its original missing datum. Runner diagnostics retain finite failure values and allowlisted codes; gates are unchanged.

The second comparison completed all 80 visits without browser errors: four routes × desktop/mobile-4g × five visits per side. A/B order alternated by sample; each fresh context cleared its browser cache. Mobile used 4× CPU throttle, 150 ms latency, 1.6 Mbps download and 750 kbps upload. Both checkouts had fresh production builds, the same product base, fixtures and saved identities. Eleven logical processors were reported; CPU utilization was unavailable, so environmental scheduling noise is not quantified.

**Performance verdict: not accepted.** Two route/device gates failed. Do not rerun solely to obtain PASS or weaken thresholds. [Machine-readable summary](qa/hydration-perf-20261202.jsonl) retains every group, median and range; [all 80 numeric samples](qa/hydration-perf-samples-20261202.json) retain the measured HEAD/build/probe fingerprints and failed gate inputs. The sample artifact's complete status means collection completed, not that the performance gates passed.

| Failed gate                       | Baseline median (range), ms | Fixed median (range), ms | Required limit                          |
| --------------------------------- | --------------------------- | ------------------------ | --------------------------------------- |
| Draft/mobile conditions readiness | 2574.5 (2531.4–2611.5)      | 2634.9 (2616.0–2677.5)   | Growth ≤50 ms; observed +60.4 ms        |
| Card/desktop LCP                  | 140 (108–404)               | 408 (128–420)            | Growth <max(5%,20 ms); observed +268 ms |

The independent performance review found conditions request→ready ranges of 302.2–325.5 ms baseline and 376.9–381.4 ms fixed, while request-start ranges overlap. Client subtree creation after the gate is a hypothesis, not a profiled limiter. Card LCP is bimodal and slow H1 paints occur before dynamic action requests. A separate unreported diagnostic pair confirmed that the target was the unchanged page H1 (112 ms baseline, 404 ms fixed); one pair does not establish a cause. Card/mobile readiness also changed from 2542.5 to 2755.9 ms and has no separate accepted budget; retain that finding.

Next bounded diagnostic: collect the conditions-parent chunk responseEnd, conditions requestStart/responseEnd, readiness and root commit without user data. The unique parent signature is `withProbation` + `withoutProbation` + `onStatusChange`. Decompose parent-response→request, request→response and response→ready before choosing a preload change. No speculative product patch was made for the failed performance gates.

Root commit observation is a React instrumentation proxy, not the exact local hydration timestamp. No speedup, field INP or physical-device claim is made. The supplementary existing `tests/perf/vacancy-forms.spec.ts` interaction comparison was not repeated after the no-regression gates failed; it remains a gate for the eventual repaired slice. Capture suites/dev-ui were not scheduled for this slice; the overly broad initial CLI filter nevertheless ran unrelated MFA captures before its failure. Only those 16 newly generated PNG changes were restored from the verified clean baseline; galleries retain their original files.

The initial filter matched the worktree directory name and unintentionally included unrelated tests. Its first pass recorded 20 passes and a position-count failure because the owned performance OPEN fixture was still live. Owned perf fixtures were then soft-deleted (zero live remaining), and the exact position-count case passed. This preparation failure is retained separately from product results. The corrected filter anchors the E2E filename and excludes capture-only specs.

## Ordinary shared-screen regression result

All four cohorts ran serially on the same fresh fixed build with the saved sessions, one worker and no dependency-project reruns. Each phase had a nine-minute global timeout. No assertion or product repair was needed after correcting the preparation issue above.

| Project             | Passed | Skipped | Failed |
| ------------------- | -----: | ------: | -----: |
| e2e-desktop         |    219 |       1 |      0 |
| e2e-mobile          |    206 |      14 |      0 |
| e2e-request-desktop |    167 |      17 |      0 |
| e2e-request-mobile  |    175 |       9 |      0 |
| Total               |    767 |      41 |      0 |

The 41 viewport/role-specific skips remain skips. Capture-only files were excluded, not counted as passes or skips. The held-chunk cases are included in these later request cohorts; do not add the earlier 12 held-chunk passes to this total as distinct coverage.

Actual filename filter (using Node directly avoids Windows `.cmd` regex quoting):

```text
node node_modules/@playwright/test/cli.js test '[/\\]e2e[/\\]vacanc(?:y|ies)(?!.*screens\.spec\.ts)[^/\\]*\.spec\.ts$' --project=<project> --no-deps --workers=1 --max-failures=1 --global-timeout=540000
```

Private local logs: `.cache/hydration-regression-desktop-focused.log`, `.cache/hydration-regression-e2e-{mobile,request-desktop,request-mobile}.log`. The published performance artifacts passed a strict allowlist/schema check: only numeric samples, static route/stage labels and public build/probe identifiers; no DOM values, URLs or credentials.

No CI was awaited, no merge/deployment performed, no rate-limit rows removed. Local Supabase was started without reset; only owned fixtures may be cleaned up.

Publication checkpoint, 2026-12-03: the same source diff and completed regression logs were confirmed before committing/pushing this WIP branch. The passing checks were reused; the two failed performance gates were not waived. No test listeners remained on ports 3100/3101/3103.
