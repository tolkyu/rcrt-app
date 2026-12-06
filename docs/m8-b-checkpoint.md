# M8-B — positions checkpoint

2026-12-05; initial base `56d482d`, isolated `tolkyu/m8-positions`. MEDIUM complexity, standard visual risk. Root lease `codex-m8-positions-20261205`; no B merge/deployment or F10 acceptance.

## R1 source preparation

- Row-local coarse minimum width44; mobile cards/empty/skeleton radius12; catalog-only decorative shadow removed. Shared Button, handlers, grant checks, URL/grouping, focus keys and content-visibility preserved.
- First focus repair: mobile route-scoped document scroll-padding. Installed Tailwind compiled the ancestor selectors; independent code review confirmed matching/cleanup. Temporary browser probe on unchanged source repaired ordinary scrolling and all16 Tab destinations. It **did not remove two initial covered controls / two axe findings**. R1 remains partial.
- New read-only 12-case geometry spec for390/767/768/1024 includes both dimensions, separation, ordinary scroll, real Tab and axe. Initial coordinate typing fixed once with `satisfies`; pre-runtime self-review replaced rounded-corner samples with actual edge midpoints. No threshold or centered-scroll workaround.
- Engineer47 focused units, typecheck, lint/format/diff PASS. Independent source review PASS. Fresh executable implementation, complete changed-screen E2E, security/performance/visual gates remain unrun.

## Verified baseline and proposed R2

- Identical positions source at `8c45c61` and base `56d482d` verified. Owner's M8-A server3100/PID18592 served that unchanged positions code for read-only diagnostics; no mutation requests were allowed.
- At390×844,16 actions have minimum155.375×44; two initial centers are covered, ordinary scroll does not move, six forward-Tab destinations are obscured. At768, minimum40×44; at1024, minimum128.296875×44.
- [UX design](ux/m8-b-occlusion-design.md) proposes a bounded mobile main with one scrollport for all pre-footer content and a separate flow footer. No viewport hook or shell source change. Existing short-landscape document flow remains.
- Temporary DOM/CSS prototype1 PASS at390×844,320×568,390×400,767×320,767×280,768×1024,1024×900: initial axe violations0; ordinary scrolling reaches all16 actions; forward Tab16 at every size and reverse Tab16 at mobile sizes; no hit-test failures or horizontal overflow. Normal phone mode has zero outer document scroll and one local scrollport; short landscape uses one document scroller. This is **prototype evidence**, not proof of a built React implementation.
- Private ignored evidence remains in sibling `m8-detail/.cache/m8-runtime/positions-*`; source/data untouched by those probes. First initial-overlap repair candidate passed; further product work must retain original failures and the two-repair cap.

## R2 source and fresh build complete

- Implemented the proven one-scrollport/flow-footer layout, mobile static group headings and a scoped six-line CSS variant; shared shell/hook/state/handlers unchanged. Independent code and security source review PASS. One confirmed local-overflow blocker was fixed only in the mobile group heading, with canonical worst-name regression coverage.
- Fresh build and size exits0; artifact `WnvZD_uSc2cJEFY_J_DpC`, positions163.71kB gzip/180kB cap. Installed CSS/manifest independently verified; no runtime performance claim. Engineer47units/typecheck/lint/format and final new-test static gates PASS.
- Geometry spec358lines,36 cases per normal project; complete B inventory170 collected, zero actual B browser executions. Old A server cannot establish B acceptance. [Source/build review](review-m8-b.md), [QA](qa-m8-b.md).

## M8-A integration — 14:38 UTC

- A PR31 merged as `284d5d3` after all13 full hosted jobs passed on `2dcacd2` (run `47529451783`). Post-merge main run `47531369354` remains in progress at this checkpoint.
- Integrated main conflict-free as `5136687`; all four B product/test files remain byte-identical to `2df1a6f`. No repeated passing unit or A browser suite.
- Fresh combined build and size exits0; artifact `hdkvuI4jsm-fYpZuz0us2`, logs `.cache/m8b-runtime/combined-{build,size}.log`. The earlier B-only artifact is superseded for runtime acceptance.
- Owner instructed to switch manually from A to B only after this build completed. A PID18592 still served3100 at the last observation; no B runtime acceptance yet. Automatic server launches remain rejected by approval review (`blocked by policy`); no alternate launch was attempted.

## Actual local gates complete

- Exact B artifact verified on the owner-started server. All170 distinct cases PASS, no skip/failure/missing/duplicate IDs or repeated passes; root independently reconciled the raw ledger. Geometry72 includes initial axe, targets, ordinary scrolling, focus and dialog lifecycle. One named pending-MFA fixture renewed; no reset/reseed.
- Six approved PNG pairs match latest copies; independent UX PASS. Five initial captures and one ordinary-scrolled inactive mobile image show both initial separation and Activate. Initial inactive image retained privately. Gallery regenerated; no extra screenshot permutations.
- Bounded actual runtime observations: real SSR and post-hydration300 rows error-free at390/768/1440 with correct native scroll. Original detached-SSR fixture418 and failed first visibility event retained; repair2 PASS. Large synthetic desktop replacement shifts0.605642/0.461592 remain a limitation, not general CLS/capacity acceptance. Hosted performance gate remains required. [Performance](perf/review-m8-b.md).

Next: publish this evidence to draft PR32, wait current draft checks green, then ready/full hosted CI before an authorized merge commit. Local slice gates complete within recorded limits; no deployment or whole-M8 acceptance. C combined artifact is separately ready for its owner-started server and64-case matrix. PR28/32 occupy the two publication slots.
