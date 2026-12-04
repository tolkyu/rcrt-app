# Handoff — current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Continue independent work while hosted CI runs; do not wait on GitHub.

## Checkpoint — 2026-12-04 (Codex coordinator, work in progress)

Owner authorized autonomous Phase 2 continuation, recovery of both stopped-session leases and merge only after green CI. At most two open PRs. Phase 3 and VAC-01-2 B remain unauthorized. Preserve stopped dirty trees; never stash or reset persistent data.

- Main `3052028`: PR #26 tooling and PR #25 operational-fields API are merged; post-merge CI `47114960801` passed. Do not reopen completed D117, M3–M6, M10, C1 read APIs or TASK B.
- **M7-R1 / PR #27:** `D:/orca/recruiting-app/m7-resume`, branch `tolkyu/m7-resume`. All 13 hosted checks passed on `053991b`; final readiness-test/QA checkpoint changes need fresh hosted CI after publication. Application source still matches that verified build. Code/security reviews, four inspected header-state captures and paired latest copies are published; gallery generation passes. [Visual check](ux/review-m7-r1.md), [security](security/review-m7-r1.md), [QA](qa-m7-r1.md).
- R1 build/size passed; tool-reported decimal kB: list 173.33, create 181.52/185, own-draft edit 182.10/185. Rounded values are not exact byte counts or runtime performance proof. Local matrix COMPLETE: 28 files / 984 cases, 925 pass, 59 existing conditional skips. Cohorts pass/skip: desktop355/5, mobile335/25, request-desktop124/8, request-mobile111/21. Initial test failures and focused corrected rechecks remain separately recorded. Accidental broad runner invocation was stopped and excluded.
- One mobile account-menu test failed then passed unchanged. Its navigation check now waits for actual trigger React props; focused desktop/mobile checks pass. This is not an early-press product fix. Unchanged main UserMenu renders an SSR button; separate Phase 2 interaction investigation remains open, cause unconfirmed.
- **Hydration / draft PR #28:** `D:/orca/recruiting-app/vacancy-hydration-fix`, pushed `df2512a` after main integration `a3eeb7f`. Static/tests/quality pass; draft browser/performance jobs skipped, not acceptance. Repaired 80-visit comparison FAIL: 7/8 groups pass; create/desktop maximum CLS 0.00365034 → 0.00488035. Ten diagnostic + 30 controlled visits did not reproduce extra shift; only common footer status-width shifts proved. No speculative product patch or threshold change. [Full evidence](https://github.com/tolkyu/rcrt-app/blob/df2512a/docs/qa-hydration-fix.md).
- Hydration diagnostics serve old measured base `e0efb19`, mapped by exact fingerprint to conditions commit `9f0c030`; not integrated-current acceptance. Four repaired held-chunk checks pass; 767 older regressions predate repair. Remaining 21 whole create/draft files include 6 screen specs: 586 collected, not passes; supplementary interaction and original CLS gates open. Newman/dev-ui CI-only.
- **M7-R2:** `D:/orca/recruiting-app/m7-verify`, branch `tolkyu/m7-r2`, baseline `053991b`. Six components/two unit suites/new geometry spec/QA report recover compact local filters, three-line titles/full title access, matching skeleton and urgency styling. Original role/viewport columns, overflow and 22rem inspector preserved; no COLUMN_DROP/shared FilterBar change. 75 focused units/typecheck/lint and independent code/security reviews pass; runtime/build/size still pending. Root strengthened the geometry test's single-line loaded/loading row comparison; not yet executed. No third PR.

## Next

1. R1 local gates are complete. Publish final QA/test changes, require green CI on final head, then merge PR #27 with merge commit. Do not rerun the passing local matrix.
2. R2 code/security reviews pass. Runtime QA now owns the next exclusive slot: measure first-row position on transferred R1 server, stop those verified PIDs, build/size R2 and run new geometry tests before its narrowed 25-file/946-case shared-screen matrix. No screenshot-derived baseline constant. Continue work during CI.
3. Keep hydration draft blocked until functional, interaction, originalCLS and final acceptance gates close. Investigate early account-menu interaction separately.
4. Continue M8/M9/M11, preserved candidate UI and C2 by dependencies. D137 purge/restore explicit; VAC-01-2 B separate GO.

## Resources and ownership

- Shared execution lock `D:/recruiting-wt/.integration.lock`: named owner, phase <=10 min, no overlapping build/Playwright/integration; only own verified PIDs stopped. Reuse sessions; coordinate named refresh and rotating tokens.
- Persistent Supabase port 55322 started without reset: never reseed users/vacancies or delete rate-limit rows. Disposable DB 55332; migration 0018 reserved.
- Active root leases: `codex-m7-continue-20261203` (R1), `codex-m7-r2-20261203` (R2). Hydration lease released after clean pushed checkpoint. Assigned workers share root lease and disjoint files.
- R1 QA explicitly transferred servers 3100/PID17944 and 3101/PID864 to coordinator; R2 QA is authorized to verify/reuse them for baseline measurement, then stop those exact processes. Metadata remains in R1 `.cache/m7-r1-qa/server-*.json`.
- Preserve original `D:/recruiting-wt/m7` source and approximately 876 dirty PNGs, older `m7-recovery`, candidate `c1-ui` WIP `a10f027` plus captures and dirty `c1-cardui`. Never bulk-copy or discard.
- M7/hydration MEDIUM/standard with required code/security/QA/perf gates. Two active workers max, no nested agents. Usage/cost unknown; no savings claim.
