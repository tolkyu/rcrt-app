# CI performance summary (TASK B)

- The performance job appends fixed tables to `GITHUB_STEP_SUMMARY`, including after a failed probe. No additional artifact is published. Existing checks, thresholds, reporters and exit codes are unchanged.
- Initial JavaScript uses the existing production build: `client-size-config.mjs` selects each page plus ancestor layout/template chunks; the existing size-limit file plugin sums per-file level-9 gzip bytes. The summary captures its JSON privately, selects exact fixed page names and divides bytes by 1000. It does not rebuild. Limits remain 185 kB for create/draft edit and 180 kB elsewhere. Negative headroom is preserved.
- Lighthouse reads `tests/perf/results/lighthouse/summary.json`: three cold runs per fixed route/device, LCP/CLS medians and diagnostic TBT. Runtime reads `foundation.json` and the four fixed `.cache/d117-perf-{device}-{route}.json` checkpoints. Foundation has three runs; forms require five successful completed runs. Runtime output shows medians; form paint-response median pools six actions per run. These laboratory event/paint proxies are not field INP.
- Producer `probeVersion: 1` identifies these probe semantics. Bump this and the summary contract after measurement changes. Missing, invalid, nonfinite or incomplete metrics yield `no data`. Zero CLS/TBT is valid; zero LCP/readiness is unavailable.
- Input JSON is capped at 1 MB per fixed file; subprocess output is capped at 1 MB and commands at 10 seconds each. Raw subprocess output, exceptions, arbitrary keys, URLs, query strings, DOM, user data and attachments are never emitted. Only finite numeric values and code-owned names reach the Markdown tables.

## Optional main baseline

There is no existing comparable main baseline source. This slice adds no retrieval, download, upload or baseline artifact. CI therefore shows `no data` for deltas by default. A separately verified local `.cache/perf-main-baseline.json` may supply:

```json
{
  "source": "main",
  "routeSet": "foundation-forms-v1",
  "runnerClass": "ubuntu-latest",
  "probeVersion": 1,
  "values": [
    { "route": "/profile", "device": "desktop", "metric": "lcp", "value": 200 }
  ]
}
```

The route-set identifier covers profile, users, verticals, priorities, audit, create and draft on desktop/mobile-4g. Baseline producers must prove main provenance and identical route set, runner class and probe semantics before placing this file. The formatter checks these fixed metadata values, current `PERF_SUMMARY_RUNNER_CLASS`, metric enums, finite numbers and uniqueness per metric; it cannot independently attest file provenance. Delta is current minus main in the metric's units; a missing pair stays `no data`. Lighthouse and bundle deltas are not inferred from runtime values.

## Verification

`corepack pnpm exec vitest run --project unit tests/unit/perf-summary.test.ts` covers positive/missing/zero/nonfinite values, incomplete samples, baseline compatibility and hostile strings. Unit tests are outside both perf Playwright test-match lists. No product routes, dependencies or budget gates change. Overhead and browser privacy canary are orchestrator gates; no probes or production build are rerun for this slice.

### Slice evidence (2026-12-01)

- Base: `339c52dbdbb8fa7b95d37cbc1359284694a01e3a`; clean isolated checkout, branch `tolkyu/perf-ci-summary`. Complexity MEDIUM; critical diagnostic-privacy boundary. Three bounded specialists used (implementation, code review, security review), at most two active together; no nested delegation. Token/cache/cost totals are unavailable.
- Formatter units: **13/13 PASS**; existing report-privacy units: **24/24 PASS**. Project `pnpm typecheck`, focused ESLint/Prettier, `git diff --check` and checksum-verified **actionlint 1.7.7 PASS**.
- One blocking review repair: an even pooled sample count initially returned the upper middle value. Real failing proof returned 40 instead of 35; corrected median and overflow regression pass. Independent code review: **APPROVED** after focused verification; independent security review: **PASS**, with external baseline provenance remaining an explicit limitation.
- Added CLI overhead on this Windows host: five complete CLI runs against a synthetic Next manifest with 20 pages and 64 unique 64 KiB incompressible chunks, using the real existing size-config and size-limit executables. Median **1.25 s**, range **1.20–1.44 s**; all five emitted numeric size rows without raw stdout/stderr. The timed work includes actual gzip processing and file output, bounded by process startup/compression. This is a fixture overhead check below 30 s, not an application performance comparison or an Ubuntu CI timing claim.
- Real CLI hostile-input proof: **PASS**; a synthetic credential/HTML/URL marker in numeric source files never reached the summary or stdout/stderr. Missing positive metrics remained `no data`, and valid zero CLS/TBT survived.
- Hosted privacy canary and all checks passed in run `46674219350`; PR #18 merged as `7b349ac`. The coordinator explicitly deferred the duplicate local browser canary under D129 because its shared lock was occupied by a long-running screen suite. Production build, authenticated probes, integration/DB and full local suites were not rerun locally.
- Rendered summary for run `46674219350`: **not captured**. The available browser is signed out and the REST check output does not expose step summaries; no replacement numbers were fabricated.
- Follow-up: the same validated Markdown is also written to step stdout so `gh` can read future runs. The real CLI regression first failed because stdout was empty while the summary file contained the tables, then passed after adding the shared-text stdout write. No raw input or child-process output is logged.
