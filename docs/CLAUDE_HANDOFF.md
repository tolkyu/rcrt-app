# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-07 (B1b-1 virtualizer and CARD-T0/01 integrated; C2a in PR36)

- 2026-12-07: B1b-1 `95fe07a` (persistent virtualizer, review fixes, harness anchor/overflow-anchor PASS), CARD-T0/01 `8ed8cb4` and card plan `61de506` integrated into recovery. Owner rule: no comments in code (CLAUDE.md §4 updated in PR36). C2a create API: PR36, branch `tolkyu/c2a-create` (history rewritten once for a gitleaks false positive). Codex: CARD-02 then CARD-03, one worker at a time.
- 2026-12-07: B2b list loading skeleton `7275412` integrated (shared geometry module `candidates-list-geometry.ts`, harness skeleton→list swap ≤ 0.5 px at 390/1320/1440). Tests 393/393.
- 2026-12-07: PR36 C2a create API merged to main `91853c6`. CARD-02 history text and CARD-03 card queries (Codex, `d25aad8`) integrated; candidate tests 489/489. Next: B3 consumer (list worker), C2a-2 dedupe, CARD-04 (Codex).
- 2026-12-07: CARD-04 card access lifetime (Codex `8d61187`, independent review APPROVED) integrated; candidate tests 520/520. B3 consumer `2718136` on `tolkyu/c1-list-consumer`: CHANGES REQUESTED (retry after retained data, generation key/scroll reset, jsdom pragmas); fixes B3-R1 in progress. Queued: C1-R2-C1 return-path callers.
- 2026-12-07: B3 consumer integrated (`9684cac` after R1/R2 fixes; Codex re-review confirmed R1, root focused check of R2). New `unit-candidates-dom` jsdom project; all jsdom pragmas removed; `test:unit` covers all three projects. Tests 561/561. PR37 C2a-2 dedupe green CI but security CHANGES REQUESTED (cap check-then-act race); fix C2a-2-R1 queued on the C2a worker (usage limit until 15:40Z). Next list: C1-R2-C1 callers, then R2-D.
- 2026-12-07 (later): Codex out of limits; owner: Claude's own workers take every lane. Integrated with independent reviews APPROVED and review notes fixed by root: C1-R2-C1 return callers `b010f6a` (security), CARD-05 `9093dfc`, CARD-06 `bf4a823`, R2-D list layout/page `d226887` (security; build OK, /candidates first load 165 kB). jsdom candidate projects use `tests/unit/dom-setup.ts` (asyncUtilTimeout 5 s) against load flakes. Route `/candidates` exists but is not in navigation. Next: CARD-07 review/integration, CARD-08..09, candidate E2E specs + screenshots + full gates, then nav exposure. PR37 C2a-2-R1 in progress.
- 2026-12-07 (evening): PR37 C2a-2 dedupe merged `b4ba2e0` (security re-review APPROVED). CARD-07..10 integrated (history row/feed, card view, route `/candidates/[candidateId]` 158 kB) after reviews; root fixed notes. List E2E specs + 22 PNGs on `tolkyu/c1-list-e2e` `f8257aa`; design review NEEDS FIXES (filters toolbar, mobile filter sheet, plural copy, options-failure state, coverage); `/candidates` initial JS 184.1 kB > 180 kB budget. Open gates before nav exposure: list polish + budget (C1-R2-F), card integration/HTTP authz tests (plan gate), card skeleton on client nav (perf), CARD-11. In flight: C2a-3 cap hardening (list worker), C2b edit API (new worktree `D:/orca/recruiting-app/c2b-edit`).
- 2026-12-08: owner allows more than 2 parallel agents (speed). Merged to main: PR38 C2a-3 `000e14c`, PR39 C2b edit `b51aebe` (D159: edit only owner/sourcer, Head Recruiter vertical, Admin). Recovery `95a0e20`+: list polish + 74 list PNGs (design: 2 items left: count copy, 1440 toolbar one row → in CARD-11 slice), CARD-GATE HTTP authz tests + card E2E + 6 card PNGs. In flight: CARD-11 card entry + bundle trim (list worker), C2c former employee (c2b-edit worktree), C4a add to vacancy (migration 0020, worktree c4a-add-to-vacancy), C3a CV upload (0021, worktree c3a-cv-upload). Isolated test Postgres container hris-recruiting-test-postgres-1 (port 55332) used for integration tests.

- 2026-12-08: C1-R2-F list polish on `tolkyu/c1-list-polish` (toolbar, phone filter sheet, states and copy, 66 PNGs, `/candidates` 179.49 kB gzip, root cause of the sheet-open refetch fixed with per-part Suspense). Review pending; details in PROGRESS. E2E sign-in budget: 30 per 15 min per IP, so at most two Playwright runs per window (11 sign-ins each).

### Earlier in this checkpoint (2026-12-06)

The owner made Claude the main coordinator again on 2026-12-06 («ти головний»). Codex works on lanes that Claude assigns. Codex is currently stopped at its usage limit; its coordinator mail waits for a person to continue the chat. Existing rules stay: at most two active specialists, max two open PRs, merges only on green CI with true merge commits, shared lock `D:/recruiting-wt/.integration.lock`, no Phase 3, M9, VAC-01-2 B or deployment, no shared-DB reset.

- Recovery branch `tolkyu/c1-ui-recovery` integrates:
  - B0 filters, B1a cells and B2a error/pager widgets (earlier checkpoints);
  - **B1b-0 bootstrap** from `tolkyu/c1-list-bootstrap` `8c52092`;
  - **C0 return-path helper** from `tolkyu/c1-return-path-plan` `cf38ff4`;
  - main `4e6de97` (M8-C plus PR35 docs).
    Nothing is exposed yet: no route, view or navigation.
- **B1b-0** CSS-responsive real-data SSR bootstrap, the D151 column widths and the event-driven origin tracker. The tracker samples in rAF bursts that stop after 3 stable frames (cap 30), so it uses 0 rAF while idle. Production is 337 lines.
  - Source gates: Codex critical code/design, security, QA and perf-source gates passed on `374a6da`. After those gates, an independent Claude review of `374a6da..ef75ca2` returned APPROVED, and all notes were fixed in R4 (`eebf6b9`, `89db95d`, `8c52092`). Mounted tests: 65/65.
  - Controlled native SSR→hydrate harness (ignored `.cache/c1-bootstrap-runtime` in the bootstrap checkout; real globals.css, Inter, uk messages, synthetic DTOs):
    - Hydration: 0 px component shift, node identity kept, hidden presentation pruned, no table in hydrated mobile, 4/6 native columns, no cell overlap or content overflow, one-line headers, «Рекомендація» fits (0.16 px headroom at 1280/1320).
    - Origin: 4/4, upstream ±120 tracked within 2 frames.
    - Lifecycle: 2/2, idle 0 rAF; a resize causes a 4-frame burst.
    - Passive traces: idle cost is not measurable; while upstream content moves, about +18–27 ms/s main-thread time (n=1 per scenario).
    - Limits: fractional viewports and the hidden-tab check are UNAVAILABLE_SETUP. The controlled shell wrapper is not the real route. Real-route CLS/LCP/INP and bundle size are not measured.
  - Product repairs found by the harness: tag badges overflowed the fixed tags column (`67e634d`), and «Рекомендація» was too wide for Джерело at 7rem (D151 changed to Джерело 8, Теги 8).
- **C0** `canonicalCandidateReturnPath`: a pure helper with an open-redirect-safe output set. The independent review returned APPROVED; notes 1–4 were fixed in `cf38ff4`; tests 73/73. No callers are wired yet.
- **Docs PR35** merged as `4e6de97` on green docs CI: Phase 2 readiness audit (`docs/stories/phase-2-readiness.md`), owner decisions D151–D158 (Q-100 b, Q-200..Q-208 and defaults). The remaining Phase 2 stories are ready, except BONUS-05-1 (Phase 4).

## Next

1. Done: B1b-1, B2b skeleton. Next list work: the B3 consumer. Card: CARD-02..11 per [card plan](architecture/c1-ui-r2d-card-plan.md). C2a-2: duplicate HIDDEN/VISIBLE and the 20/day probe cap before any UI uses POST /candidates.
2. Skeleton and remaining renderer states, then the B3 consumer (raw-query lifetime, access latch) and the C0 callers. Then the route/navigation exposure with full critical/security/QA/perf/browser/build gates, and the candidate E2E specs.
3. Then the build order from `docs/stories/phase-2-readiness.md` (C8 share, C2a create plus dedupe, C2b edit, C4a add to vacancy, …).
4. Draft PR28 (hydration dead press) keeps its original CLS failure; it is the only other open PR.

## Resources and preserved work

- Worktrees: `D:/orca/recruiting-app/c1-list-bootstrap` (harness and runs in ignored `.cache`, GO files in `.cache/c1-go`), `D:/orca/recruiting-app/c1-return-path-plan`, `D:/orca/recruiting-app/ba-p2-readiness` (merged). No lease is held after this checkpoint; the shared lock is absent.
- Persistent Supabase 55322 unchanged; no reset, reseed or rate-limit deletion. Original candidate WIP, M7 dirty captures and the larvacean D137 document are preserved.
