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

## Conditions repair checkpoint, 2026-12-03

**STATUS: NEEDS_REVIEW; performance not accepted.** The conditions hydration guard now runs inside the lazy body instead of preventing that body from mounting in its parent slot. The fallback remains visible until hydration. The preload test checks body mounting behind the fallback; a new conditions hydration unit suite covers the boundary. This checkpoint does not change persistence or authorization.

The repaired comparison completed 80 unique visits with zero recorded browser errors, five alternating visits per side for each route/device group. Run `565b50b8-055d-422e-af85-1c7910f01091` finished at 13:29 UTC. Baseline HEAD is `e0efb19`; fixed HEAD is `f4fcd864` plus the uncommitted conditions repair. Build/probe fingerprints remain in the private numeric artifact `.cache/hydration-perf-results.json`; `.cache/hydration-perf-summary.jsonl` contains the reporter result. Summary medians and ranges were independently recomputed from all samples. The original failed comparison remains in `.cache/hydration-repair-20261203-original-results.json` and its matching original summary.

| Gate                        | Baseline median (range)              | Fixed median (range)                                               | Repaired comparison          |
| --------------------------- | ------------------------------------ | ------------------------------------------------------------------ | ---------------------------- |
| Draft/mobile conditions, ms | 2639.8 (2574–2653.6)                 | 2650.6 (2603.6–2695.3)                                             | Pass: +10.8 ms, limit ≤50 ms |
| Card/desktop LCP, ms        | 420 (116–440)                        | 420 (408–424)                                                      | Pass: zero median growth     |
| Create/desktop CLS          | 0.0036503358691808126 (same min/max) | 0.0036503358691808126 (0.0036503358691808126–0.004880350397055041) | **Fail: maximum grew**       |

Seven of eight route/device groups pass; desktop/create fails. CLS requires both fixed median and maximum to be no greater than baseline, with no tolerance. Both medians are equal, but the fixed maximum grows by 0.0012300145278742284. All other LCP, CLS, conditions and request-before-root-commit checks pass. Empty reporter stderr means no artifact-validation error; a failed numeric gate still sets exit code 1. Collection completion is not acceptance.

The added CLS occurs only in fixed desktop/create sample 5, which also has early LCP (116 ms) and conditions readiness (220.4 ms versus 456.2–473.4 ms for its other four visits). This is correlation, not a source attribution. Existing artifacts retain aggregate CLS without shift timestamps or source rectangles. The separate repair diagnostic contains one draft/mobile pair, so it cannot identify the desktop/create shift or establish a profiled limiter. No speedup or causal card-LCP repair is claimed; machine scheduling noise for the comparison remains unquantified.

Repair-specific held-chunk checks passed **4/4**: create/draft conditions on desktop/mobile, `.cache/hydration-repair-20261203-held.log`. The coordinator handoff records prior independent code-review approval of the conditions repair and 32 focused tests passed; this diagnostic review did not independently recover that review transcript or test output. It does not reopen the recorded source approval. The earlier **767 passes / 41 skips predate this repair** and are not post-repair regression acceptance. The supplementary `tests/perf/vacancy-forms.spec.ts` comparison, omitted screenshot-spec assertions, applicable dev-ui geometry checks, review of the completed acceptance evidence and hosted CI remain open. Previous passing source and runtime evidence retains its original scope.

### CLS source diagnostic

Five alternating input-free desktop/create pairs completed on the unchanged builds, using `.cache/hydration-cls-20261203.mjs` and a single copied saved session for the original recruiter identity. Private numeric artifact: `.cache/hydration-cls-20261203-89b4ef14-e95c-41fb-b253-c373f03a8eac.json`, 20:46:30–20:46:56 UTC. All ten visits completed with zero browser errors, zero non-aborted request failures and no collector overflow. There were 27 explicitly counted `net::ERR_ABORTED` requests. Host CPU utilization across visits ranged from 6.72% to 20.59% over 11 logical processors; this aggregate does not exclude individual-core scheduling noise.

**Causal verdict for the added CLS: inconclusive; it did not reproduce.** Both sides have CLS median/min/max 0.0036503358691808126 over five visits each. Every visit records the same three input-free shift values: 0.00004686445071373457 in an unclassified top-right region, followed by footer shifts of 0.0014928653335048012 and 0.002110606084962277. Source rectangles directly attribute the latter two shifts to descendants of the static `form-page-footer` slot. They explain the common baseline CLS, not the additional 0.0012300145278742284 from the original failed fixed sample. No conditions/content shift source was recorded in these ten visits. The slot-level collector cannot identify the precise descendant or state transition; a footer readiness-message transition is a source-code hypothesis, not a demonstrated cause of the added shift.

The collector retains shift timestamps/values, static slot labels, numeric source rectangles, geometry transitions, chunk/font/readiness timings and host CPU utilization. It does not export DOM text, arbitrary selectors, URLs, credentials, screenshots or traces. Syntax, four synthetic collector checks and completed-artifact count/error/source-rectangle checks pass. The extra instrumentation affects timings; this run makes no speedup claim and cannot replace the failed comparison.

The first diagnostic stopped after one baseline visit because its new request-failure accounting counted three aborted requests without classifying them. Its failed artifact remains `.cache/hydration-cls-20261203-36834fe4-f471-47d4-9c71-cd2393b2d93a.json`. One collector-only correction retains all failures and counts aborted requests separately; other failures still invalidate collection. No product repair or performance threshold changed. The server launch initially required a process-local PowerShell execution-policy flag; no machine policy changed. Both newly owned servers were stopped, ports 3100/3103 were verified clear and the shared execution lock was released after collection.

Do not repeat the comparison or diagnostic solely until the anomaly disappears or reappears. A next causal experiment, if commissioned, should control conditions/content response ordering and observe static footer control/status geometry transitions without typing or submitting. It must test a named state-transition hypothesis on both builds, separately from acceptance measurements. The original 80-visit comparison remains **failed**, with the follow-up coverage gates above still open.
