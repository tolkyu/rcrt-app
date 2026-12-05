# M8-B — positions checkpoint

2026-12-05; base `56d482d`, isolated `tolkyu/m8-positions`. MEDIUM complexity, standard visual risk. Root lease `codex-m8-positions-20261205`; no merge/deployment or F10 acceptance.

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

Next: implement/review the proven R2 layout, build and measure the fresh artifact under the shared lock, then validate actual React/dialog/focus/navigation behavior and the full positions matrix. Only two PRs may be open; M8-A PR31 and hydration PR28 currently occupy both slots. Keep this branch separate until its gates and publication slot are ready.
