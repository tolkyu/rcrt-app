## Checkpoint - 2026-12-29 (phase 4.1 in work)

- Claude coordinates; Codex is on pause. Agents: Sonnet, effort medium. Only Claude edits this file.
- Merged: PR 90 to 181. Phase 3 is complete. Phase 4 has the owner's «go»; bonuses (4.1) first, then statistics.
- 4.1 slices are in [ADR-032](../adr/032-bonuses-phase-4-1.md) §12. Done here: a1 to a4, d1, d2, Team Lead home. In work on separate branches: b (vacancy amount, reviewed), c1 (requests API), e (bonus parts, migration 0053). Next: c2, f, g, h, i.
- Next free: decision D319, question Q-296, capture 496 (496 to 498 belong to slice b), migration 0054.
- A new migration must have a later journal time than the one before it and a snapshot built on the final previous one: run `node scripts/check-migrations.mjs` after every merge of branches.
- Full redesign: after phase 6, before phase 7. Until then only usability defects.
- Demo clicks and deployment notes: closing entries of 3.6 and 3.7 in [PROGRESS](../PROGRESS.md). Design: [ADR-030](../adr/030-probation-phase-3-6.md), [ADR-031](../adr/031-admin-force-move.md); stories: [phase-3-7](../stories/phase-3-7.md).
- Moved to Phase 5: notices to people, settings screen for the reason lists (D298). A force move already stores its addressees (D300).
- `p3-s11-pr` holds the shared `node_modules`: never delete it.

## Checkpoint - 2026-12-28 (3.5 started, wave 1 in work)

- Claude coordinates; Codex is stopped. Agents: Sonnet, effort medium. Only Claude edits this file.
- Merged: PR 90 to 161. Part 3.4 (polygraph) is on `main`; parts 3.1b, 3.3 and 3.4 close with the PR of `tolkyu/p34-closing`.
- Next free decision number: D278. Next free capture number: 428.
- Demo data for the polygraph: `pnpm db:seed:polygraph` (optional, local only). Demo clicks: closing entry in [PROGRESS](PROGRESS.md).
- Owner gallery: `D:/orca/recruiting-app/phase-3-gallery/index.html` (copy of `screenshots/phase-3` on `main`).

**Part 3.5 (offer).** [ADR-029](adr/029-offer-phase-3-5.md) accepted (D263 to D275); stories: [phase-3-5](stories/phase-3-5.md). Wave 1 in work on branches `tolkyu/p35-*`: E0, A0, D0, K0, P0. Decisions and ADR: branch `tolkyu/p35-adr`. UI texts approved (D276); letter inputs complete (D277).

## Checkpoint - 2026-12-24 midday (3.1 closed, building 3.2)

- Claude coordinates and runs all lanes; Codex is stopped. Only Claude edits this file.
- Merged: PR 90 to 114. **Part 3.1 is closed** (PR 114, `a476baf2`, `main` run green). Last migration on `main`: 0040. The shared local stack has 0039.
- Owner decisions: D200 to D206. Open with the owner: company name for letters.
- Owner gallery: `D:/orca/recruiting-app/phase-3-gallery/index.html` (copy of `screenshots/phase-3` on `main`).

**Part 3.2** (slices of ADR-025 §15). On `main`: B0, M1c, D1a, D1b, E1a, E1b, E2a, E2b, E2c, C1a, C1b-1, B1a.

| Slice         | Branch                           | Checkout            | State                                                                                        |
| ------------- | -------------------------------- | ------------------- | -------------------------------------------------------------------------------------------- |
| C1b-2         | `tolkyu/p32-c1b2-calendar-grid`  | `c2a-create`        | PR 115, both reviews done                                                                    |
| B1b, B2a, B2b | `tolkyu/p32-b2b-reschedule`      | `pr55-finish-1213`  | Security and code review passed, findings fixed; held by the released list                   |
| B1c           | `tolkyu/p32-b1c-result`          | `c1-list-bootstrap` | Both reviews passed, small fixes in work; then one PR with B1b, B2a and B2b (migration 0041) |
| R1            | `tolkyu/p32-r1-card-read`        | `c1-list-bootstrap` | Started                                                                                      |
| W1            | `tolkyu/p32-w1-letters`          | `ba-p2-readiness`   | In progress (migration 0042 reserved)                                                        |
| T1            | `tolkyu/p32-t1-tasks`            | `pr55-finish-1213`  | In progress (migration 0043 reserved)                                                        |
| U1a, schedule | `tolkyu/p32-u1a-schedule-dialog` | `p3-s11-pr`         | Browser specs and images in progress; the result dialog waits for B1c and R1                 |

Next: U1a result dialog, U1b, U1c, U2, U3, Q1.

- Release steps are in `docs/ops/deploy-checklist.md`; `pnpm cron:schedule` is required before candidate email is switched on.
- The limit «200 ms» of the audit screen in `tests/perf/foundation.spec.ts` failed once with exactly 200 ms on `main` (run 51542370936); the next run was green.

## Checkpoint - 2026-12-25 night (3.2 closing, 3.3 started)

- Claude coordinates and runs all lanes; Codex is stopped. Only Claude edits this file.
- Merged: PR 90 to 122. All slices of part 3.2 are on `main`. Last migration on `main`: 0043.
- Closing PR of 3.2: branch `tolkyu/p32-closing-docs` (documents, theme menu, task rows, D222, lazy card history).
- Decisions D214 to D223 were taken by recommendation; show them to the owner. Next free: D224, migration 0045.
- Owner gallery: `D:/orca/recruiting-app/phase-3-gallery/index.html` (copy of `screenshots/phase-3` on `main`).

**Part 3.3** (stories `docs/stories/phase-3-3.md`, ADR-026, slices in its section 12; both on `tolkyu/p33-stories`). Not merged.

| Slice        | Branch                      | Checkout            | State                           |
| ------------ | --------------------------- | ------------------- | ------------------------------- |
| R1, R2a, R2b | `tolkyu/p33-r2b-contract`   | `pr55-finish-1213`  | Reviews passed (migration 0044) |
| R6           | `tolkyu/p33-r6-handover`    | `c2a-create`        | In progress                     |
| R4, R3       | `tolkyu/p33-r4-r3-settings` | `c1-list-bootstrap` | In progress                     |
| R0           | `tolkyu/p32-closing`        | `ba-p2-readiness`   | In progress, ships with 3.2     |

Next: R10, R8, R12, R14, then R7, R9, R11, R13 one after another (shared card files), R15.

## Archived checkpoint - 2026-12-24 morning (closing 3.1, building 3.2)

- Claude coordinates and runs all lanes; Codex is stopped. Only Claude edits this file.
- Merged: PR 90 to 111. PR 112 (calendar page) is in CI. Last migration on `main`: 0039, applied to the shared local stack.
- Owner decisions: D200 to D205. No open question to the owner except the company name for letters.

**Part 3.1, closing.** One PR joins the three branches, then the owner gets one report with gallery and demo script.

| Branch                   | Checkout           | State                                                                                       |
| ------------------------ | ------------------ | ------------------------------------------------------------------------------------------- |
| `tolkyu/p3-1-closing`    | `pr55-finish-1213` | QA check done; vacancy Team Lead dialogs (UX §5) and expired undo (UX §2.8) in browser runs |
| `tolkyu/p3-1-perf`       | `c2b-edit`         | Done, `6b9a119c`                                                                            |
| `tolkyu/p3-1-addressees` | -                  | Done, `c3ca29a9`; needs a short security look (`entity_event` allowlist)                    |

**Part 3.2** (slices of ADR-025 §15). On `main`: B0, M1c, D1a, D1b, E1a, E1b, E2a, E2b, E2c, C1a.

| Slice | Branch                          | Checkout            | State                                                                                     |
| ----- | ------------------------------- | ------------------- | ----------------------------------------------------------------------------------------- |
| C1b-1 | `tolkyu/p32-calendar-page`      | `c3a-cv-upload`     | PR 112                                                                                    |
| C1b-2 | `tolkyu/p32-c1b2-calendar-grid` | `c2a-create`        | In progress; only 1.2 kB of first-load budget is left                                     |
| B1a   | `tolkyu/p32-b1a-close`          | `c1-list-bootstrap` | Two review blockers in work: undo to the current Team Lead, reason of a decline on behalf |
| B1b   | `tolkyu/p32-b1b-schedule`       | `c1-list-bootstrap` | Done, `e6d343f4`, not reviewed; held until the dialog of U1a exists                       |
| B1c   | `tolkyu/p32-b1c-result`         | `c1-list-bootstrap` | After B1a                                                                                 |
| B2a   | `tolkyu/p32-b2a-change`         | `ba-p2-readiness`   | In progress                                                                               |

Next: B2b, W1 (letters from the actions), R1, T1, U1a to U3, Q1.

- Release steps are in `docs/ops/deploy-checklist.md`; `pnpm cron:schedule` is required before candidate email is switched on.
- The D188 leak (reason of an earlier Team Lead visible after undo) is on `main` until B1a merges.

## Checkpoint - 2026-12-20 night (Phase 2 closed, waiting for «go phase 3»)

- Claude coordinates and merges. Codex is stopped at its usage limit and will not auto-continue; when the owner resumes it, it reads the queued mail (PR 87 done, wait for an assignment). Only Claude edits this file.
- Merged: PR 83 (reject/withdraw at NEW, share), 84 (ADR-024, D194), 85 (attachments, migration 0034), 87 (former-employee flag, merge duplicates; Claude finished it), 88 (Phase 2 close: 107 recaptured card PNGs, [summary](phase-2-close.md)). No open PRs.
- Owner has to: approve copy proposals 1–7 in [phase-2-close](phase-2-close.md) (next decision D195), then say «go phase 3». No Phase 3 code before that. Slices and lanes: [ADR-024](adr/024-pipeline-phase-3-1.md). Next free migration 0035.
- Run `pnpm storage:ensure` in each environment: private `attachment` bucket.
- Local e2e/capture runs: checkouts may have `.env` with old 583xx ports; Playwright does not load `.env` (cv/photo specs need `SUPABASE_URL` exported). 5 candidate-list PNGs differ in height from fixture data, not recaptured.

## Archived 2026-12-20 - Before owner budget correction

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub and actual checkout before continuing.

## Checkpoint - 2026-12-20: bundle gate BLOCKED after two attempts

- Owner resumed the Dec19 handoff. Existing checkout `D:/orca/recruiting-app/c2b-edit`, branch `tolkyu/cand-merge-flag-ui`; product HEAD `b97ed66b8abf4c23656e928eace6d70b44212421`. No PR, native acceptance, main merge or deployment for branch 2.
- Fetched main `a0ea8d59`; main CI 50374156715 SUCCESS. PR 83 already merged; branch 1 complete with its existing evidence. Original MFA400 cause remains UNKNOWN. Branch 3 and Phase 3 documents were not changed.
- Root selected the documented refinement: five independent OUTER LazyDialog boundaries retained, shared lazy operation renderer and five individually lazy forms. Parent synchronous opening/history/access/token/version and PR 83 close/share remain unchanged.
- Commit `623a465c`: renderer extraction, 242 production lines. Independent High security/correctness and performance-source reviews approved. Typecheck/lint/format pass; 281 owning tests and final 19 host tests pass in separate executions, not one combined green invocation. Initial 297 pass / 1 timeout and static failures remain retained.
- Normal build at 623a succeeds; size fails: card 180147/180000, list 177447,25/26 routes pass. Entry -142/runtime +13 = net -129 versus 36cc. Actual renderer 80019/five form definitions and observer 10071 remain outside 21 initial card chunks.
- Read-only emitted attribution found focusCardAction retained initial despite its sole runtime consumer now being lazy. Root approved a second/final bounded scope; commit `b97ed66b` mechanically relocates unchanged helper/predicate, 31 production lines. Independent source parity review approved; baseline 11 and final 45 focused tests pass, static gates pass. These overlap earlier evidence; do not sum them.
- FINAL normal build succeeds, but perf:size FAILS: card 180067/180000 (67 over), list 177448 passes;25/26 routes pass. BUILD_ID `W5gIXPmKslwu7x8FOBPDz`; exact source/tree/config/env/chunks and all 26 per-file Node gzip9 sums retained. Initial byte reduction is not runtime responsiveness or feature acceptance.
- Two resumed automatic optimization attempts did not close the same budget failure. CLAUDE.md section 13 requires stopping dependent work and owner rescoping after the second; NO third automatic edit/build, budget increase, compression/config workaround or suppressed check.
- Next owner decision: rescope a new bounded analysis of the remaining initial card code, with concrete emitted attribution and a separately reviewed implementation contract. No further target or byte saving is certified. Do not repeat unchanged builds or reopen withdrawn R3.
- Current source/report summary: [PERF-04 continuation](perf/report-candidate-merge-flag-1220.md). Ignored detailed evidence: `.cache/cand-merge-flag-final-1220/{lazy-renderer,security,perf-preflight,build-size,lazy-focus,focus-build-size,native}/`. Earlier 1218 evidence is unchanged.

## Remaining ordered work

1. Resolve the 67-byte gate under owner-rescoped work; then actual shared-card desktop/mobile tests including delayed host/form chunks, failure/reopen/denial/focus/one-write, actual SQL/HTTP gaps and canonical Newman; screenshots 116/117 and affected combined states, gallery/PROGRESS, independent final QA, PR -> green full CI -> true merge.
2. Only after branch 2: `tolkyu/cand-attachments` at 96220c05, existing `D:/orca/recruiting-app/pr54-preview-privacy-1213`. Merge latest main; requested full unit/typecheck, never-run attachments E2E, remaining card/Newman/security/gallery. Migration 0034 belongs here; next free 0035. New environment needs storage:ensure.
3. After all three branches merge: Phase 2 closing gallery/report/demo/copy proposal. Phase 2 is NOT complete.
4. `docs/phase3-architecture` at 3f1f4b07: review D177-D192 and write ADR 024 in small DOCUMENT-ONLY slices. No Phase 3 code without explicit go; all 36 questions already answered, next decision D193.

## Resource and authorization state

- No browser/server/DB/Auth/container/runtime started. Native QA only prepared ignored material; no native result/capture claim. Docker daemon was unavailable at inspection and was not started.
- Both build windows released their matching singleton lock; independent watchdogs report normal completion. No foreign process/resource changed. Checkout lease `codex-phase2-resume-20261220-root` will be released after this checkpoint; verify status, never steal a lease.
- Source and this documentation checkpoint are published on the existing branch; verify remote SHA after fetch. No PR created on a known-red budget. No new checkouts or changes to `C:/Users/prwdi/orca/workspaces/recruiting-app/recruit`.
- Existing R1/R2 source approvals remain; R3 withdrawn. No real-device/manualAT claim. At most 2 open PRs; true merges only after green CI.
- Owner data still needed: polygraph addresses (Part 3.4), offer text/company/logo (Part 3.5), mail domain/DNS operator (launch). Historical Phase 2 gaps remain in PROGRESS/previous handoff; none silently closed.


## Archived 2026-12-20 - Before resumed bundle work

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub and checkout status before continuing.

## Checkpoint - 2026-12-19: STOPPED BY OWNER

- Owner said «зупиняй роботу, роби хендоф». No further implementation, build, runtime, CI retry or agent restart is authorized by this checkpoint. Resume only on a new owner instruction.
- Current existing checkout: D:/orca/recruiting-app/c2b-edit, branch tolkyu/cand-merge-flag-ui. Product HEAD before this documentation commit: 36ccbac68882c604a6ce92cc5d18e4c1d8d5b2d2. Product tree was clean. This handoff/PROGRESS/archive commit changes documentation only.
- Verified GitHub main: a0ea8d5976dd712395b2ad174d22810801aba932. PR83 merged after all13 checks passed. No open PRs at stop. Branch2 remote was daeca072 before checkpoint publication; branch3 remote96220c05 and architecture docs3f1f4b07 are unchanged.
- Use existing named checkouts only. NEVER work in or alter C:/Users/prwdi/orca/workspaces/recruiting-app/recruit (old dirty copy). No Phase3 code before explicit «go phase 3». All36 decisions D177-D192 are answered; do not ask again. Next decisionD193, attachments owns migration0034, next free0035.

## 1. Completed: close/withdraw/share - PR83

- Branch tolkyu/cand-close-ui, checkout D:/orca/recruiting-app/pr55-finish-1213. PR https://github.com/tolkyu/rcrt-app/pull/83 merged as a0ea8d59 on2026-12-18 after13/13 green checks at90979769, run https://github.com/tolkyu/rcrt-app/actions/runs/50371141320.
- Source lifecycle/terminal feedback/query changes and test-only privacy-safe MFA diagnostics independently reviewed. Final sourcec87f358a card178529/list177337 gzip bytes; all26budgets pass. Affected native mobile22/22 (11session setups), desktop11/11 and4captures pass. Existing server Newman1018scripts/5875assertions pass. Earlier full desktop/mobile census failures and skips remain separately attributed; corrected stale409 scenario passed both final viewports. No physical-device/manualAT claim.
- Initial hosted run50366158021 failed Admin MFA bootstrap400 plus downstreamquality. The next run was green after safe diagnostic instrumentation; original cause remains UNKNOWN, not an auth-policy fix.
- Its owned runtime/auth/listeners/integration lock and checkout lease were cleaned/released. Reports remain in its ignored .cache/cand-close-ui-final-1218/ and .cache/cand-close-ui-security-1218/.

## 2. Current: former-employee flag and duplicate merge - NOT COMPLETE

Branch tolkyu/cand-merge-flag-ui; checkout D:/orca/recruiting-app/c2b-edit. No PR, no hosted CI for this branch, no main merge, no current native E2E or screenshots/gallery completion. All source commits below are local checkpoints before this stop publication.

| Commit   | Scope                                                                                                                                                                                                                               |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 70a9e3df | True merge of originaldaeca072 and maina0ea8d59;5conflicts resolved. Typegen/tsc/lint/format/contracts pass;728focused tests and card-actions9 pass, all1018requests/5875assertion multiplicities retained.                         |
| 899574f1 | Retained canonical mutation/publication authority and immediate post-schema dispatch guards;72focused tests.                                                                                                                        |
| fad5ab23 | Frozen opening/version/capability facts and semantic lifetime primitive;81focused tests.                                                                                                                                            |
| ae8fde90 | Synchronous pre-lazy opening-history observer, sticky transient retirement and token-owned cleanup;95focused tests plus6overlapping critical proofs.                                                                                |
| bcd63796 | Former form adopts safe terminal private-state disposal, frozenversion, guarded dispatch/publication and late cleanup;110focused former/view tests.                                                                                 |
| 86e22697 | Lazy second-selection first-success/token/version/order lifetime;25selection and14targeted access cases.                                                                                                                            |
| b7be2b29 | Merge form adopts both frozen records, authority/selection captures and late loser cleanup;169scoped tests. Full source R1/R2 reviewed closed;3independent normal/actor/grant mounted proofs pass.                                  |
| 630f5d5d | Six menu-only icons/item materialization moved behind existing DeferredMenu;94focused tests; independently reviewed.                                                                                                                |
| 36ccbac6 | Retained mutation observer moved behind REQUIRED synchronous factory injection into3lazy consumers;161production churn,266focused tests,15old/new provider parity cases and3form proofs each old/new owner. Independently reviewed. |

Counts above are separate overlapping executions, NEVER sum them as distinct final full-suite coverage. Each slice has typecheck/lint/format/scope/hash evidence and retained initial failures. R1/R2 source blockers were held actor/schema dispatch/private cache publication and silent live confirmation-version drift; source repairs are approved. Original R3 winner-read rollback finding was WITHDRAWN after verifying installed query-core5.105.0 cancellation semantics; do not implement an R3 repair without new actual proof.

### Active blocker: initial JavaScript size

Normal build succeeds, but latest perf:size FAILS at exact36ccbac6: card180276 >180000 by276 bytes; list177434 passes;25of26routes pass. Same unchanged normal config, gzip9 per-file accounting, allsource/tree/buildID/manifests/chunk hashes and native exits retained. Latest normal buildID7IegUQB8c0-CaLt7-kSCX. This is not a near-pass waiver or runtime-latency result.

| Source                            | Card bytes | Result                                  |
| --------------------------------- | ---------: | --------------------------------------- |
| 70a9e3df before lifecycle repairs |     179270 | Historical pass, not current acceptance |
| b7be2b29 after repairs            |     180783 | Fail783                                 |
| 630f5d5d lazy menu                |     180397 | Fail397; actual386net reduction         |
| 36ccbac6 lazy mutation factory    |     180276 | Fail276; actual121net reduction         |

Observer module10071 is actually in lazy4728, absent from21initial card chunks. Card entry still15745gzip; latest shared canonical chunk4140gzip. Do not repeat unchanged builds, raise180000, concatenate chunk accounting, or strip synchronous observation/private cleanup. Shared trigger dedup was rejected: compiled initial trigger presentation occurs once, so source duplication did not establish recoverable bytes.

### Exact last stop: renderer proposal was NOT implemented

- Proposed moving add/transfer/former/merge/delete orchestration from parent to new lazy candidate-card-mutation-dialogs.tsx. Parent synchronous opening history, canonical access and close/share would stay unchanged.
- Independent design: .cache/cand-merge-flag-security-1218/entry276-contract.md.
- Engineer stopped BEFORE any source/test edit: .cache/cand-merge-flag-final-1218/lazy-renderer/report.md. A single host import error cannot identify the matching action if independent flags coexist; add/transfer/delete lack original opening-generation tokens. One-host failure routing would invent policy.
- Proposed refinement ONLY: retain5independent outer LazyDialog boundaries with existing messages/callbacks, share one loader/render component selected by operation, potentially multiple host instances. Estimate280-360production changed lines; unknown saving because retained wrappers may consume benefit. No tests, commit or size measurement for this proposal. NEXT owner/root must choose/approve this refinement or require further concrete attribution; do not silently implement the ambiguous single-host contract.
- Native remains blocked until source+size green. Then run planned desktop/mobile shared-card/flag/merge/close/share and delayed chunk/denial/focus/one-write cases, screenshots116/117 and gallery/PROGRESS, independent delta review, PR -> green full CI -> true merge. Recheck main and measured budget after integration.

### Evidence index (ignored/local; preserve before another build)

All below relative to D:/orca/recruiting-app/c2b-edit:

- .cache/cand-merge-flag-final-1218/integration/report.md and build-size/report.md
- .cache/cand-merge-flag-final-1218/slice-a/, slice-b/, slice-b0/, slice-c/, slice-d0/, slice-d1/ reports
- .cache/cand-merge-flag-security-1218/report.md, lifetime-contract.md (R3 withdrawn)
- .cache/cand-merge-flag-security-1218/final-b7be2b29-review.md
- .cache/cand-merge-flag-security-1218/menu-630f5d5d-review.md
- .cache/cand-merge-flag-security-1218/mutation-factory-36ccbac6-review.md
- .cache/cand-merge-flag-final-1218/menu-lazy-optimization/report.md
- .cache/cand-merge-flag-final-1218/lazy-mutation-factory/report.md
- .cache/cand-merge-flag-final-1218/final-build-b7be2b29/, final-build-630f5d5d/, final-build-36ccbac6/ immutable reports/chunks/manifests/exits/cleanup
- .cache/cand-merge-flag-security-1218/size397-contract.md (shared trigger rejected) and lazy-mutation-factory-contract.md
- .cache/cand-merge-flag-final-1218/lazy-renderer/report.md (latest blocked proposal)

Evidence limitations remain explicit: overwritten interim107-success log in sliceC is unavailable (final110bound run retained); some early static outcomes are report-attested rather than separate exit files. Current36cc extraction has bound final tests/parity/exits. Controlled module/provider tests are NOT real browser network chunk tests. Never reconstruct unavailable logs or reclassify old failures/skips as passes.

## 3. Not started: attachments

- Branch tolkyu/cand-attachments, remote96220c058a78e6c5da8147a2deb5adc12bd148be; existing checkout D:/orca/recruiting-app/pr54-preview-privacy-1213. Untouched in this work.
- Merge current main only after branch2; expect card DTO/actions/messages conflicts. Needs requested typecheck/full unit, never-run candidates-attachments.spec.ts, remaining card E2E/Newman, independent security, screenshots/gallery/PROGRESS, PR/greenCI/true merge. New environment needs pnpm storage:ensure; migration0034 belongs to this branch.

## 4. Remaining closure and documents

- After all3merges: recapture combined changed card states, Phase2 closing report/gallery/demo script and new copy for owner approval. Phase2 is NOT closed.
- docs/phase3-architecture remote3f1f4b07aca14bd55ca791774c2e637e2efaabfa untouched. Review incomplete docs against D177-D192 and write docs/adr/024-pipeline-phase-3-1.md small-step plan, documents ONLY. No Phase3 code without go.
- At most2open PRs; true merges only after green CI; owner approval before PRD/budget/stack/paid-service/data-deletion changes. All new UI Ukrainian in messages/uk.json; no comments/TODO/stubs/unsafe casts, server auth, noPIIlogs.

## Stop, resource and orchestration state

- Run run_7eb0925e8381. Agents used codex/gpt-6.1-sol, Medium, max2workers/no nested helpers.
- All assigned work is settled/stopped; latest engineer ctx_a88c64701650 was explicitly released through worker-release (closed_agent_terminal) on owner stop. Reviewer ctx_4e775591323d and earlier workers exited. Do not restart old tasks automatically.
- Prior ctx_7e2b29f32681 completion was rejected worker_identity_changed; root verified actual red size artifacts, fenced/stopped exactdispatch and settled ONLY measurement task. No claim size passed.
- Shared D:/recruiting-wt/.integration.lock absent at stop; all build helpers cleaned per retained manifests. No native/runtime/DB/Auth/browser window started in branch2, no owned container/server left by these tasks. Do not touch foreign persistent stacks.
- Root checkout lease codex-phase2-mergeflag-20261218-root is released after saving this handoff. Verify status before resuming; never steal a lease or use old lease identity. Preserve this clean committed checkpoint and ignored evidence.

## Data the owner still has to give

| What                                           | Needed by        |
| ---------------------------------------------- | ---------------- |
| Polygraph addresses                            | Part 3.4         |
| Offer text, company name, logo                 | Part 3.5         |
| Mail domain and the person who manages its DNS | Launch (Phase 7) |

## Other open items

| #   | Item                                                                                       | Source                 |
| --- | ------------------------------------------------------------------------------------------ | ---------------------- |
| 1   | Vacancy history filters; `vacancy.cloned` outside the D137 allowlist                       | VAC-04-5 gaps          |
| 2   | Hydration gating for table rows and other non-form targets                                 | PERF-04                |
| 3   | Candidate card route 177.41 kB and list 177.25 kB of 180 kB: new card UI must load lazily  | PERF-04                |
| 4   | Not checked on real Android and iOS devices                                                | PR 74 gap              |
| 5   | CI cause of the select keyboard flake is not proven                                        | PR 77                  |
| 6   | Confirm that candidate purge scrubs audit `after` free text (transfer/delete/merge reason) | security note, Phase 5 |
| 7   | `SUPABASE_URL` in every Vercel env (CSP for files)                                         | release checklist      |


## Archived 2026-12-19 - Before owner stop handoff

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-18 (PR83 merged, branch 2 integration active)

- Owner assigned Codex to finish the three remaining Phase 2 branches sequentially, then the closing gallery/report and Phase 3 architecture documents only. Use existing named checkouts; do not touch `C:/Users/prwdi/orca/workspaces/recruiting-app/recruit`.
- Verified GitHub main `a0ea8d5976dd712395b2ad174d22810801aba932`: PR [83](https://github.com/tolkyu/rcrt-app/pull/83) merged with a true merge commit after all 13 checks succeeded on head `90979769`, run [50371141320](https://github.com/tolkyu/rcrt-app/actions/runs/50371141320). No deployment performed. No open PR immediately after this merge.
- Branch 1 is complete: source `c87f358a`, gallery/PROGRESS `fdc26cbd`, safe test diagnostics `e2cdc34f`, independent security/code/performance reviews and full hosted CI approved before PR83 merge. Its checkout remains clean and its root lease was released.
- Close/share lifecycle now retires private state and held work on actor/grant/access/application changes. Safe 409 feedback survives canonical refetch; delayed dialog loading retains the opening version. Original failures and separate repairs remain in ignored reports; no suppressed checks.
- First hosted run `50366158021` retained an API bootstrap MFA400 and downstream quality failure; cause remains UNKNOWN. The next run passed all13 checks after reviewed test-only diagnostics, without authentication-policy changes. A green subsequent run does not establish the earlier MFA cause.
- Final build and all 26 size budgets pass: candidate card 178529, list 177337 gzip bytes, limit 180000. Final affected mobile 22/22 (11 session setups), desktop 11/11; four real captures inspected and gallery updated. Prior full desktop 170 passed/2 skipped and full mobile 167 passed/5 skipped each retained one stale failure, now corrected and passed in both affected runs. Historical skips remain unverified by the targeted continuation. Physical devices/manual AT not checked.
- Newman on unchanged server/contracts: 1018 scripts, 5875 assertions, zero failures. Scoped vacancy-options rewrite `164f29a0`: first cold PG17 Execution 140.833ms, wall 149.833ms, unchanged 150ms gate; 9 role budgets and 31 initial plus 2 separately repaired fixture cases pass. Original 194/165.796/203.619ms failures retained. These are source-bound executions, not a universal latency claim or a fabricated final full-suite rerun.
- Branch1 reports remain under its checkout `.cache/cand-close-ui-final-1218/` and `.cache/cand-close-ui-security-1218/`; all owned runtime/auth/listeners/integration lock cleaned. Branch2 checkout `D:/orca/recruiting-app/c2b-edit` was clean at `daeca072`, lease absent; root acquired `codex-phase2-mergeflag-20261218-root` and started true merge of `a0ea8d59`. Five conflicts (card actions/view, messages, candidate scope and generated Postman collection) are assigned to a Medium engineer. Root owns these checkpoint docs; no branch2 acceptance yet.
- All 36 Phase 3 questions are answered (D177-D192). No Phase 3 code before owner says «go phase 3». Next decision D193; attachments owns migration 0034, next free 0035.

## Remaining ordered work

| Order | Branch / unchanged remote head                    | Existing checkout                                  | Remaining                                                                                                                                                                                                                                                                 |
| ----- | ------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `tolkyu/cand-close-ui`, PR83 merged as `a0ea8d59` | `D:/orca/recruiting-app/pr55-finish-1213`          | Complete after 13 green hosted checks; checkout clean, lease released.                                                                                                                                                                                                    |
| 2     | `tolkyu/cand-merge-flag-ui` `daeca072`            | `D:/orca/recruiting-app/c2b-edit`                  | Merge latest main; run changed card-actions expectations, build/180000-byte budget, card E2E, independent security review, screenshots 116/117, gallery/PROGRESS; PR, green CI, true merge. Main integration is active; no acceptance yet.                                |
| 3     | `tolkyu/cand-attachments` `96220c05`              | `D:/orca/recruiting-app/pr54-preview-privacy-1213` | Merge latest main; typecheck and full unit requested by owner, never-run attachments E2E, remaining card E2E/Newman, independent security review, screenshots/gallery/PROGRESS; PR, green CI, true merge. Run `pnpm storage:ensure` in each new environment. Not started. |
| 4     | Phase 2 closure                                   | after all three merges                             | Recapture affected combined card states, gallery, demo script and proposed new copy for owner; no premature Phase 2 completion.                                                                                                                                           |
| 5     | `docs/phase3-architecture` `3f1f4b07`             | verify existing checkout before use                | Review incomplete docs against D177-D192, write `docs/adr/024-pipeline-phase-3-1.md` as small slices. Documents only.                                                                                                                                                     |

At most two open PRs. These branches overlap card actions, DTO and `messages/uk.json`; integrate sequentially and remeasure after every merge. New checkout copies require owner approval. Server enforces permissions; no PII in logs. Do not raise budgets or change PRD/stack without owner decision.

## Data the owner still has to give

| What                                           | Needed by        |
| ---------------------------------------------- | ---------------- |
| Polygraph addresses                            | Part 3.4         |
| Offer text, company name, logo                 | Part 3.5         |
| Mail domain and the person who manages its DNS | Launch (Phase 7) |

## Other open items

| #   | Item                                                                                       | Source                 |
| --- | ------------------------------------------------------------------------------------------ | ---------------------- |
| 1   | Vacancy history filters; `vacancy.cloned` outside the D137 allowlist                       | VAC-04-5 gaps          |
| 2   | Hydration gating for table rows and other non-form targets                                 | PERF-04                |
| 3   | Candidate card route 177.41 kB and list 177.25 kB of 180 kB: new card UI must load lazily  | PERF-04                |
| 4   | Not checked on real Android and iOS devices                                                | PR 74 gap              |
| 5   | CI cause of the select keyboard flake is not proven                                        | PR 77                  |
| 6   | Confirm that candidate purge scrubs audit `after` free text (transfer/delete/merge reason) | security note, Phase 5 |
| 7   | `SUPABASE_URL` in every Vercel env (CSP for files)                                         | release checklist      |


## Archived 2026-12-18 - PR83 pre-merge checkpoint

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-18 (branch 1 locally verified, hosted CI pending)

- Owner assigned Codex to finish the three remaining Phase 2 branches sequentially, then the closing gallery/report and Phase 3 architecture documents only. Use existing named checkouts; do not touch `C:/Users/prwdi/orca/workspaces/recruiting-app/recruit`.
- Verified GitHub main `0fcd7000`; PR 78-82 are merged. No open PR at this checkpoint before branch-1 publication. No main merge or deployment performed by this checkpoint.
- `tolkyu/cand-close-ui` in `D:/orca/recruiting-app/pr55-finish-1213` true-merged main as `ea99b608`. Source `c87f358a`, gallery/PROGRESS `fdc26cbd`: locally verified, independent security/code/performance reviews approved. Next: publish PR, require green full CI, true merge commit, update this handoff and PROGRESS before branch 2.
- Close/share lifecycle now retires private state and held work on actor/grant/access/application changes. Safe 409 feedback survives canonical refetch; delayed dialog loading retains the opening version. Original failures and separate repairs remain in ignored reports; no suppressed checks.
- PR [83](https://github.com/tolkyu/rcrt-app/pull/83) is open. First hosted run `50366158021`: 11 success, API bootstrap MFA 400 failure and downstream quality failure. Cause UNKNOWN; test-only allowlisted diagnostics `e2cdc34f` passed 23 tests/static checks and independent privacy review without changing authentication. Publish this diagnostic checkpoint and require a new green CI; do not call the MFA cause fixed or merge on the earlier local passes.
- Final build and all 26 size budgets pass: candidate card 178529, list 177337 gzip bytes, limit 180000. Final affected mobile 22/22 (11 session setups), desktop 11/11; four real captures inspected and gallery updated. Prior full desktop 170 passed/2 skipped and full mobile 167 passed/5 skipped each retained one stale failure, now corrected and passed in both affected runs. Historical skips remain unverified by the targeted continuation. Physical devices/manual AT not checked.
- Newman on unchanged server/contracts: 1018 scripts, 5875 assertions, zero failures. Scoped vacancy-options rewrite `164f29a0`: first cold PG17 Execution 140.833ms, wall 149.833ms, unchanged 150ms gate; 9 role budgets and 31 initial plus 2 separately repaired fixture cases pass. Original 194/165.796/203.619ms failures retained. These are source-bound executions, not a universal latency claim or a fabricated final full-suite rerun.
- Reports: `.cache/cand-close-ui-final-1218/final-c87/report.md`, `.cache/cand-close-ui-security-1218/terminal-c87f358a-review.md` and `query-164f29a0-review.md`. Disposable runtime, auth, listeners and singleton integration lock cleaned. Root checkout lease remains `codex-phase2-close-20261218-root` during publication; inspect status before editing.
- All 36 Phase 3 questions are answered (D177-D192). No Phase 3 code before owner says «go phase 3». Next decision D193; attachments owns migration 0034, next free 0035.

## Remaining ordered work

| Order | Branch / unchanged remote head                                                           | Existing checkout                                  | Remaining                                                                                                                                                                                                                                                                 |
| ----- | ---------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `tolkyu/cand-close-ui` (remote `11665d4f`, local `fdc26cbd` before this docs checkpoint) | `D:/orca/recruiting-app/pr55-finish-1213`          | PR, green full hosted CI, true merge, main checkpoint. Local validation above; do not claim CI before it runs.                                                                                                                                                            |
| 2     | `tolkyu/cand-merge-flag-ui` `daeca072`                                                   | `D:/orca/recruiting-app/c2b-edit`                  | Merge latest main; run changed card-actions expectations, build/180000-byte budget, card E2E, independent security review, screenshots 116/117, gallery/PROGRESS; PR, green CI, true merge. Not started in this checkpoint.                                               |
| 3     | `tolkyu/cand-attachments` `96220c05`                                                     | `D:/orca/recruiting-app/pr54-preview-privacy-1213` | Merge latest main; typecheck and full unit requested by owner, never-run attachments E2E, remaining card E2E/Newman, independent security review, screenshots/gallery/PROGRESS; PR, green CI, true merge. Run `pnpm storage:ensure` in each new environment. Not started. |
| 4     | Phase 2 closure                                                                          | after all three merges                             | Recapture affected combined card states, gallery, demo script and proposed new copy for owner; no premature Phase 2 completion.                                                                                                                                           |
| 5     | `docs/phase3-architecture` `3f1f4b07`                                                    | verify existing checkout before use                | Review incomplete docs against D177-D192, write `docs/adr/024-pipeline-phase-3-1.md` as small slices. Documents only.                                                                                                                                                     |

At most two open PRs. These branches overlap card actions, DTO and `messages/uk.json`; integrate sequentially and remeasure after every merge. New checkout copies require owner approval. Server enforces permissions; no PII in logs. Do not raise budgets or change PRD/stack without owner decision.

## Data the owner still has to give

| What                                           | Needed by        |
| ---------------------------------------------- | ---------------- |
| Polygraph addresses                            | Part 3.4         |
| Offer text, company name, logo                 | Part 3.5         |
| Mail domain and the person who manages its DNS | Launch (Phase 7) |

## Other open items

| #   | Item                                                                                       | Source                 |
| --- | ------------------------------------------------------------------------------------------ | ---------------------- |
| 1   | Vacancy history filters; `vacancy.cloned` outside the D137 allowlist                       | VAC-04-5 gaps          |
| 2   | Hydration gating for table rows and other non-form targets                                 | PERF-04                |
| 3   | Candidate card route 177.41 kB and list 177.25 kB of 180 kB: new card UI must load lazily  | PERF-04                |
| 4   | Not checked on real Android and iOS devices                                                | PR 74 gap              |
| 5   | CI cause of the select keyboard flake is not proven                                        | PR 77                  |
| 6   | Confirm that candidate purge scrubs audit `after` free text (transfer/delete/merge reason) | security note, Phase 5 |
| 7   | `SUPABASE_URL` in every Vercel env (CSP for files)                                         | release checklist      |


## Archived 2026-12-18 - Prior owner-stopped Phase 2 checkpoint

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-18 (branch 1 locally verified, hosted CI pending)

- Owner assigned Codex to finish the three remaining Phase 2 branches sequentially, then the closing gallery/report and Phase 3 architecture documents only. Use existing named checkouts; do not touch `C:/Users/prwdi/orca/workspaces/recruiting-app/recruit`.
- Verified GitHub main `0fcd7000`; PR 78-82 are merged. No open PR at this checkpoint before branch-1 publication. No main merge or deployment performed by this checkpoint.
- `tolkyu/cand-close-ui` in `D:/orca/recruiting-app/pr55-finish-1213` true-merged main as `ea99b608`. Source `c87f358a`, gallery/PROGRESS `fdc26cbd`: locally verified, independent security/code/performance reviews approved. Next: publish PR, require green full CI, true merge commit, update this handoff and PROGRESS before branch 2.
- Close/share lifecycle now retires private state and held work on actor/grant/access/application changes. Safe 409 feedback survives canonical refetch; delayed dialog loading retains the opening version. Original failures and separate repairs remain in ignored reports; no suppressed checks.
- PR [83](https://github.com/tolkyu/rcrt-app/pull/83) is open. First hosted run `50366158021`: 11 success, API bootstrap MFA 400 failure and downstream quality failure. Cause UNKNOWN; test-only allowlisted diagnostics `e2cdc34f` passed 23 tests/static checks and independent privacy review without changing authentication. Publish this diagnostic checkpoint and require a new green CI; do not call the MFA cause fixed or merge on the earlier local passes.
- Final build and all 26 size budgets pass: candidate card 178529, list 177337 gzip bytes, limit 180000. Final affected mobile 22/22 (11 session setups), desktop 11/11; four real captures inspected and gallery updated. Prior full desktop 170 passed/2 skipped and full mobile 167 passed/5 skipped each retained one stale failure, now corrected and passed in both affected runs. Historical skips remain unverified by the targeted continuation. Physical devices/manual AT not checked.
- Newman on unchanged server/contracts: 1018 scripts, 5875 assertions, zero failures. Scoped vacancy-options rewrite `164f29a0`: first cold PG17 Execution 140.833ms, wall 149.833ms, unchanged 150ms gate; 9 role budgets and 31 initial plus 2 separately repaired fixture cases pass. Original 194/165.796/203.619ms failures retained. These are source-bound executions, not a universal latency claim or a fabricated final full-suite rerun.
- Reports: `.cache/cand-close-ui-final-1218/final-c87/report.md`, `.cache/cand-close-ui-security-1218/terminal-c87f358a-review.md` and `query-164f29a0-review.md`. Disposable runtime, auth, listeners and singleton integration lock cleaned. Root checkout lease remains `codex-phase2-close-20261218-root` during publication; inspect status before editing.
- All 36 Phase 3 questions are answered (D177-D192). No Phase 3 code before owner says «go phase 3». Next decision D193; attachments owns migration 0034, next free 0035.

### Remaining ordered work

| Order | Branch / unchanged remote head                                                           | Existing checkout                                  | Remaining                                                                                                                                                                                                                                                                 |
| ----- | ---------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `tolkyu/cand-close-ui` (remote `11665d4f`, local `fdc26cbd` before this docs checkpoint) | `D:/orca/recruiting-app/pr55-finish-1213`          | PR, green full hosted CI, true merge, main checkpoint. Local validation above; do not claim CI before it runs.                                                                                                                                                            |
| 2     | `tolkyu/cand-merge-flag-ui` `daeca072`                                                   | `D:/orca/recruiting-app/c2b-edit`                  | Merge latest main; run changed card-actions expectations, build/180000-byte budget, card E2E, independent security review, screenshots 116/117, gallery/PROGRESS; PR, green CI, true merge. Not started in this checkpoint.                                               |
| 3     | `tolkyu/cand-attachments` `96220c05`                                                     | `D:/orca/recruiting-app/pr54-preview-privacy-1213` | Merge latest main; typecheck and full unit requested by owner, never-run attachments E2E, remaining card E2E/Newman, independent security review, screenshots/gallery/PROGRESS; PR, green CI, true merge. Run `pnpm storage:ensure` in each new environment. Not started. |
| 4     | Phase 2 closure                                                                          | after all three merges                             | Recapture affected combined card states, gallery, demo script and proposed new copy for owner; no premature Phase 2 completion.                                                                                                                                           |
| 5     | `docs/phase3-architecture` `3f1f4b07`                                                    | verify existing checkout before use                | Review incomplete docs against D177-D192, write `docs/adr/024-pipeline-phase-3-1.md` as small slices. Documents only.                                                                                                                                                     |

At most two open PRs. These branches overlap card actions, DTO and `messages/uk.json`; integrate sequentially and remeasure after every merge. New checkout copies require owner approval. Server enforces permissions; no PII in logs. Do not raise budgets or change PRD/stack without owner decision.

## Checkpoint - 2026-12-17 (stopped by the owner because of usage limits)

- All workers and subagents are stopped. All work is pushed; no PR is open except the one that carries this file.
- Merged today: 78 Phase 2 gallery, 79 handoff, 80 D175, D176 and the Phase 3 question list, 81 decisions D177–D192.
- The owner answered all 36 Phase 3 questions. Phase 3 code starts only after Phase 2 is closed and the owner says «go phase 3».
- D176: the five Phase 2 functions below are finished before Phase 3.
- Next decision D193. Migration 0034 is used on `tolkyu/cand-attachments`; next free 0035.

## Unfinished branches (wip, pushed, no PR, no security review yet)

| Order | Branch and head                        | Scope                                                                                          | Passed                                                                                                                                         | Not done or not proven                                                                                                                                                                                                                                        |
| ----- | -------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `tolkyu/cand-close-ui` `11665d4f`      | Reject/withdraw at `NEW` (CAND-03-4), «Поділитися» (UI-09-2), new `GET /rejection-reasons`     | typecheck, lint, unit 2989, new E2E 18/18, card 177.22 kB                                                                                      | One plans timing check failed (194 ms, budget 150 ms, filter options), not rechecked. The last commit (icon-only share on a phone) has no typecheck, build or tests; its two phone shots are old. PROGRESS, gallery index, other card E2E and Newman not done |
| 2     | `tolkyu/cand-merge-flag-ui` `daeca072` | Former-employee flag (CAND-05-1), merge duplicates (CAND-02-3)                                 | typecheck, lint; before the last header change also unit 7504, integration, card E2E, card 178.06 kB                                           | After that change three card-actions unit expectations were edited but not run; E2E and size not rerun. Screenshots 116/117, gallery and PROGRESS not done                                                                                                    |
| 3     | `tolkyu/cand-attachments` `96220c05`   | Attachments, server and UI (CAND-01-3), migration 0034, permission `candidate.file.remove_any` | unit of candidates 1154, build, card 177.79 kB; integration 525/526, the failed privilege expectation then fixed and `candidates-schema` 58/58 | Its E2E spec was never run. Full unit had 14 failures from old fixtures, fixed but only the candidates folder rerun. Screenshots, gallery and Newman not done. Each environment needs `pnpm storage:ensure` for the new bucket                                |
| 4     | `docs/phase3-architecture` `3f1f4b07`  | Design docs aligned with D177–D192                                                             | —                                                                                                                                              | Unreviewed and possibly incomplete: the architect was stopped in the middle. ADR-024 (part 3.1 design and slice plan) is not started                                                                                                                          |

## Next steps

1. Finish branch 1, then 2, then 3: merge main, close the gaps in the table, independent security review, PR, green CI, merge. At most two open PRs.
2. All three edit the candidate card actions, the card DTO and `messages/uk.json`: expect conflicts. Each branch alone is near the 180 kB card budget, so measure the size again after every merge.
3. New copy of these branches needs the owner's approval.
4. Recapture the changed card shots, then send the Phase 2 closing report.
5. Review the design docs and write ADR-024.

## Data the owner still has to give

| What                                           | Needed by        |
| ---------------------------------------------- | ---------------- |
| Polygraph addresses                            | Part 3.4         |
| Offer text, company name, logo                 | Part 3.5         |
| Mail domain and the person who manages its DNS | Launch (Phase 7) |

## Other open items

| #   | Item                                                                                       | Source                 |
| --- | ------------------------------------------------------------------------------------------ | ---------------------- |
| 1   | Vacancy history filters; `vacancy.cloned` outside the D137 allowlist                       | VAC-04-5 gaps          |
| 2   | Hydration gating for table rows and other non-form targets                                 | PERF-04                |
| 3   | Candidate card route 177.41 kB and list 177.25 kB of 180 kB: new card UI must load lazily  | PERF-04                |
| 4   | Not checked on real Android and iOS devices                                                | PR 74 gap              |
| 5   | CI cause of the select keyboard flake is not proven                                        | PR 77                  |
| 6   | Confirm that candidate purge scrubs audit `after` free text (transfer/delete/merge reason) | security note, Phase 5 |
| 7   | `SUPABASE_URL` in every Vercel env (CSP for files)                                         | release checklist      |


## Archived 2026-12-17 - Phase 2 gallery merged

## Checkpoint - 2026-12-17 (Phase 2 gallery merged, report sent to the owner)

- Merged since PR 72: 73 handoff docs, 74 flaky tests + mobile PDF «Відкрити», 75 application owner picker + vite 8.3.7 + CI Postgres from ECR Public, 76 transfer dialog UI + phone «Ще дії», 77 select keyboard test, 78 Phase 2 gallery (1000 PNGs) and design review fixes (`8fc6688e`).
- Owner decisions: D172 the picker preselects the acting user if eligible; D173 a Recruiter who picks a colleague may lose sight of the application; D174 the application owner does not change the candidate «Відповідальний».
- Design review: [phase-2-gallery-review](ux/phase-2-gallery-review.md). Item 17 stays as is (D155); item 9 was not reproducible; the copy of items 13, 16, 19 and 20 waits for the owner.
- No worker holds work. Next migration 0034; next decision D175.
- Phase 3 does not start before the owner says so.

## Phase 2 functions with an API but no UI

| #   | Function                                              | Source          |
| --- | ----------------------------------------------------- | --------------- |
| 1   | Reject or withdraw an application at `NEW`            | CAND-03-4, D142 |
| 2   | Merge duplicates                                      | CAND-02-3, D156 |
| 3   | Set or clear «Колишній працівник»                     | CAND-05-1, D161 |
| 4   | Attachments other than the CV                         | CAND-01-3       |
| 5   | «Поділитися» on the candidate card (no API is needed) | UI-09-2         |

## Other open items

| #   | Item                                                                                       | Source                 |
| --- | ------------------------------------------------------------------------------------------ | ---------------------- |
| 1   | Vacancy history filters; `vacancy.cloned` outside the D137 allowlist                       | VAC-04-5 gaps          |
| 2   | Hydration gating for table rows and other non-form targets                                 | PERF-04                |
| 3   | Candidate card route 177.41 kB and list 177.25 kB of 180 kB: new card UI must load lazily  | PERF-04                |
| 4   | Not checked on real Android and iOS devices                                                | PR 74 gap              |
| 5   | CI cause of the select keyboard flake is not proven                                        | PR 77                  |
| 6   | Confirm that candidate purge scrubs audit `after` free text (transfer/delete/merge reason) | security note, Phase 5 |
| 7   | `SUPABASE_URL` in every Vercel env (CSP for files)                                         | release checklist      |
| 8   | Open Phase 3 questions in [OPEN_QUESTIONS](OPEN_QUESTIONS.md), sections Б, Г, Ґ and Д      | CLAUDE.md §6           |

## Archived 2026-12-17 - owner stop after PR 72

## Checkpoint - 2026-12-16 (owner stop after PR 72)

- Owner: «хай завершують задачі… ти зливай… потім зупинись». All workers finished and hold no work. No open PRs. main = `f7a6f68a`.
- Merged 2026-12-15..16: PR 58 edit form, 60 candidate delete, 61 vacancy history (VAC-04-5), 62 recruiter list perf, 63 propose from pool (CAND-03-3), 64 «Головна» KPI row (UI-01-1), 65 vertical transfer API (CAND-06-1, migration 0033), 66 new-candidate form gaps + semver pin, 67 «Резюме» CV block (CAND-01-3), 68 ADR-023 Tremor, 69 card «Додати до вакансії», 70 form bundle trim, 71 PERF-04 hydration gating, 72 candidate photo UI (CAND-01-4). PR 28 closed (salvaged in 71).
- Owner decisions: D166 cancel reason visible in vacancy history; D167 Admin phone bar; D168 «На співбесідах» counts people; D169 CV filename shown; D170 PDF «scripting off» deferred to Phase 5; D171 confirm photo removal; Tremor Raw for charts (ADR-023).
- Next migration 0034; next decision D172.

## Open items (proposed next work, owner to pick)

| #   | Item                                                                                                                                  | Source                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 1   | Transfer dialog UI + Head HR owner picker                                                                                             | CAND-06-1, ADR-021 N-11 |
| 2   | Owner chooser when OWNER_NOT_ELIGIBLE on add-to-vacancy                                                                               | CAND-03-1/03-3 gaps     |
| 3   | Attachments UI (non-CV files)                                                                                                         | CAND-01-3               |
| 4   | Mobile Chrome does not render inline CV PDF preview                                                                                   | PR 67 gap               |
| 5   | Flaky tests: vacancy-pool.spec:33, vacancy-candidates.spec:100, vacancies-vertical-switcher unit, vacancies-applications-plans timing | PR 71, PR 70            |
| 6   | Vacancy history filters; vacancy.cloned outside D137 allowlist                                                                        | VAC-04-5 gaps           |
| 7   | Hydration gating for table rows and other non-form targets                                                                            | PERF-04                 |
| 8   | Confirm candidate purge scrubs audit `after` free text (transfer/delete/merge reason)                                                 | security note, Phase 5  |
| 9   | SUPABASE_URL in every Vercel env (CSP for files)                                                                                      | release checklist       |
| 10  | Phase 2 close: full screenshot gallery, UX review, owner report                                                                       | CLAUDE.md §6            |

## Archived 2026-12-06 - C1 return helper contract checkpoint (Codex)

## Checkpoint - 2026-12-06 (C1 return helper contract ready; harness preparation parallel)

Owner authorized continued Phase2 work with the same specialist models and asked Claude to agree a bounded agent split with Codex. Codex retains coordination/merge ownership; Claude may supervise one explicitly assigned specialist on an isolated named worktree. Retain existing role efforts, critical/security High and at most two active specialists total; no further delegation. Existing green-CI merge-commit authorization persists. Max two open PRs; no deployment, Phase3, M9 or VAC-01-2 B advance.

- Recovery branch `tolkyu/c1-ui-recovery`, integrated bootstrap source `f88a5e3` and feedback `f6425f8`. Conflict-free main integration `12557fd` includes M8 A/B through `e02f251`; comparison with current green main `028e067` found no changes to candidate provider/authz/filter contracts. R1/R2-A helpers remain unexposed; do not bulk-copy original WIP.
- B0 `3ebe162`: callback-only scoped filters plus additive candidate messages; 12 mounted tests and static gates PASS. Independent critical code APPROVED, security four SSR/DOM proofs PASS, QA three mounted transitions PASS, 67-message translation proof PASS. [Evidence](c1-ui-recovery-r2b0.md).
- B1a `6033b28`: supplied-only candidate cells, native headers and all 11 stage icons; 264 production lines. Initial 35 mounted tests PASS. Review found missing design-required icons; repair1 has 11 FAIL before / 11 PASS after, 24 unchanged cases excluded. Final critical code/design APPROVED; security three SSR/DOM proofs PASS; independent QA three mounted transitions/semantics PASS. Root verified reviewed hashes. [Evidence](c1-ui-recovery-r2b1a.md).
- B2a `f6425f8`: 80-line error/pager widgets; 22 mounted tests and static gates PASS. Independent code/source UI-QA APPROVED, root verified source/test hashes and integrated conflict-free without repeating suites. [Evidence](c1-ui-recovery-r2b2a.md). Skeleton remains dependent on actual list geometry.
- No view/route/navigation/API/provider exposure; the recovered list is still test-only. No whole-C1, server authorization, browser geometry, actual assistive technology, route bundle or runtime performance acceptance.
- M8-C PR33 merged `8dca2e1`, exact head `e940f7c`, all13 pre/post hosted jobs SUCCESS in `47631954168` / `47667135974`. Docs PR34 merged `028e067`; docs-only CI `47668877577` PASS with policy-approved skips. Hydration draft PR28 retains its separate original CLS failure; no waiver.
- Claude's independent B1b plan review requested four repairs. Focused Sol High architecture validation selected one virtualizer lifetime, visible-data CSS-responsive SSR bootstrap, measured origin and fixed header widths/4-or-6 spacers. [Revised plan](architecture/c1-ui-r2b-list-plan.md). No tests/browser/build/DB run for this plan repair; upstream jump/frame risks remain source inferences, not observed regressions.
- The first isolated slice is **B1b-0 bootstrap/layout**, before full virtual spacers. Native geometry, hydration no-new-shift and frame-tracker performance remain actual gates; mobile CLS <0.1 is not a substitute for component stability.
- Bootstrap `374a6da` from `D:/orca/recruiting-app/c1-list-bootstrap` integrated conflict-free as `f88a5e3`, exact source/test hashes unchanged. 267 production lines; engineer17/static PASS, critical code/design APPROVED, security PASS, source-performance no blocker, independent QA two distinct mounted/SSR proofs PASS first attempt. Claude repeated17 once; do not repeat passing suites. [Evidence](c1-ui-recovery-r2b1b0.md). Native/runtime acceptance and full virtualization remain open.
- C0 return-path contract is ready after Sol High source architecture review: exact root-only pure helper, existing filter parser, no recursive decoding, original-first safeNextPath validation and unchanged fallbacks. [Contract](architecture/c1-ui-r2c-return-plan.md). The implementation task owns only a new helper/test pair, no callers; critical review/security/QA remain required.

## Next

1. Claude may prepare the separately assigned ignored native-SSR/hydration harness in its bootstrap checkout, preserving all tracked source. Root must inspect it before build/browser GO. Exact source/artifact binding, the shared heavy lock and no owner-server/DB changes remain required; no shipping candidate route for convenience.
2. Prove [B1b-0 bootstrap/layout](architecture/c1-ui-r2b-list-plan.md) native geometry, width fit, hydration stability and tracker cost. Activity proposal is10rem/minima54/71rem, unmeasured. Full B1b-1 virtualization requires root approval of that proof first. Do not copy the users lifecycle or old nonvirtualized list unchanged.
3. In parallel, a High engineer may implement the bounded R2-C0 helper/tests on its isolated return-path branch. No shared auth/middleware/storage callers yet. Recover remaining renderer states, then B3 consumer with collision-safe raw-query lifetime and the existing terminal access latch. Keep scope/session/denial/late-result tests in the [R2 plan](architecture/c1-ui-r2-integration-plan.md).
4. Return-path/server consumer and route/nav exposure require separate critical/security/QA/performance/browser/build gates. Candidate whole-screen specs are not yet recovered or passed. Do not open a third PR.

## Resources and preserved work

- Checkout lease `codex-c1-return-contract-20261206` covers this root's contract/checkpoint; release after clean published handoff. Harness/return-path authors acquire their own isolated checkout leases. Read-only reviewers do not acquire write leases; at most two specialists active globally.
- No shared build/integration/Playwright lock taken for these unexposed slices. Heavy work must acquire `D:/recruiting-wt/.integration.lock` atomically; never steal.
- Persistent Supabase55322 unchanged; no reset/reseed/rate-limit deletion, server launch or owner-server stop. Disposable55332 unused.
- Original candidate WIP lease/dirty PNGs, M7 dirty source/captures and unrelated larvacean D137 document preserved. Private caches/auth/env remain ignored.
- Token/cost unavailable; no savings or comparative speed claim. Actual phone/zoom remain owner checks.

## Archived 2026-12-06 - C1 bootstrap source acceptance checkpoint

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-06 (C1 bootstrap source integrated; isolated native proof next)

Owner authorized continued Phase2 work with the same specialist models and asked Claude to agree a bounded agent split with Codex. Codex retains coordination/merge ownership; Claude may supervise one explicitly assigned specialist on an isolated named worktree. Retain existing role efforts, critical/security High and at most two active specialists total; no further delegation. Existing green-CI merge-commit authorization persists. Max two open PRs; no deployment, Phase3, M9 or VAC-01-2 B advance.

- Recovery branch `tolkyu/c1-ui-recovery`, integrated bootstrap source `f88a5e3` and feedback `f6425f8`. Conflict-free main integration `12557fd` includes M8 A/B through `e02f251`; comparison with current green main `028e067` found no changes to candidate provider/authz/filter contracts. R1/R2-A helpers remain unexposed; do not bulk-copy original WIP.
- B0 `3ebe162`: callback-only scoped filters plus additive candidate messages; 12 mounted tests and static gates PASS. Independent critical code APPROVED, security four SSR/DOM proofs PASS, QA three mounted transitions PASS, 67-message translation proof PASS. [Evidence](c1-ui-recovery-r2b0.md).
- B1a `6033b28`: supplied-only candidate cells, native headers and all 11 stage icons; 264 production lines. Initial 35 mounted tests PASS. Review found missing design-required icons; repair1 has 11 FAIL before / 11 PASS after, 24 unchanged cases excluded. Final critical code/design APPROVED; security three SSR/DOM proofs PASS; independent QA three mounted transitions/semantics PASS. Root verified reviewed hashes. [Evidence](c1-ui-recovery-r2b1a.md).
- B2a `f6425f8`: 80-line error/pager widgets; 22 mounted tests and static gates PASS. Independent code/source UI-QA APPROVED, root verified source/test hashes and integrated conflict-free without repeating suites. [Evidence](c1-ui-recovery-r2b2a.md). Skeleton remains dependent on actual list geometry.
- No view/route/navigation/API/provider exposure; the recovered list is still test-only. No whole-C1, server authorization, browser geometry, actual assistive technology, route bundle or runtime performance acceptance.
- M8-C PR33 merged `8dca2e1`, exact head `e940f7c`, all13 pre/post hosted jobs SUCCESS in `47631954168` / `47667135974`. Docs PR34 merged `028e067`; docs-only CI `47668877577` PASS with policy-approved skips. Hydration draft PR28 retains its separate original CLS failure; no waiver.
- Claude's independent B1b plan review requested four repairs. Focused Sol High architecture validation selected one virtualizer lifetime, visible-data CSS-responsive SSR bootstrap, measured origin and fixed header widths/4-or-6 spacers. [Revised plan](architecture/c1-ui-r2b-list-plan.md). No tests/browser/build/DB run for this plan repair; upstream jump/frame risks remain source inferences, not observed regressions.
- The first isolated slice is **B1b-0 bootstrap/layout**, before full virtual spacers. Native geometry, hydration no-new-shift and frame-tracker performance remain actual gates; mobile CLS <0.1 is not a substitute for component stability.
- Bootstrap `374a6da` from `D:/orca/recruiting-app/c1-list-bootstrap` integrated conflict-free as `f88a5e3`, exact source/test hashes unchanged. 267 production lines; engineer17/static PASS, critical code/design APPROVED, security PASS, source-performance no blocker, independent QA two distinct mounted/SSR proofs PASS first attempt. Claude repeated17 once; do not repeat passing suites. [Evidence](c1-ui-recovery-r2b1b0.md). Native/runtime acceptance and full virtualization remain open.

## Next

1. Claude may prepare the separately assigned ignored native-SSR/hydration harness in its bootstrap checkout, preserving all tracked source. Root must inspect it before build/browser GO. Exact source/artifact binding, the shared heavy lock and no owner-server/DB changes remain required; no shipping candidate route for convenience.
2. Prove [B1b-0 bootstrap/layout](architecture/c1-ui-r2b-list-plan.md) native geometry, width fit, hydration stability and tracker cost. Activity proposal is10rem/minima54/71rem, unmeasured. Full B1b-1 virtualization requires root approval of that proof first. Do not copy the users lifecycle or old nonvirtualized list unchanged.
3. In parallel, root may design the independent R2-C0 pure return-path canonicalizer; no shared auth/middleware/storage callers yet. Recover remaining renderer states, then B3 consumer with collision-safe raw-query lifetime and the existing terminal access latch. Keep scope/session/denial/late-result tests in the [R2 plan](architecture/c1-ui-r2-integration-plan.md).
4. Return-path/server consumer and route/nav exposure require separate critical/security/QA/performance/browser/build gates. Candidate whole-screen specs are not yet recovered or passed. Do not open a third PR.

## Resources and preserved work

- Checkout lease `codex-c1-bootstrap-integrate-20261206` covers this root's integration/checkpoint; release after clean published handoff. The harness author must acquire its own bootstrap checkout lease even for private files. Read-only reviewers do not acquire write leases; at most two specialists active globally.
- No shared build/integration/Playwright lock taken for these unexposed slices. Heavy work must acquire `D:/recruiting-wt/.integration.lock` atomically; never steal.
- Persistent Supabase55322 unchanged; no reset/reseed/rate-limit deletion, server launch or owner-server stop. Disposable55332 unused.
- Original candidate WIP lease/dirty PNGs, M7 dirty source/captures and unrelated larvacean D137 document preserved. Private caches/auth/env remain ignored.
- Token/cost unavailable; no savings or comparative speed claim. Actual phone/zoom remain owner checks.

## Archived 2026-12-06 - C1 feedback/source-review checkpoint

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-06 (C1 feedback integrated; bootstrap source gates advancing)

Owner authorized continued Phase2 work with the same specialist models and asked Claude to agree a bounded agent split with Codex. Codex retains coordination/merge ownership; Claude may supervise one explicitly assigned specialist on an isolated named worktree. Retain existing role efforts, critical/security High and at most two active specialists total; no further delegation. Existing green-CI merge-commit authorization persists. Max two open PRs; no deployment, Phase3, M9 or VAC-01-2 B advance.

- Recovery branch `tolkyu/c1-ui-recovery`, integrated feedback source `f6425f8`. Conflict-free main integration `12557fd` includes M8 A/B through `e02f251`; comparison with current green main `028e067` found no changes to candidate provider/authz/filter contracts. R1/R2-A helpers remain unexposed; do not bulk-copy original WIP.
- B0 `3ebe162`: callback-only scoped filters plus additive candidate messages; 12 mounted tests and static gates PASS. Independent critical code APPROVED, security four SSR/DOM proofs PASS, QA three mounted transitions PASS, 67-message translation proof PASS. [Evidence](c1-ui-recovery-r2b0.md).
- B1a `6033b28`: supplied-only candidate cells, native headers and all 11 stage icons; 264 production lines. Initial 35 mounted tests PASS. Review found missing design-required icons; repair1 has 11 FAIL before / 11 PASS after, 24 unchanged cases excluded. Final critical code/design APPROVED; security three SSR/DOM proofs PASS; independent QA three mounted transitions/semantics PASS. Root verified reviewed hashes. [Evidence](c1-ui-recovery-r2b1a.md).
- B2a `f6425f8`: 80-line error/pager widgets; 22 mounted tests and static gates PASS. Independent code/source UI-QA APPROVED, root verified source/test hashes and integrated conflict-free without repeating suites. [Evidence](c1-ui-recovery-r2b2a.md). Skeleton remains dependent on actual list geometry.
- No list/view/route/navigation/API/provider exposure. No whole-C1, server authorization, browser geometry, actual assistive technology, route bundle or runtime performance acceptance. No successful full local suite repeated.
- M8-C PR33 merged `8dca2e1`, exact head `e940f7c`, all13 pre/post hosted jobs SUCCESS in `47631954168` / `47667135974`. Docs PR34 merged `028e067`; docs-only CI `47668877577` PASS with policy-approved skips. Hydration draft PR28 retains its separate original CLS failure; no waiver.
- Claude's independent B1b plan review requested four repairs. Focused Sol High architecture validation selected one virtualizer lifetime, visible-data CSS-responsive SSR bootstrap, measured origin and fixed header widths/4-or-6 spacers. [Revised plan](architecture/c1-ui-r2b-list-plan.md). No tests/browser/build/DB run for this plan repair; upstream jump/frame risks remain source inferences, not observed regressions.
- The first isolated slice is **B1b-0 bootstrap/layout**, before full virtual spacers. Native geometry, hydration no-new-shift and frame-tracker performance remain actual gates; mobile CLS <0.1 is not a substitute for component stability.
- Bootstrap branch `tolkyu/c1-list-bootstrap`, checkout `D:/orca/recruiting-app/c1-list-bootstrap`, pushed `374a6da`: 267 production lines and 17 mounted cases/static PASS after one test-only wrong-ul repair. Claude repeated the passing suite once; do not repeat it again. Independent critical code/design APPROVED and source-performance review found no blocker; privacy/QA and native/runtime gates remain open. Source is frozen until findings are assigned; no integration or runtime GO yet.

## Next

1. Finish separate bootstrap security/QA source gates; then approve a bounded isolated native-SSR/hydration harness before actual runtime GO. Preserve exact source/artifact binding and the shared heavy lock; do not add a candidate route for convenience or restart the owner server.
2. Prove [B1b-0 bootstrap/layout](architecture/c1-ui-r2b-list-plan.md) native geometry, width fit, hydration stability and tracker cost. Activity proposal is10rem/minima54/71rem, unmeasured. Full B1b-1 virtualization requires root approval of that proof first. Do not copy the users lifecycle or old nonvirtualized list unchanged.
3. Recover remaining renderer states, then B3 consumer with collision-safe raw-query lifetime and the existing terminal access latch. Keep scope/session/denial/late-result tests in the [R2 plan](architecture/c1-ui-r2-integration-plan.md).
4. Return-path/server consumer and route/nav exposure require separate critical/security/QA/performance/browser/build gates. Candidate whole-screen specs are not yet recovered or passed. Do not open a third PR.

## Resources and preserved work

- Checkout lease `codex-c1-b2a-integrate-20261206` covers this root's integration/checkpoint; release after clean published handoff. Feedback and bootstrap engineer leases are released. Read-only reviewers do not acquire write leases; at most two specialists active globally.
- No shared build/integration/Playwright lock taken for these unexposed slices. Heavy work must acquire `D:/recruiting-wt/.integration.lock` atomically; never steal.
- Persistent Supabase55322 unchanged; no reset/reseed/rate-limit deletion, server launch or owner-server stop. Disposable55332 unused.
- Original candidate WIP lease/dirty PNGs, M7 dirty source/captures and unrelated larvacean D137 document preserved. Private caches/auth/env remain ignored.
- Token/cost unavailable; no savings or comparative speed claim. Actual phone/zoom remain owner checks.

## Archived 2026-12-06 - C1 B1b plan repair checkpoint

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-06 (C1 B1b plan repaired; isolated bootstrap next)

Owner authorized continued Phase2 work with the same specialist models and asked Claude to agree a bounded agent split with Codex. Codex retains coordination/merge ownership; Claude may supervise one explicitly assigned specialist on an isolated named worktree. Retain existing role efforts, critical/security High and at most two active specialists total; no further delegation. Existing green-CI merge-commit authorization persists. Max two open PRs; no deployment, Phase3, M9 or VAC-01-2 B advance.

- Recovery branch `tolkyu/c1-ui-recovery`, product head `6033b28`. Conflict-free main integration `12557fd` includes M8 A/B through `e02f251`. R1/R2-A helpers remain unexposed; do not bulk-copy original WIP.
- B0 `3ebe162`: callback-only scoped filters plus additive candidate messages; 12 mounted tests and static gates PASS. Independent critical code APPROVED, security four SSR/DOM proofs PASS, QA three mounted transitions PASS, 67-message translation proof PASS. [Evidence](c1-ui-recovery-r2b0.md).
- B1a `6033b28`: supplied-only candidate cells, native headers and all 11 stage icons; 264 production lines. Initial 35 mounted tests PASS. Review found missing design-required icons; repair1 has 11 FAIL before / 11 PASS after, 24 unchanged cases excluded. Final critical code/design APPROVED; security three SSR/DOM proofs PASS; independent QA three mounted transitions/semantics PASS. Root verified reviewed hashes. [Evidence](c1-ui-recovery-r2b1a.md).
- No list/view/route/navigation/API/provider exposure. No whole-C1, server authorization, browser geometry, actual assistive technology, route bundle or runtime performance acceptance. No successful full local suite repeated.
- M8-C PR33 merged `8dca2e1`, exact head `e940f7c`, all13 pre/post hosted jobs SUCCESS in `47631954168` / `47667135974`. Docs PR34 merged `028e067`; docs-only CI `47668877577` PASS with policy-approved skips. Hydration draft PR28 retains its separate original CLS failure; no waiver.
- Claude's independent B1b plan review requested four repairs. Focused Sol High architecture validation selected one virtualizer lifetime, visible-data CSS-responsive SSR bootstrap, measured origin and fixed header widths/4-or-6 spacers. [Revised plan](architecture/c1-ui-r2b-list-plan.md). No tests/browser/build/DB run for this plan repair; upstream jump/frame risks remain source inferences, not observed regressions.
- The first isolated slice is **B1b-0 bootstrap/layout**, before full virtual spacers. Native geometry, hydration no-new-shift and frame-tracker performance remain actual gates; mobile CLS <0.1 is not a substitute for component stability.

## Next

1. Reconcile current main before integration; preserve reviewed candidate source and all original WIP. Claude receives only the named bootstrap assignment, with its own edit lease and branch; commit/push only there, no PR/merge or shared runtime changes.
2. Implement/prove [B1b-0 bootstrap/layout](architecture/c1-ui-r2b-list-plan.md) with real scoped cells, CSS-gated SSR data, visible-row identity through hydration and native fixed-column geometry. Full B1b-1 virtualization requires root approval of that proof first. Do not copy the users lifecycle or old nonvirtualized list unchanged.
3. Recover remaining renderer states, then B3 consumer with collision-safe raw-query lifetime and the existing terminal access latch. Keep scope/session/denial/late-result tests in the [R2 plan](architecture/c1-ui-r2-integration-plan.md).
4. Return-path/server consumer and route/nav exposure require separate critical/security/QA/performance/browser/build gates. Candidate whole-screen specs are not yet recovered or passed. Do not open a third PR.

## Resources and preserved work

- Checkout lease `codex-c1-b1b-plan-20261206` covers this root's documentation repair; release after clean published handoff. The old B0/B1a and M8 leases are released. Isolated implementation must acquire its own checkout lease.
- No shared build/integration/Playwright lock taken for these unexposed slices. Heavy work must acquire `D:/recruiting-wt/.integration.lock` atomically; never steal.
- Persistent Supabase55322 unchanged; no reset/reseed/rate-limit deletion, server launch or owner-server stop. Disposable55332 unused.
- Original candidate WIP lease/dirty PNGs, M7 dirty source/captures and unrelated larvacean D137 document preserved. Private caches/auth/env remain ignored.
- Token/cost unavailable; no savings or comparative speed claim. Actual phone/zoom remain owner checks.

## Archived 2026-12-06 - C1 B0/B1a checkpoint

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-06 (C1 B0/B1a recovered, unexposed)

Owner authorized continued Phase2 work with the same specialist models: Sol Medium ordinary roles, Sol High critical/security; max two active workers, no nesting. Existing green-CI merge-commit authorization persists. Max two open PRs; no deployment, Phase3, M9 or VAC-01-2 B advance.

- Recovery branch `tolkyu/c1-ui-recovery`, product head `6033b28`. Conflict-free main integration `12557fd` includes M8 A/B through `e02f251`. R1/R2-A helpers remain unexposed; do not bulk-copy original WIP.
- B0 `3ebe162`: callback-only scoped filters plus additive candidate messages; 12 mounted tests and static gates PASS. Independent critical code APPROVED, security four SSR/DOM proofs PASS, QA three mounted transitions PASS, 67-message translation proof PASS. [Evidence](c1-ui-recovery-r2b0.md).
- B1a `6033b28`: supplied-only candidate cells, native headers and all 11 stage icons; 264 production lines. Initial 35 mounted tests PASS. Review found missing design-required icons; repair1 has 11 FAIL before / 11 PASS after, 24 unchanged cases excluded. Final critical code/design APPROVED; security three SSR/DOM proofs PASS; independent QA three mounted transitions/semantics PASS. Root verified reviewed hashes. [Evidence](c1-ui-recovery-r2b1a.md).
- No list/view/route/navigation/API/provider exposure. No whole-C1, server authorization, browser geometry, actual assistive technology, route bundle or runtime performance acceptance. No successful full local suite repeated.
- M8-C PR33 merged `8dca2e1`, exact head `e940f7c`, after all13 full hosted jobs SUCCESS in run `47631954168`. Post-merge main run `47667135974` pending at this checkpoint. A/B pre/post hosted gates already PASS. Hydration draft PR28 retains its separate original CLS failure; no waiver.

## Next

1. Reconcile current main before integration; preserve reviewed candidate source and all original WIP. Complete M8 post-merge monitoring separately.
2. Implement [B1b measured list](architecture/c1-ui-r2b-list-plan.md) as a bounded slice: stable measured variable-height rows, natural window scrolling, native semantics and meaningful virtualization tests. Do not copy the old nonvirtualized list as final acceptance.
3. Recover remaining renderer states, then B3 consumer with collision-safe raw-query lifetime and the existing terminal access latch. Keep scope/session/denial/late-result tests in the [R2 plan](architecture/c1-ui-r2-integration-plan.md).
4. Return-path/server consumer and route/nav exposure require separate critical/security/QA/performance/browser/build gates. Candidate whole-screen specs are not yet recovered or passed. Do not open a third PR.

## Resources and preserved work

- Checkout lease `codex-c1-r2b0-20261206` covers this root and assigned workers; release after clean published handoff. M8 delivery uses its separate checkout lease.
- No shared build/integration/Playwright lock taken for these unexposed slices. Heavy work must acquire `D:/recruiting-wt/.integration.lock` atomically; never steal.
- Persistent Supabase55322 unchanged; no reset/reseed/rate-limit deletion, server launch or owner-server stop. Disposable55332 unused.
- Original candidate WIP lease/dirty PNGs, M7 dirty source/captures and unrelated larvacean D137 document preserved. Private caches/auth/env remain ignored.
- Token/cost unavailable; no savings or comparative speed claim. Actual phone/zoom remain owner checks.

## Archived 2026-12-06 - C1 recovery entry checkpoint

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify current GitHub state before continuing.

## Checkpoint - 2026-12-05 (Codex, B local gates complete / C combined build ready)

Owner resumed M8 and authorized continued Phase2 work, including retrying the same specialist models. Retain Sol Medium ordinary roles / Sol High security, at most two active workers, no nesting. Existing autonomous green-CI Phase2 merge authorization persists; merge commits, at most two open PRs. No deployment, Phase3 or VAC-01-2 B advance.

- **M8-A MERGED:** PR31, merge `284d5d3`, final head `2dcacd2`; all13 full hosted jobs SUCCESS in run `47529451783`. Post-merge main run `47531369354` independently verified all13 SUCCESS on2026-12-05 16:34UTC. A local union1276=1182PASS/94declaredconditionalSKIP, zero missing/duplicate/unresolved failures. Never repeat those passes. Source/code/security,13-image visual review,40keyboard supplement and bounded performance observations PASS within documented limits. [QA](qa-m8-a.md), [UX](ux/review-m8-a.md).
- **M8-B source complete:** `D:/orca/recruiting-app/m8-positions`, branch `tolkyu/m8-positions`; R1 `1a86530`, R2 `8c9cacf`, geometry regression `2df1a6f`. Mobile one-scrollport plus separate flow footer, coarse44px actions and12px catalog cards. Source/code/security/performance reviews PASS;47 focused units/static gates PASS. Confirmed local group-title overflow repaired and independently verified. No behavior/auth/cache changes.
- **A integrated into B:** conflict-free merge `5136687`; four B product/test files byte-identical to `2df1a6f`. Fresh combined production build and size exits0; artifact `hdkvuI4jsm-fYpZuz0us2`. Earlier B-only artifact `WnvZD_uSc2cJEFY_J_DpC` is superseded for acceptance. Logs `.cache/m8b-runtime/combined-{build,size}.log`.
- **Actual B170/170 PASS:** desktop83/mobile83/admin-related4, all seven batch exits0, zero skips/failures/missing/unexpected/duplicates or repeated IDs. Root independently reconciled raw cases. Geometry72 includes initial axe, both44px dimensions, single scroll mode/footer separation, ordinary scroll, Tab both directions, dialog lock/return and canonical maximum names. Only named pending-MFA401 fixture renewed; no reset/reseed. [QA](qa-m8-b.md).
- **Six B captures + independent visual PASS:** five initial states and one ordinary-scrolled inactive mobile state showing Activate, all matching latest copies; initial inactive image preserved privately. Gallery regenerated. Mocked-SSR capture418 is retained as a fixture limitation, not a real hydration pass. [UX](ux/review-m8-b.md).
- **Bounded B runtime observations complete:** real SSR and post-hydration300-row GET fixture at390/768/1440 had no page/HTTP errors, no horizontal overflow and correct native scrolling. Original detached-SSR fixture418 causally isolated; original+first visibility-event timeout retained, second harness repair PASS. Two repairs exhausted for diagnostic M8B-PERF-HYDRATION-1. Large synthetic7-to300 desktop cumulative shifts0.605642/0.461592 retained; no controlled baseline, general CLS/capacity/comparative acceptance or speedup claim. Full hosted performance gate remains required; no threshold waived. [Performance](perf/review-m8-b.md).
- **C combined build ready:** `D:/orca/recruiting-app/m8-request-actions`, branch `tolkyu/m8-request-actions`, source `78e99cb`, B integration `8414b5b`, checkpoint `0dc7e22`. Only PROGRESS conflict resolved by retaining both records; four B source/test files and C request form remain byte-identical to their reviewed versions.59units/typecheck/lint/format PASS. Fresh combined artifact `DFu8T3DkqpeEbrYjP4Zcd`, build/config/size exits0 at19:24UTC; request162.12kB gzip/180kB, positions163.71kB. Old standalone C artifact superseded.
- **C runtime pending:** exact64 IDs collected in four17/15 desktop/mobile batches; guarded `.cache/m8c-qa-run` prepared, no C cases executed. Owner asked to switch B to C manually, then verify exact C manifest200 before GO. No owner server stopped or agent launch attempted. Automatic launch approval rejected starts (`blocked by policy`); never bypass/retry another launch method.
- Actual browser zoom / physical phone remain owner checks. Hydration draft PR28 retains original CLS failure; no acceptance claim. C1-R2-B remains separate/unexposed; no M9 or Phase3 advance.

## Next

1. Publish final B evidence, wait latest draft checks green, mark ready and monitor all full hosted gates before authorized merge commit. Previous draft `fd5a817`/run `47532311236` passed static/tests/secrets/quality but skipped runtime jobs. Two open PRs remain28/32; no C PR until a slot is free.
2. Never repeat completed B170 or A1276 local cases. After owner switch, bind C runner to exact combined artifact and run64 serially, plus48px/40px/footer-focus geometry and three lean changed request captures/UX. Source unchanged through documentation merges does not require repeated passing suites.
3. Preserve original failures, exact per-case ledgers and repair counts; renew only named401 fixtures. No reset/reseed/rate-limit deletion. C integration/full hosted gates remain before whole-M8 acceptance; no deployment.

## Resources

- B checkout lease `codex-m8-positions-20261205`, C lease `codex-m8c-request-20261205`; A lease released after clean merged checkpoint. Owner last served B/PID17328; C switch requested. Assigned workers share disjoint files. Release only after clean published checkpoint.
- Shared `D:/recruiting-wt/.integration.lock`: atomic bounded build/browser ownership, never steal. No lock retained after combined build. No parallel heavy work.
- Persistent Supabase55322, original M7 dirty source/~876PNGs, candidate WIP and unrelated larvacean D137 document preserved. Disposable55332 unused. Private `.env`, `.playwright-auth`, `.cache` remain ignored.
- Token/cost totals unknown. No speedup claim, thresholds weakened, repeated full local CI or deployment.

## Archived 2026-12-06 - M8-C local acceptance checkpoint

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md).

## Checkpoint - 2026-12-06 (M8-C local acceptance complete)

Owner authorized continued Phase2 work and green-CI merge commits, max2 open PRs. Keep same models: Sol Medium ordinary roles / Sol High security, max2 workers, no nesting. No deployment, Phase3, VAC-01-2B or M9 advance.

- A PR31 merged284d5d3, all13pre/post hosted checks PASS; local1276=1182PASS/94declaredSKIP. B PR32 mergede02f251, all13pre/post hosted checks PASS; local170/170PASS plus6-image UX. Do not repeat either matrix.
- C PR33 currently draft on tolkyu/m8-request-actions, source ebafdde; exact runtime kJ86yfHuK3V-MkUI_Ooa6 in D:/orca/recruiting-app/m8-request-runtime. User-started correct server3100 verifiedmanifest200; leave running. Build/config/size exits0, request162.11kB/180kB. No server/build changes during final QA.
- Source ebafdde / exact production artifact `kJ86yfHuK3V-MkUI_Ooa6`. Four serial whole-file/project batches: request desktop17PASS, content desktop14PASS/1declaredSKIP, request mobile17PASS, content mobile15PASS. Exact64unique=63PASS/1expected touch-only desktopSKIP; mobile counterpartPASS; zero failed/missing/unexpected/duplicate IDs, all exits0, no retries. No successful suite repeated.
- Actual loaded geometry and controlled real-component SSR parity PASS at320/390/720/1440; maximum delta0px against2px gate. Both mobile actions48px, desktop40px;20 real forward/reverse focus observations PASS, no horizontal overflow/page/HTTP errors/mutations. Script-free loading fixture has0script tags/requests; this is not an actual Suspense-transition or CLS claim.
- Three approved95 request PNGs captured (desktop light/dark, mobile light), exact matching latest copies, gallery regenerated. Independent ux-ui-designer Sol Medium opened all3 and returned PASS,0blocking findings. Actual browser zoom and physical phone remain unclaimed.
- All8actor sessions200/no renewal. Normal-Origin schema-invalid probe02 returned400 VALIDATION_FAILED; no CSRF/auth change/reset/reseed/rate-limit deletion. C-R1 product repair1 and Origin configuration repair1 PASS. Original old-target2PASS/2FAIL/60unrun retained privately.
- Geometry01 interrupted0bytes retained with interruption report. Local causal control isolates disabled-JS doubleRAF callback stall; measurement harness repair1 script-free JS-enabled clone/stage persistence/deadlines PASS in geometry02. No second product repair. Controls/footer parity gate remains2px.
- Source/code APPROVED; independent final3-image UX PASS. PR33 full hosted gates and merge remain pending; latest draft run47588561385 static/secrets/tests/quality PASS, runtime skipped by draft policy. Hydration draftPR28 original CLS failure remains open; no acceptance. [QA](qa-m8-c.md), [UX](ux/review-m8-c.md), [review](review-m8-c.md).

## Next

1. Format/diff-check only new docs/gallery metadata; commit/push accepted C evidence, keep latest draft CI green, then ready PR33 for full hosted CI. Verify all13 SUCCESS at exact head before authorized merge commit; verify post-merge main CI. No passing local suites repeated for docs/images.
2. Reconcile current main before merge; preserve reviewed source. Keep PR28 separate and max2 open PRs. No M9/Phase3/deployment.

## Resources

- Source checkout D:/orca/recruiting-app/m8-request-actions; root lease codex-m8c-qa-20261206 held until published clean checkpoint, release then reacquire before future writes. Runtime child lease released. Never steal leases.
- Shared D:/recruiting-wt/.integration.lock released after finalgeometry/capture; atomic bounded ownership only. Runtime server remains user-owned. Persistent Supabase55322 preserved; disposable55332 unused.
- Private .cache/m8c-r1-qa-run contains exact reconciliation, geometry02, capture01, originalinterrupt/control. No secrets committed. Original M7dirty/~876PNGs, candidateWIP and unrelated larvaceanD137 document preserved.
- Actual zoom/physical phone remain owner checks. Token/cost unknown; no comparative speed/CLS claim.

# Handoff — current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify current GitHub state before continuing.

## Checkpoint — 2026-12-05 (Codex, M8-A runtime in progress)

Owner requested Phase 2 continuation at M8 and explicitly authorized necessary work. Existing autonomous Phase 2/green-CI merge authorization persists; at most two open PRs, merge commits. No Phase 3 or VAC-01-2 B authorization. Preserve persistent data and stopped trees.

- **M7 COMPLETE.** Main `56d482d`, hosted run `47335621232` verified SUCCESS before M8. Do not repeat completed M7 work.
- **M8-A source complete/reviewed**, `D:/orca/recruiting-app/m8-detail`, branch `tolkyu/m8-detail`, draft PR #31. Published implementation `c73ecfd`; local test repair/captures/reports extend it. Full-width detail/pending, xl 1:1.6 grid/gap24, readable content; inspector/actions/permissions/strings unchanged.
- Engineer98 units, independent code5 and security24 cases PASS; static/typecheck/build exit0 and all route JS caps PASS (card167.7 kB gzip). Product source remains frozen at the original artifact `roLnFUaaaaUX_gJJcFyMg`.
- **SERVER BLOCK RESOLVED BY OWNER:** automatic approval rejected local server starts. Owner manually started exact artifact on3100/PID18592; it remains running and must not be stopped by an agent. Do not retry another launch path. No3101 needed by this selected scope.
- Geometry9/9 PASS after one test-only ZWJ fixture repair/canonical schema guard. Original500 retained. Names/keyboard supplement PASS: bounded names <=120 chars, 40 real Tab-focus checks at320/390/720/1024/1440. Initial sr-only-radio hit-test assumption corrected to painted label with2pxfocus outline; no product fix.
- **QA matrix44 whole files/1276 unique cases.** All403desktop completed=398PASS/5conditionalSKIP; remaining873 mobile/request cases running. Use saved per-case ledger, never repeat passes. The original32/37-file inventories were expanded for default inspector consumers. See [QA](qa-m8-a.md); collection is not execution.
- **13 changed PNGs**, latest pairs match; gallery regenerated. Independent visual PASS covers initial11 and two private-state appendix images. Private CANCELLED image is a visible-DTO fixture, not an actual transition proof. [UX](ux/review-m8-a.md).
- Scoped runtime/performance observations PASS in short readiness windows, with explicit limits; no speedup/general CLS/latency claim. Actual browser zoom and physical-phone checks remain owner-run. [Source review](review-m8-a.md), [performance](perf/review-m8-a.md).
- Hosted draft CI on `c73ecfd` passed static/tests/secrets/quality; browser/performance jobs skipped by policy. Current local checkpoint and remaining acceptance need fresh CI. Keep draft, no merge/deploy/M8 acceptance yet.
- **M8-B/C next:** positions/F10 and visual inspection remain by [plan](ux/m8-implementation-plan.md). C1-R2-B stays separate/unexposed; verify its live branch. Hydration draft PR #28 `df2512a` retains its failed original maximum-CLS gate. No new changes to those streams.

## Next

1. Continue only missing case IDs from `.cache/m8-qa-prep/reconciliation.json` against `collection-final.json`; 44files/1276cases. Runner: one worker/no-deps/maxfail1/global540000, assertions-only PNG mode. Native PowerShell script execution was disabled; use direct CLI plus inline atomic lock, never change ExecutionPolicy.
2. Resolve unexpected failures with retained originals and at most two repairs per failure. At cohort boundaries serialize auth `/me` and save refreshed private cookies on200; renew only named401 fixtures, normal Admin TOTP before pending aal1. Never reset/reseed/delete rate-limit rows.
3. Finalize QA/UX/performance evidence, push clean checkpoint, complete hosted full CI before ready/merge. M8-B/C follow; no M9/Phase3 advance.

## Resources

- Root checkout lease `codex-m8-runtime-20261205` remains active during resumed work. Shared file lock `D:/recruiting-wt/.integration.lock` is atomically created per bounded phase and released afterwards. Never steal it.
- Owner server18592/3100 preserved. Ignored `.next`, `.cache/m8-*`, `.playwright-auth`, `.env` hold local runtime/private evidence. Persistent Supabase55322 preserved; disposable55332 unused; migration0018 reserved.
- An earlier QA worker hit a usage limit; a new bounded QA worker resumed saved results. No source/product escalation or repeated passing suite. At most two active workers/no nesting; usage/cost unknown.
- Original M7 dirty source/~876 PNGs, candidate WIP and unrelated larvacean D137 document untouched.

---

# Handoff — current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Read current GitHub state before continuing.

## Checkpoint — 2026-12-05 (Codex, M8-A draft)

Owner requested Phase 2 continuation at M8. Existing autonomous Phase 2/green-CI merge authorization persists; at most two open PRs, merge commits. No Phase 3 or VAC-01-2 B authorization. Preserve persistent data and stopped trees.

- Main `56d482d` and hosted run `47335621232` verified SUCCESS. M7 is complete; do not repeat its matrix.
- **M8-A source implemented**, isolated `D:/orca/recruiting-app/m8-detail`, branch `tolkyu/m8-detail`: full-width detail/pending, xl 1:1.6 grid, 24 px gaps, urgency/team then conditions, readable full-width content. Inspector remains one column; actions/permissions/strings unchanged.
- Engineer 98 units, independent code 5 mounted cases and security 24 denial/draft cases PASS; product typecheck/lint/format, production build exit 0 and all route size caps PASS. Card 167.7 kB gzip. [Review](review-m8-a.md), [QA](qa-m8-a.md), [performance scope](perf/review-m8-a.md).
- **Runtime BLOCKED:** automatic command approval rejected hidden and foreground local server starts, giving only `blocked by policy`. No server was started and no alternative launch path attempted. Geometry/shared-screen E2E, captures, visual acceptance, zoom/focus/layout-stability checks remain unrun. Collected QA cases are not passes. Keep draft; no merge/deploy/M8 acceptance.
- M8-B positions/F10 and M8-C visual inspection remain. [Plan](ux/m8-implementation-plan.md), [F10 baseline](ux/m8-f10-baseline.md). At coarse 768 px actions were 40×44; mobile sticky create initially obscured two action centers. No speculative fix.
- C1 recovery remains separate, unexposed, latest known branch `tolkyu/c1-ui-recovery`; previous R2-A `ebb17ea` accepted only scoped controller work. Next R2-B validated consumer/raw-query generation disposal, then R2-C/D. Verify current branch before touching it; do not recreate accepted R0/R1/R2-A.
- Hydration draft PR #28 `df2512a` still blocked by original repaired maximum-CLS gate. Its draft static/test successes do not close browser/performance gates. No new hydration changes.

## Next

1. Resolve server-execution approval block or obtain an owner-started test server for this exact artifact; reuse private sessions and validate them first. Run new geometry then complete the QA inventory serially under the shared lock. Retain original failures, at most two repairs per failure; do not count collection as execution.
2. Complete scoped UX/performance/browser/capture gates and hosted CI before ready/merge. Continue M8-B/C by dependencies; no M9 advance yet.
3. Resume separate C1 and hydration streams from verified checkpoints, preserving scope boundaries.

## Resources

- Root edit lease `codex-m8-20261205` releases after pushed checkpoint. Shared `D:/recruiting-wt/.integration.lock` absent after successful build; no owned application server. Fresh artifact and logs in ignored `.next` / `.cache/m8-runtime`.
- Private `.env` and `.playwright-auth` copied from m7-verify; no secrets published. Persistent Supabase 55322 preserved, no reset/reseed/rate-limit deletion. Disposable integration DB55332 not used; migration0018 remains reserved.
- Old M7 dirty source/~876 PNGs, candidate WIP and unrelated larvacean D137 file untouched. No screenshot changes.
- MEDIUM/standard visual risk; at most two active workers, no nested agents. Usage/cost unknown; no savings claim.

---

# Handoff — current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Read GitHub state before continuing; old task labels below the latest PROGRESS checkpoint are historical.

## Checkpoint — 2026-12-04 (Codex coordinator)

Owner authorized autonomous Phase 2 continuation and merge after green CI, using merge commits; at most two open PRs. Phase 3 and VAC-01-2 B remain unauthorized. Preserve stopped trees and persistent data; no stash, reset or reseed.

- **M7 COMPLETE:** PR #27 / R1 merged `0344495`; PR #29 / R2 merged `0bdfa23` from final `8c45c61` after all 13 hosted checks passed (`47328909218`). Post-merge main CI `47331211915` also passed all 13 checks. No source conflict resolution or local full-suite repetition.
- R2 final local union **883 PASS / 63 conditional SKIP, 946 unique cases**, 75 focused units, five geometry cases, independent code/security/performance and eight-image visual PASS. Paired latest copies match; gallery regenerated. [QA](qa-m7-r2.md), [UX](ux/review-m7-r2.md), [gallery](../screenshots/phase-2/index.html). Historical failures/build-exit limitation retained; no timing/general CLS claim.
- Completed earlier: PR #26 tooling, PR #25 published-fields API, D117, M3–M6, M10, C1 read APIs/schema, TASK B. Do not recreate them from old handoffs.
- **C1-R0/R1 checkpoint:** `D:/orca/recruiting-app/c1-ui-recovery`, branch `tolkyu/c1-ui-recovery`, pushed `591430a`. Validated filter/navigation helpers plus GET/POST search transport and local debounce. Final 177/177 units, typecheck/lint/format, independent critical code/security/QA PASS. QA ran 15 scenarios / 16 real loopback HTTP requests. [Evidence](https://github.com/tolkyu/rcrt-app/blob/591430a/docs/c1-ui-recovery-r1.md).
- C1 remains unexposed: no route consumer or main merge. Hash is not encryption; q remains in component/query closure memory. Tags, validated consumer/READY gating, session/denial/cache/late-response handling, RSC/Next navigation and responsive virtualized UI remain gates. [R2 plan](https://github.com/tolkyu/rcrt-app/blob/3e3c41e/docs/architecture/c1-ui-r2-integration-plan.md) is published; first slice is the candidate-local access controller with real provider/QueryClient consumer tests. Branch integrates main without conflicts at `746b49c`; source is unchanged from accepted R1.
- **C1-R2-A scoped PASS**, pushed `ebb17ea`: [controller checkpoint](https://github.com/tolkyu/rcrt-app/blob/ebb17ea/docs/c1-ui-recovery-r2a.md). 26 mounted access cases PASS on final source, plus 81 unchanged earlier passes; final typecheck/lint/format PASS. Independent critical code/security/QA PASS with distinct 3/2/3 proofs. Added-key hydration and throwing local-reset cleanup repaired once each; failures preserved. No real UI/server/Next exposure or main merge. Equal-key raw-query changes, unavailable-buffer hiding and actual consumer integration remain R2-B gates.
- **M8 next:** [implementation plan](ux/m8-implementation-plan.md), [fresh F10 diagnostic](ux/m8-f10-baseline.md). At coarse 768px, 16 table actions are 40×44 instead of 44×44. Mobile actions have 44px layout height, but the sticky create button initially obscures two; centered scrolling clears axe. No speculative fix. M7 integration prerequisite is satisfied; M8 code has not started. M9/M11 follow dependencies.
- **Hydration draft PR #28:** `df2512a`, still blocked. Repaired 80-visit comparison FAIL: 7/8 groups; create/desktop max CLS 0.00365034→0.00488035. Forty diagnostic visits explain common footer shifts only. Four repaired held-chunk checks PASS; 767 old regressions predate repair; 586 remaining cases are collected, not passes. Original CLS, functional/interaction and final acceptance gates stay open. [Evidence](https://github.com/tolkyu/rcrt-app/blob/df2512a/docs/qa-hydration-fix.md).
- Early account-menu interaction remains unconfirmed; readiness-waiting test is not a product repair. D137 purge/restore explicit; VAC-01-2 B needs separate GO. No Phase 2 acceptance or deployment.

## Next

1. Confirm post-merge main CI, then continue M8 by its plan with focused source/review/QA/performance gates. Do not repeat the completed M7 matrix.
2. Continue C1-R2-B by the published plan: recover bounded renderer pieces and connect the reviewed access controller without page/nav exposure; explicitly dispose raw-query generations even with equal hash keys. R2-C canonical return and R2-D server hydration follow. Keep unused helpers off main until actual consumer gates pass.
3. Keep hydration draft until its original failed gate closes. Continue C2 and remaining Phase 2 work by verified dependencies.

## Resources

- M7-R2/C1 product leases released after clean pushed checkpoints. Documentation lease `codex-phase2-checkpoint-20261204` releases after publication. No active build/browser/integration lock or owned application server.
- M7 server PID10200/18476 verified against metadata/command roots and stopped after F10 diagnostics. No other process stopped.
- Shared heavy lock `D:/recruiting-wt/.integration.lock`: named owner, phase <=10min, serial build/Playwright/integration. Reuse sessions; renew only a named expired fixture. Never delete rate-limit rows.
- Persistent Supabase55322 preserved; disposable DB55332; migration0018 reserved. Newman/dev-ui CI-only. Preserve original M7 source/~876 dirty PNGs, stopped candidate WIP/captures, and unrelated larvacean D137 document.
- Scope: M7 docs SIMPLE/small; C1 MEDIUM/critical PII with independent code/security/QA. At most two active workers, no nested agents. Usage/cost unknown; no savings claim.

---

# Handoff — current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Continue independent work during CI; never wait on GitHub when useful work is available.

## Checkpoint — 2026-12-04 (Codex coordinator)

Owner authorized Phase 2 continuation and merge after green CI, using merge commits; at most two open PRs. Phase 3 and VAC-01-2 B remain unauthorized. Preserve stopped trees/leases/data, no stash or reseed.

- Main `0344495`: M7-R1 PR #27 merged from `909ed57` with all 13 checks green. Post-merge CI `47283002487` also SUCCESS. Local R1 union: 925 PASS / 59 conditional SKIP (984 cases); source/security/UX and four header-state captures published. R1 lease released.
- Completed earlier: PR #26 tooling, PR #25 published-fields API, D117, M3–M6, M10, C1 read APIs/schema and TASK B. Do not rebuild these from old handoffs.
- **M7-R2 / PR #29:** `D:/orca/recruiting-app/m7-verify`, branch `tolkyu/m7-r2`. Source `1ef5729`, main integration `fd90416`, published progress `6bed0ec`; all 13 hosted checks passed on that progress head. Final captures/reports/checkpoint still need push and fresh CI before merge.
- R2 local gates COMPLETE: 75 focused units/typecheck/lint; independent code/security/performance PASS; 5 geometry cases and actual first-row Y426→294; 25-file shared-screen union 883 PASS / 63 conditional SKIP (946 cases). Initial duplicate-title locator failure/test-only repair and one stale MFA fixture/one named renewal retained separately. No unresolved test failure or full-suite repetition.
- R2 build compile/types/static/final summary and executable artifact verified; local process exit capture unavailable. Size exit0, all caps PASS: CLI-rounded list173.33/180kB, create181.52/185kB, draft182.1/185kB. No runtime speed/general CLS claim. Source bytes unchanged across checkpoints and main integration.
- R2 final visual PASS: eight images/16 paired paths, no bulk capture. Base Admin desktop/mobile and TL desktop plus selected urgent desktop, both themes. Corrected urgent images use scroll0/full page1533 high; ignored wrapper, not a production/helper patch. [QA](qa-m7-r2.md), [code](review-m7-r2.md), [security](security/review-m7-r2.md), [perf](perf/review-m7-r2.md), [UX](ux/review-m7-r2.md).
- **Hydration / draft PR #28:** `D:/orca/recruiting-app/vacancy-hydration-fix`, `df2512a`. Static/tests/quality PASS, draft browser/perf SKIPPED, not acceptance. Original repaired80-sample comparison FAIL (7/8groups; create/desktop maxCLS0.00365034→0.00488035). Ten diagnostic+30 controlled visits explain only common footer shifts; added shift not reproduced. No speculative fix/threshold waiver. Four repaired held-chunk checks pass; 767 regressions predate repair. Remaining21 create/draft files incl6screen specs:586 collected, not passes; interaction/originalCLS/final evidence gates open. [Evidence](https://github.com/tolkyu/rcrt-app/blob/df2512a/docs/qa-hydration-fix.md). Hydration lease released.
- **C1 UI recovery:** separate `D:/orca/recruiting-app/c1-ui-recovery`, branch `tolkyu/c1-ui-recovery`, checkpoint `586e985` from main0344495. R0 four helpers/tests (385lines), PII-in-ID serialization repaired before exposure, 25 units/typecheck/lint PASS plus independent critical code/security/QA PASS and four distinct QA proofs. No route consumer/UI/main merge; tags and Next/session/denial integration open. R1 POST transport recovery is active in six assigned files, no nav/render/API changes. No third PR.
- C1 API/schema/parser/scope match stopped WIP; reuse rather than recreate server. Original list WIP `a10f027` has real list sources; card WIP has helpers only, no card screen. Candidate denial/cache purge and late-response safety, single responsive virtualized renderer and scoped tags autocomplete remain blockers before UI exposure. Owner/card/history questions stay for their actual dependent slices, not R0/R1.
- **M8 plan:** [implementation plan](ux/m8-implementation-plan.md) published, no code yet. Card F12 widths remain max-w-3xl; F10 historical mobile target finding may already be partly fixed. A read-only baseline diagnostic may run; inspect its actual report before any target change. Stopped M7 has no dirty M8 detail/positions source in the checked paths. M8 shared vacancy implementation waits M7-R2 integration.
- Early account-menu interaction remains unconfirmed: navigation test waits for actual trigger hydration, not an early-press product repair. No full Phase 2 acceptance or Phase 3 advance.

## Next

1. Publish R2 final QA/UX/captures/gallery/checkpoint. Require all green on the new head, merge PR #29 with merge commit, confirm main CI while continuing independent work. Do not rerun passing local946 cases.
2. Finish bounded C1 R1 transport and independent critical reviews; keep unused helpers on checkpoint branch until real gated UI consumes them. Denial/nav changes later expand shared-screen gates. Preserve original WIP/captures.
3. After M7 integration, execute M8 by the plan, then M9/M11; independently continue candidate UI/C2 by verified dependencies. Hydration remains draft until its actual failed gate closes. D137 purge/restore and VAC-01-2 B boundaries remain explicit.

## Resources

- Active root leases: `codex-m7-r2-continue-20261204` (R2 publication, resumed by coordinator after confirming no other active Orca agent), `codex-c1-ui-recovery-20261204` (C1 stopped work preserved). Workers share root lease with disjoint files; two active workers max, no nested agents. R1/hydration leases released.
- Shared `D:/recruiting-wt/.integration.lock`: named owner, heavy phase <=10min, no overlapping build/Playwright/integration. Only own verified PIDs stopped. R2 servers10200/18476 remain for authorized read-only F10 check, then must be stopped and lock released. Reuse sessions; renew named expired identity only, coordinate rotating tokens.
- Persistent Supabase55322 preserved, never reseed users/vacancies or delete rate limits. Disposable DB55332; migration0018 reserved. Newman/dev-ui CI-only. No deployment.
- Preserve original `D:/recruiting-wt/m7` source/~876 dirty PNGs, older `m7-recovery`, stopped `c1-ui`/`c1-cardui` and unrelated larvacean D137 document. Metrics/cost unknown; no savings claim.

---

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

# Handoff - current state only

> Latest checkpoint only; earlier checkpoints: [archive](archive/handoff-log.md).

## Checkpoint - 2026-12-03 (Codex coordinator, work in progress)

Owner approved continuing the proposed Phase 2 recovery plan. Claude is stopped. Preserve all stopped dirty worktrees; never stash or steal leases. At most two open PRs; green hosted CI before integration to main. Phase 3 and VAC-01-2 B are not started.

- Remote main is `3052028` after PR #26 (`c2b876b`) and PR #25 (`3052028`) merged on 2026-12-03, each with 13/13 hosted checks green. D117, M3-M6, M10, C1 schema/read APIs and TASK B are already merged; stale November local handoffs do not reopen them.
- PR #26 (`8c7d0a5`) repairs only parent-scoped Postman/Puppeteer tooling advisories. Independent code/security review and local compatibility/audit checks are recorded in `docs/security/tooling-advisories-20261202.md` on that branch. All 13 hosted checks passed and PR #26 merged as `c2b876b`.
- PR #25 now includes the same dependency repair via merge `44636c1`; only PROGRESS conflicted and both entries were retained. Dependency patch IDs match. Hosted run `47112190697` passed all 13 checks; PR #25 merged as `3052028`. No deployment occurred.
- Integration checkout: `D:/orca/recruiting-app/phase2-resume`, branch `tolkyu/phase2-resume`. It tracks the PR #25 integration head without touching the previous checkout's lease or dirty files.
- Hydration branch: `D:/orca/recruiting-app/vacancy-hydration-fix`, clean source `f4fcd864`. Committed `docs/qa-hydration-fix.md` correctly records 80/80 collected samples, two failed performance gates and 767 selected regression passes / 41 skips. The ignored older draft report is stale. Full performance acceptance is NOT granted.
- Hydration still fails draft/mobile conditions growth (+60.4ms vs <=50ms) and card/desktop LCP (+268ms). Some excluded `*screens.spec.ts` contain assertions, not only captures; applicable coverage and the supplementary form interaction comparison remain open.
- New ignored diagnostic files `.cache/hydration-diagnostic-20261203*` retain 20/20 successful diagnostic visits with numeric/allowlisted metadata. Conditions delay is after child response; React retry throttling is a hypothesis awaiting causal confirmation. H1 render scheduling remains unresolved. Exactly two identities were refreshed; credentials stay private. Two owned fixtures were cleaned (zero live), both owned servers stopped after that batch.
- M7-R1 is being recovered in clean `D:/orca/recruiting-app/m7-resume`, branch `tolkyu/m7-resume`. Scope: one header filter on desktop/phone (D150), preserve unknown/single/all semantics and lazy retry. No list/table/F11 restyle yet. Independent code review approved implementation and its focused repair. Local 22 shell units, retry units, typecheck/lint/format passed. Production shared-screen E2E, build/size and runtime UX checks remain gates.
- Original Claude source plus approximately 876 PNG changes remain untouched in `D:/recruiting-wt/m7`. The older `m7-recovery` dirty tree/lease is also untouched. Do not bulk-copy or accept its screenshot changes.
- Candidate UI recovery also has existing work: `D:/recruiting-wt/c1-ui` contains WIP commit `a10f027` (list screen/tests, 41 files) and uncommitted captures; `D:/recruiting-wt/c1-cardui` has modified query keys/denial helper and untracked card view/history/query modules. Preserve both; inspect/review before integration, do not rebuild from scratch or call them accepted.

## Next

1. Post-merge main CI `47114960801` on `3052028` passed. PR #26/#25 are merged; do not reopen those completed slices. Continue independent work while future hosted CI runs.
2. Repaired hydration comparison collected 80/80 samples; 7/8 groups pass. Draft/mobile readiness (+10.8ms) and card/desktop LCP (420ms on both sides) now meet their gates, but create/desktop maximum CLS increased from 0.00365034 to 0.00488035 in one sample. Preserve the failed comparison; diagnose shift sources before a product patch. Omitted assertion coverage and supplementary form interaction comparison remain open.
3. Finish M7-R1 gates, then recover R2/F11 separately. Continue M8, M9, M11, candidate UI and C2 by dependencies. D137 purge/restore remains explicit; VAC-01-2 B requires separate GO.

## Shared resources and validation

- Heavy work uses `D:/recruiting-wt/.integration.lock` with named owner; each phase <=10 minutes. Only its owner releases it. No overlap of builds, Playwright or integration.
- Existing Supabase containers were started without reset. Persistent DB port55322: no user/vacancy reseed or rate-limit deletion. Disposable integration DB is port55332; migration0018 remains reserved.
- Reuse saved sessions, refresh only named expired test identities. Stop only verified newly owned PIDs. Preserve failed artifacts and passing checks; D129 prohibits repeated full local CI suites.
- Owner explicitly authorized recovery of both stopped-session leases. Active leases: `codex-hydration-continue-20261203` and `codex-m7-continue-20261203`; release each after its handoff. An unused isolated `m7-verify` checkout was created before permission arrived; its lease is released and it has no implementation changes.
- Coordinator complexity/risk: CI integration SIMPLE/standard (exact reviewed dependency diff; docs-only conflict); M7-R1 MEDIUM/standard; hydration MEDIUM/standard plus privacy review. Two bounded workers, no nested agents. Usage/cost metrics unavailable; no savings or speedup claim.

- Conditions repair moved the hydration gate inside the lazy body; independent code review approved and 32 focused tests passed. Four repaired held-chunk cases pass; 767 older regressions predate this repair. Historical failed gates remain preserved. Local screenshot assertion-only mode keeps all geometry checks, skips PNG writes and is rejected in CI.
- M7-R1 fresh production build and all size caps pass on `b0f3216`; list 173330 bytes, create 181520/185000, draft edit 182100/185000. The full 28-file/984-case shared-screen matrix is running in serial bounded batches; no runtime acceptance yet. Scoped independent security review: `docs/security/review-m7-r1.md`.
- PR #27 is open; hosted CI runs in parallel with local work. Initial local menu-preload check falsely matched the global-error translation dictionary. Test-only repair uses the menu's call-form marker, verified present in the real menu chunk and absent from the dictionary; focused runtime recheck is pending. No application source or assertion threshold changed.

# Handoff - current state only

> Latest checkpoint only; earlier checkpoints: [archive](archive/handoff-log.md).

## Checkpoint - 2026-12-02 (Codex coordinator)

Owner appointed Codex coordinator and authorized continued Phase 2 work. Claude is stopped; do not depend on a Claude reply or resume duplicate writes. Never start Phase 3. Merge only on green CI, with a merge commit. At most two open PRs. D129 focused local checks; Newman and dev-ui remain CI-only.

Remote main: `e0efb19` (M10 / PR #24 merged). TASK B / PR #18 is done. Its green run `46674219350` summary was not captured; PR #25 adds identical validated summary output to stdout with a CLI equality test.

| Work               | Checkout / branch                                                                           | State                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| VAC-01-2 A         | `D:/orca/recruiting-app/vacancy-published-fields`, `tolkyu/vacancy-published-fields-review` | PR #25, source `adaee0b`; CI required. Generated contracts included by coordinator.             |
| HYDRATION-FIX-1    | `D:/orca/recruiting-app/vacancy-hydration-fix`, `tolkyu/vacancy-hydration-fix`              | `8a895be` on main; static/build/size pass, browser/runtime verification in progress.            |
| Hydration baseline | `D:/orca/recruiting-app/vacancy-hydration-baseline`                                         | Pure main `e0efb19`, fresh build ready.                                                         |
| M7                 | `D:/recruiting-wt/m7`, `design/m7-list`                                                     | Stopped dirty checkout preserved; source and 876 PNG changes need isolated recovery and review. |

A evidence: 129 focused feature units, 14 summary units, 140 unique integration cases, 306 affected regressions; 16 unit and 12 service mutation guards proved. Critical code/security/QA passed. Mutations restored; shared vacancy helper diff empty. Full attribution and initial test-only failures: [contract](vacancy-published-edit-contract.md). Purge/restore, timeline reader, detail DTO and UI are outside A.

Hydration: same-size placeholders plus early shared chunk import; fresh baseline/fixed builds pass. Initial JS bytes create `181373 -> 181468` (+95), draft `181949 -> 182097` (+148), within +200 and route limits. Browser lost-press proof, CLS/LCP/readiness and shared-screen regressions remain open; do not claim runtime acceptance yet.

## Next

1. Finish PR #25 hosted gates and hydrate runtime evidence in parallel; fix real failures, merge only green.
2. Recover M7 without losing dirty source or screenshots; then M8, M9, M11, candidate UI and C2. VAC-01-2 B is a separate bounded slice after A; archive purge/restore remains an explicit dependency.
3. Keep Phase 2 open until remaining design/product/QA gates are met; report owner questions without inventing decisions.

## Shared resources

- Lock `D:/recruiting-wt/.integration.lock`, owner file. Only its owner releases it; stale recovery needs verified stopped owner and authorization. Owner authorized recovery of the old stopped M7 lock. Each heavy phase at most 10 minutes; queue marker `.lock-queue/codex` while waiting.
- Checkout edit leases remain held by Codex for A, hydration and baseline. Never stash; WIP backups are on origin (`tolkyu/vac-fields-wip-20261201`, `tolkyu/vac-hydration-wip-20261201`). Preserve them.
- Disposable integration DB: port 55332 / recruiting_test. Shared local Supabase: port 55322 / postgres; retained data, no user/vacancy reseed or rate-limit deletion. Migration 0018 remains reserved; A needs no migration.
- Reuse one auth-session run. Stop only own PIDs. Use a fresh active `.next` before reported builds; preserve old caches by moving them into ignored `.cache` if recursive deletion is blocked.
- M7 binary backup: ignored `.cache/m7-takeover/tracked.patch` and copied new phone filter in A checkout. Do not commit the bulk screenshot changes without inspection.

---

# Handoff — current state only

> **Rule:** latest checkpoint only (≤ ~60 lines). Move the old checkpoint to the top of `docs/archive/handoff-log.md` before rewriting.

## Session start (owner rule, 2026-11-23)

GitHub is the source of truth. Every session ends with all work pushed. Every new session starts with `git fetch`, then reads open PRs, their CI and this file on the remote. Compare them with the local worktrees before work.

## Checkpoint — 2026-12-01 20:30 (Claude coordinator)

**Owner orders in force:** work unattended, continue after a limit reset; Claude and Codex work in parallel without double work (2026-12-01); one owner per file, GO before each slice; merge only on green, by the coordinator; at most 2 open PRs (one each); no doomed CI runs; Claude subagents Sonnet medium, explicitly; never start Phase 3.

Merged on 2026-12-01: #10, #5, #9 (D117), #11 (M3), #12, #14, #21 (candidates: schema, list, card, history, D146 scope fix), #15, #16 (dead row menu), #17 (M4 Inter), #18 (TASK B, Codex), #20 (M5), #22 (M6). `main` = `34c55bf`.

| Work                                                  | Owner        | Where                                                               | State                                                                                             |
| ----------------------------------------------------- | ------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| M7 vacancies list, D150                               | Claude agent | `D:/recruiting-wt/m7`, `design/m7-list`                             | running                                                                                           |
| M10 settings, profile, auth                           | Claude agent | `D:/recruiting-wt/m10`, `design/m10-settings` (base M5, merge main) | running                                                                                           |
| VAC-01-2 A, `PATCH /vacancies/{id}/fields`, ADR-022   | Codex 1      | `D:/orca/recruiting-app/vacancy-published-fields`                   | integration tests pending. Coordinator regenerates openapi and Postman. Then slice B, separate GO |
| HYDRATION-FIX-1 (conditions, urgency, headers, Clear) | Codex 2      | `D:/orca/recruiting-app/vacancy-hydration-fix`                      | diff read and accepted in structure; needs early import, browser proof and timing numbers         |

## Next (in order)

1. PRs as they get ready: Codex slot (A or hydration), Claude slot (M10, then M7). 2. M8 card, request, positions (after hydration merges), M9 forms, M11 clean-up. 3. Candidate list and card UI (M6 is merged, so it may start; navigation item and Ukrainian copy from STORY-CAND-04-1/2). 4. C2 and later (after Codex releases `server/events`, `server/audit`). 5. VAC-01-2 B.

## Lessons and notes

- A stopped agent can leave the shared lock: check the owner file and the processes, then remove only a dead lock of your own agent. One heavy phase at most 10 minutes. Never kill processes by name (an agent killed every chrome.exe once). Never `git stash` (shared stack).
- Delete `.next` before a build whose result you report: a stale build gave two false failures.
- `pnpm test:api` and dev-ui run only in CI. CI seeds demo candidates. After a bulk candidate load run `VACUUM` (GIN pending list).
- Local sign-in limit: 30 per 15 minutes per IP, reuse one sessions run.
- CI downloads (Supabase images, browser) retry; a red group that never reached a test may be re-run alone.
- Lost presses before hydration: never render a live control of a lazy chunk in the server HTML (`useHydrated` plus a same-size placeholder).
- C4 gate: `docs/security/c1-schema-review.md`. Full D137 archive purge and restore stay open after VAC-01-2 A.
- Vacancy history labels for the UI (from Codex): title «Назва вакансії», positionId «Посада», headcount «Кількість місць», seniority «Рівень», workFormat «Формат роботи», employmentType «Зайнятість», location «Локація», salary «Зарплатна вилка», probationDays «Випробувальний термін, днів».
- Open for the owner: probation `daysLeft` rule and `poolOnly` refusal (ADR-021 errata); physical phone checks; Q-45, Q-52, Q-152. Hosted Cyrillic trigram check before release. Phase 7 demo videos.
- M9: the create footer shows its loading reason for about a second at 1440. The hryvnia sign is not in the Inter subsets.
- Watch: `vacancies:378`, `positions:185`, `dialog.spec:372`, `vacancy-form-screens:224`.

---

# Handoff log — archive (newest first). Read only for old details; current state is in `docs/CLAUDE_HANDOFF.md`.

> Rule: after every green task the orchestrator commits and updates this file. On "стоп" / ~95 % usage: commit current state, update this file, stop.

## Checkpoint — 2026-12-01 02:15 (Claude, unattended night work)

**Owner orders in force:** work alone all night, continue after a limit reset; merge on green CI; at most 2 open PRs; no doomed runs; all subagents Sonnet medium, passed explicitly; Claude owns everything, including the former Codex tasks; never start Phase 3.

Merged: #10 parallel CI, #5 documentation, #9 D117, #11 M3 colours, #12 C1 schema, #14 candidate read API (`main` = `138bc64`). Closed as superseded: #4, #6, #8, #13.

| Work                              | Where                     | State                                                                                                                                                                             |
| --------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M4 Inter and type scale           | `m4`, `design/m4-inter`   | Agent running. Contains the closed #13 (skeletons, dev-ui job in CI). Skeleton widths must come from invisible label text, not font-measured numbers: Linux CI showed 18 failures |
| E2E flake `vacancies-draft-close` | `flakes`, `fix/ci-flakes` | Agent running. Cause unknown. The branch also starts the local stack a second time after a failed start                                                                           |
| `main` history                    |                           | `5fc8701` failed on the Supabase start, `acf20d6` on that flake; not proven to be product defects                                                                                 |

## Next (in order)

1. Finish the flake, PR, merge. 2. M4 PR, merge. 3. M5a, M5b, M6 per `docs/ux/design-migration-plan.md`. 4. In parallel, server only: candidate card and history API (STORY-CAND-04-2). Candidate UI after M6. 5. VAC-01-2, TASK B, C2 and later.

## Lessons and notes

- `pnpm test:api` and dev-ui run only in CI: check that CI data covers new cases before pushing. CI now seeds demo candidates.
- After a bulk candidate load run `VACUUM`: the GIN pending list hides the search indexes (ADR-021).
- C4 gate (position and team-lead trigger, deadlock and isolation tests): `docs/security/c1-schema-review.md`.
- Open for the owner: probation `daysLeft` rule and the `poolOnly` refusal (ADR-021 errata). M9: the create footer shows its loading reason for about a second at 1440. The hryvnia sign is not in the chosen Inter subsets.
- Watch: `vacancies:378`, `vacancies-denial-back:219`, `positions:185`, `dialog.spec:372`.
- D150: one vertical filter (M7). Physical phone checks are the owner's. Q-45, Q-52, Q-152; hosted Cyrillic trigram check before release; Phase 7 demo videos.
- Lock `D:/recruiting-wt/.integration.lock` is a directory; remove only your own. Browser runs need `.env` copied from `D:/recruiting-app`. True merge commits only.

## Checkpoint — 2026-11-30 late (Claude, stopped by the owner)

The owner interrupted a load test and asked for a handoff. Nothing runs: no agents, no lock, local Supabase stopped. Start by asking nothing: read this, check PR state, continue at Next.

**Owner rules in force:** Claude owns everything, including D117 and TASK B, until told otherwise. All subagents Sonnet medium, orchestrator Opus medium, passed explicitly. The owner objects to time spent on CI: no doomed runs, at most 2 open PRs, documentation in one PR, no long local load tests.
**Approvals:** design plan DQ-1..DQ-11 and palette. Merge on green CI: #5, #9, and the content of #4, #6, #8. The CI change (#10) was requested; merged 2026-12-01 as `7304221` on the owner's word («на все так»); the owner also ordered unattended night work, with merges on green CI.

| PR / branch                                  | State                                                                                                                                                                                                                                              |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`                                       | `40d4221` = PR #7 merged; its CI is green                                                                                                                                                                                                          |
| **#10** `ci/faster-pipeline` (worktree `ci`) | Parallel CI + M1 tests + `positions:358` fix (replaces #8). First run: 13 min instead of 56. All five E2E groups, performance, static, tests and secrets green. **Only `api-screens` red:** `test:api` assertion «one own entry and an older page» |
| **#9** `phase-2-d117` (worktree `d117`)      | D117 with review and QA fixes; draft; head `6b57a65`. Old-format CI was still running at stop                                                                                                                                                      |
| **#5** `docs/design-audit`                   | All documentation: D134–D149, design audit, plan, v2 errata, Sonnet medium config (replaces #4, #6). Last run was cancelled on purpose, not failed                                                                                                 |
| `design/m3-colour-tokens` (worktree `m3`)    | M3, stacked on D117, no PR. Unit, lint, types only; no build, E2E, axe or visual check yet                                                                                                                                                         |
| `phase-2-candidates` (worktree `c1`)         | Pushed. Uncommitted review fixes equal `origin/wip/c1-fixes` (tree hash compared)                                                                                                                                                                  |

## Next (in order)

1. **#10:** likely cause, not proven: the API suite relied on audit entries left by earlier E2E; in its own database the second page is missing. Make the API test create its own history; do not restore the ordering. Then green, the owner's word, merge.
2. **#5:** merge main; the short documentation path applies only after #10. Merge on green.
3. **Unit flake on D117 (blocks #9):** `content-availability.test.ts` and `content-initialization.test.ts` failed in 3 full unit runs on a loaded machine and passed alone. Cause unknown; a suspicion is cold lazy imports against the 1 s `waitFor`. Read the failing assertion first.
4. **#9:** merge main (new CI), mark ready, green, merge. 14 failures of the wide local E2E run have no baseline: CI decides.
5. **M3:** build, size, E2E of shared screens, axe, before/after views. Findings to carry: menu highlight and disabled literal (M5), `destructive-hover` (M5a), urgent background (M7), alias removal (M11).
6. M4 and later: `docs/ux/design-migration-plan.md`. Then C1 fixes with a fresh agent, VAC-01-2, TASK B, C2–C10, V4. Never start Phase 3 automatically.

## Open and unproven

- Watch list: `vacancies:378`, `vacancies-draft-close:268`, `vacancies-denial-back:219`, `positions:185`. New `positions:358` passed 118 of 120 locally; the two failures were not reproduced.
- Editor race (PR #7) is ProseMirror behaviour: loss of text on a blocked page is unlikely, not excluded.
- Plan correction: the contrast test is `tests/unit/vacancies/urgent-contrast.test.ts`.
- D150: one vertical filter (M7). Physical phone checks are the owner's.
- Baseline: 107 PNGs committed; the other captures were only in a temporary folder.
- Codex could not be told that D117 moved (no active run). Its worktree is untouched; do not run D117 there.
- Q-45, Q-52, Q-152; Cyrillic trigram on hosted Supabase before release; Phase 7 demo-video reminder.

## Run notes

- `corepack pnpm ...`; leases per worktree via `scripts/ai-edit-lease.mjs` (all of today's are released).
- Lock `D:/recruiting-wt/.integration.lock` is a directory; remove only your own. Worktrees need `.env` copied from `D:/recruiting-app` for browser runs; delete it afterwards.
- Start the local stack with `docker start` of the `supabase_*_hris-recruiting` containers; no migration or reseed.
- The gitleaks allowlist pins SHAs: true merge commits only.

## Checkpoint — 2026-11-30 (Claude)

- **`main`:** PR #1 (vacancy block), #2 (CI privacy, Codex) and #3 (test stability, Codex) are merged; #3 is `7d3904b`. Check the `main` CI result on GitHub. Merge only with true merge commits: `.gitleaksignore` pins SHAs.
- **Ownership, confirmed by the owner 2026-11-30:**
  - **Codex:** D117 (rich-text fields in the vacancy create and draft forms), worktree `D:/orca/recruiting-app/d117-codex`, backup `origin/wip/d117-codex`. Remaining gates are in its checkpoint document. Then TASK B (numeric performance summary in CI).
  - **Claude:** candidates C1, worktree `D:/recruiting-wt/c1`, branch `phase-2-candidates`. ADR-021 is security APPROVED; migration `0017`, folding and seeds are committed; code and security review findings are being fixed.
- **`D:/recruiting-app`** (branch `phase-2`) holds an obsolete D117 attempt, backup `origin/wip/phase2-next`. Do not continue it.
- **Owner decisions:** D134–D149 (this PR). D149 allows 185 kB for the vacancy create and draft forms only.

- **Design audit (2026-11-30, owner request, docs only):** branch `docs/design-audit`, stacked on PR #4. Results: `docs/ux/design-audit.md`, `docs/ux/design-migration-plan.md`. Owner ruling: v2 governs the look, current decisions govern behaviour. Owner accepted DQ-1..DQ-11 (2026-11-30). M2 errata: `docs/ux/design-v2-errata.md`. No M3 code before D117 merges and the owner sees the palette.
- **CI flakes:** editor race fixed by PR #7 (merged). `positions.spec.ts:358` fixed in PR #8 (old test bounced back 20/20 after 3 s; new 118/120, two failures not reproduced). Watch: `vacancies:378`, `vacancies-draft-close:268`, `vacancies-denial-back:219`, `positions:185`.
- **Owner, 2026-11-30:** Claude owns D117 and TASK B until further notice; palette approved; merging #8, #4, #6, #5 and #9 is approved, each only with green CI. D117: PR #9, worktree `D:/recruiting-wt/d117`; 14 wide-run E2E failures there have no baseline yet, CI decides.
- **Agents (owner, 2026-11-30):** every subagent runs Sonnet at medium effort, the orchestrator Opus at medium. Agent files and CLAUDE.md §12 (D128) still need a config PR.

## Next (in order)

0. PR #7 CI, M1 tests, D117 (Codex), then M3.

1. C1: finish review fixes, then repositories, scope predicates, `GET /candidates`, `POST /candidates/search`, card and history API, list and card UI, QA, PR.
2. D117 PR from Codex.
3. VAC-01-2: apply the ADR-018/012 and SEC-CORE-07 errata from `docs/security/review-d137-history-values.md` first.
4. Candidates C2–C10, then V4. ROLE-07-1 stays queued. Never advance to Phase 3 automatically.
5. Open questions that do not block C1: Q-45, Q-52, Q-152. Before release, check Cyrillic trigram search on hosted Supabase.
6. Owner physical-phone checks remain open. Keep the Phase 7 demo-video reminder.

## Run notes

- `corepack pnpm ...`; each worktree has its own edit lease (`scripts/ai-edit-lease.mjs`).
- Heavy-test lock `D:/recruiting-wt/.integration.lock` is a directory (`mkdir`), shared with Codex; remove only a lock you created.
- Limits: 30 vacancy writes per user per minute, 30 sign-ins per IP per 15 minutes. Never delete rate-limit rows. The shared dev DB must not be migrated or reseeded without coordination.
- Merging another PR needs the owner's word. Audit exemption expires 2026-12-18.

## Checkpoint — 2026-11-24 20:25 (Claude, paused for computer shutdown)

- **PR #1 (`phase-2` → `main`) is NOT merged.** Pushed head before this note: `15877e2`. Its CI failed only on a test-side toast match in `vacancies-denial-back.spec.ts:598` and a one-off `ECONNRESET`; both fixed locally. Merge only with a **true merge commit** (`gh pr merge 1 --merge`): `.gitleaksignore` pins SHAs.
- **Unpushed work is on `origin/wip/content-ui-2026-11-23`** (latest WIP commit pushed at this checkpoint). Restore from it if `D:\recruiting-app` differs. Do not merge that branch.
- **In the WIP tree, verified by unit tests, browser check partly pending:**
  - Refused-write copy: a write 404 re-reads the card; readable → existing «Недостатньо прав для цієї дії.»; unreadable → old purge and reload. New `lib/vacancy-write-refusal.ts`; changed `lib/vacancy-{urgency-change,status-change,team,draft-close,edit-submit}.ts`. E2E updated in `vacancies-denial-back`, `vacancies-draft-close`, `vacancies-edit` (passed desktop and mobile).
  - Claim race on the card: `attemptTeamWrite` awaits the re-read for `taken`; `vacancy-detail-view.tsx` skips the list move once `denialReloadStarted`. **Not yet browser-verified:** run `vacancy-assignment.spec.ts:179` with `--repeat-each=10`.
  - `tests/e2e/screens.ts`: one GET-only `ECONNRESET` retry.
  - Possible unit flake: `status-actions.test.ts` «OPEN: one outline button…» and `status-row-menu.test.ts` «Admin on OPEN» timed out once under parallel load; run the unit suite 3 times and make the lazy wait deterministic if it repeats.
  - Analyst output, uncommitted: VAC-01-2 stories in `docs/stories/phase-2.md`, Q-196..Q-199 in `docs/OPEN_QUESTIONS.md`, candidate stories with QC-1..QC-16 in `docs/stories/phase-2-candidates.md`. Owner answers pending.
- **Codex** owns CI log/session-token redaction (CI-LOG-01) in worktree `D:/orca/recruiting-app/larvacean`, as a separate PR after PR #1 merges. Send Codex the merge SHA. Expect conflicts with Codex in `tests/e2e/screens.ts`, `playwright.config.ts` and `ci.yml`.

## Checkpoint — 2026-11-24 (Claude, vacancy content batch committed)

- **State:** the whole vacancy content batch is committed on `phase-2` and pushed. Check PR #1 (`phase-2` → `main`) on GitHub: if hosted CI on the latest head is green and the PR is not merged yet, merge it with a **true merge commit** (`gh pr merge 1 --merge`), never squash or rebase, because `.gitleaksignore` pins commit SHAs. Then confirm CI on `main` and delete `origin/wip/content-ui-2026-11-23`.
- **What the batch contains:** see the top section of `docs/PROGRESS.md` ("Vacancy content batch closure").
- **Owner decisions:** full page reload on confirmed loss of read; no deferral of UI findings; every session ends on GitHub; Claude merges PR #1 after green CI.
- **Verification done locally:** focused unit suites, a full browser pass of every touched screen on desktop and mobile, the final recapture, all routes under 180 kB (`/vacancies/new` 179.33 kB, almost no margin). Known local-only failures and flaky tests are listed in PROGRESS "Gaps".

## Checkpoint — 2026-11-23 21:45 (Claude, paused by owner)

- **Not merged.** PR #1 (`phase-2` → `main`) is open. Last full CI on `4e0dbe7` is red (run `45153135565`, 4 E2E failures; causes below). The owner wants CI green, then a merge by Claude. Use a true merge commit only: `.gitleaksignore` pins commit SHAs, so squash or rebase turns the secret scan red.
- **All unfinished work is on `origin/wip/content-ui-2026-11-23`.** It is also uncommitted in `D:\recruiting-app`. If the local tree is missing or differs, restore from that branch. Do not merge it as is: it is unverified and has a WIP commit message.
- **Owner decisions today:** fix every UI finding before merge, with no Phase 7 deferral; on confirmed loss of read access, do a full page reload; end every session on GitHub.

### In the WIP tree

| Area                                                                                                                                                                        | State                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Content UI: 720 px form, one-row toolbar, shared typography, borders, link contrast, save feedback, Clear rules, edit link in heading row, shared form footer, touch reason | Done, units green; browser checks written, not all run                                                    |
| Denial: synchronous purge, one `location.replace`, per-URL+key hashed marker, session throttle, `#main` handling, MFA redirect                                              | Security passed this part; denial E2E 15/15 desktop, 12 + 3 skips mobile on the build before the hook fix |
| Bundle                                                                                                                                                                      | All 21 routes pass; largest `/vacancies/new` 179.95 kB of 180. Almost no margin                           |
| E2E fixes: 401 body capture, 429 write reduction, urgency badge selector                                                                                                    | Written; full CI not run                                                                                  |
| New specs: `vacancy-content-ui`, `vacancies-denial-back`, `vacancy-content-nav`, `ui-label`                                                                                 | `vacancy-content-nav` never run                                                                           |
| Screenshots                                                                                                                                                                 | **Not recaptured.** Committed PNGs show the old UI                                                        |

### Open blocker (start here)

`CONTENT-MOBILE-STUCK-2` in `components/vacancies/use-vacancy-content-access.ts` was **stopped mid-edit**.

- Bug: a client navigation from card to editor can hang on the skeleton, because `isFetchedAfterMount` stays false after hydration lowers `dataUpdateCount`.
- Security blockers on the first fix: B1, the gate must use only `gate.fresh`, because hydration and `setQueryData` raise the counters. B2, `gate.fresh` must reset to false after a failed read.
- Intended watcher: on `updated` events for the current query object, `error` → false, non-manual `success` → true, otherwise unchanged.
- Must also hold: a navigation that starts no GET must still trigger a real read and reach `readable`.
- Required tests: no-data query hydrated during a GET; `setQueryData` during a GET; failed GET then hydration; good GET, failed re-read, hydration; late success from a removed query; the three navigation tests.
- This was the **second automatic repair**. If it fails, stop and bring options to the owner.

## Checkpoint — 2026-11-23 (Claude, vacancy content batch)

- **Branch/PR:** `phase-2` → `main`, PR #1. The owner told Claude to bring CI to green and merge this batch. Check PR state on GitHub: this file cannot record the final merge commit.
- **Merge method:** true merge commit only. `.gitleaksignore` pins commit SHAs, so squash or rebase turns the secret scan red on `main`.
- **Committed:** AI harness (`a906ac4`), content read/edit UI (`6a95add`), Next 15.5.29 security update (`f832a49`), two reviewed secret-scan false positives (`2bb351d`), cache and load-failure fixes (`76f8781`, `7c33814`).
- **Fixes after blast-radius review:** a failed status, urgency or publish write no longer strands the first content read; content responses no longer enter the detail cache; a successful publish refreshes content; denial clears the whole `['vacancy', id]` cache prefix; recruiter SQL correlation is qualified; content edit load failures are logged without PII.
- **Review:** code-reviewer APPROVED `2bb351d..7c33814`, no blocking findings. Non-blocking stale-read items are in the PROGRESS Phase 7 debt list.
- **CI note:** perf P95 `real profile write` failed once at 120.75/120 ms and passed on rerun of the same commit. It is a known slow-runner flake. Budget unchanged.

## Checkpoint — 2026-11-21 (Codex, CONTENT-E2E-MFA/RUNTIME)

- Branch `phase-2`, HEAD/pushed baseline `b0e7c3e` unchanged. Hosted CI 44474819422 covers committed PATCH/audit labels only; later GET/editor/harness work remains local. No commit/push/merge/deploy; owner merges.
- Latest tests-only slice: `tests/e2e/vacancy-content-mfa.spec.ts` and `vacancy-content-runtime.spec.ts`, six new scenarios. Desktop6/6 and mobile6/6 PASS, typecheck/focused lint/format/diff-check PASS. Two High QA workers independently cross-reviewed as security; both PASS. No browser assertion repairs. Detailed limits/evidence: `docs/qa-phase-2-content-browser.md` latest follow-up.
- MFA: isolated real local actors, Admin plus Head Recruiter/assigned Recruiter/owning TL at aal1 retain lower grants; foreign/private404, then pure-Admin401 MFA_REQUIRED/redirect/immutability/no replay. No actual TOTP step-up in these new cases; existing provider/MFA evidence remains separate.
- Runtime: actual Tiptap chunk failure and each-field retry keep Save gated until both ready; delayed real GET is canceled across actor change; committed PATCH response cannot adopt old version+1 after HR remount/newer canonical version+2. Same document identity and immediate post-release assertions exclude reload/fresh-read masking. Chunk discovery depends on current build signature.
- Initial runtime-only run failed fixture setup because Docker/local Supabase were off; restarted existing services without installs/schema/seed changes, then both successful browser runs reused existing build/sessions. Final DB check: live content fixtures0, active/linked MFA actors0, remaining fixture Auth actors0. Inactive audit-referenced app identities retained.
- Total content scenarios28. Earlier session1, status3, unassignment2 and original editor16 retain desktop/mobile passing evidence; do not repeat passing full suites. Existing shared auth/MFA/profile/draft regression desktop81+setup11/mobile80+one existing skip remains attributed to prior checkpoint.
- All previous READ/F10-A/ACCESS/STATE/F10-B/PAGE/CARD code/security reviews and terminal fix evidence retained. Prior checkpoint archived. Tiptap3.34.0, Next15.5.28 pinned. D133 OPEN/ON_HOLD only; FILLED needs existing reopen, CANCELLED immutable.
- BUG-CONTENT-SESSION-01 locally fixed/reviewed: dirty guard layout teardown releases history guard before terminal refresh; 28/28 form units and actual login redirect browser PASS. Shared guard unchanged.
- Existing fresh-build/bundle evidence remains valid (no product edits this slice): content/edit164.35, card165.27, draft179.85, create179.64 kB gz. Runtime/Lighthouse still pending; card extra post-mount GET is perf follow-up.
- Owner explicitly authorized recovery of stale lease `codex-content-mfa-20261121`; new session lease `codex-content-resume-20261121b` used. Shared checkout/integration locks released after checkpoint. No whole-feature publishing approval claimed.

## Checkpoint — 2026-11-21 (Codex, CONTENT-E2E-SESSION with agents)

- Branch `phase-2`, HEAD/pushed baseline `b0e7c3e` unchanged. Prior hosted CI 44474819422 passed for the committed PATCH/audit-label slice only; all later GET/editor and harness work remains local. No commit/push/merge/deploy this session; owner merges.
- Latest tests-only slice: `tests/e2e/vacancy-content-session.spec.ts`, paired same-session refresh preservation versus real same-actor/new-session editor remount, Clear/Undo/cache/buffer reset and canonical GET without document reload. Desktop1/1 and mobile1/1 PASS, lint/format/tsc and security PASS; one test-only streaming-wait repair. Two reused agents, existing build/sessions, no production change. Framework global adapter is pinned Next15.5.28; fixture-only title commit marker guards cleanup. Total content scenarios22; evidence `docs/qa-phase-2-content-browser.md` session follow-up.
- Latest tests-only slice with two reused agents: `tests/e2e/vacancy-content-status.spec.ts`, real HOLD stale/confirmed reload/deliberate save, real CANCEL locked/readable buffer/no replay, fixture-only FILLED background gate/discard guard. Explicit browser GET/codes/server immutability/no reopen. Desktop3/3, mobile3/3 PASS without repair; focused lint/format/tsc PASS, security PASS. Existing build/sessions reused; total content scenarios21. Evidence `docs/qa-phase-2-content-browser.md` status follow-up.
- New small tests-only slice: two real-API recruiter-removal cases, desktop2/2 + setup11 PASS and mobile2/2 PASS; explicit browser GET200/canEditContent:false or GET404 after denied PATCH, retained disabled text versus full removal, no replay/persistence. TypeScript/lint/format PASS; focused security PASS after browser-GET coverage finding fixed. Existing verified build reused; no full checks repeated. Total content scenarios now18; evidence `docs/qa-phase-2-content-browser.md` follow-up.
- Earlier local READ/F10-A/ACCESS/STATE/F10-B/PAGE/CARD slices retain their individual APPROVED/security PASS evidence (see reports and archived 2026-11-19 handoff). Do not reinstall dependencies or duplicate completed checks. Fifteen Tiptap packages pinned 3.34.0. D133 remains OPEN/ON_HOLD only; FILLED requires existing reopen, CANCELLED immutable.
- CONTENT-E2E added `tests/e2e/vacancy-content-edit.spec.ts` and `support/vacancy-content.ts`: 16 real-Tiptap scenarios; real persistence/stale/roles, safe paste/link and WCAG, NULL/empty/Clear/undo, keyboard/IME/discard, denial cleanup, actor switch, closed states and owning TL on ON_HOLD. Fixtures clean up by exact ID/title, never mutable description.
- Fresh fixed build: desktop 16/16 PASS. Mobile 15 PASS, then keyboard case PASS after test-only Ctrl/Meta+End/collapsed-selection correction; corrected case also PASS desktop. All 16 scenarios verified both viewports. Details and remaining gaps: `docs/qa-phase-2-content-browser.md`.
- BUG-CONTENT-SESSION-01 fixed: dirty editor teardown's history.back cancelled router.refresh's login redirect. ContentEditor captures existing guardRef and releases in layout cleanup before passive teardown; shared guard unchanged. Three regressions failed before (back called once); 28/28 form units PASS after (engineer). Actual PATCH401 login destination PASS both viewports. Code APPROVED `docs/review-phase-2-content-terminal.md`; integrated security/focused fix PASS `docs/security/content-integrated-browser-review.md`.
- Shared auth/mfa/profile/draft edit/access regression: desktop 81 + 11 session setup PASS; mobile 80 PASS/one existing desktop-only skip. `captures` cases intentionally excluded for D125; no PNGs regenerated. Earlier CARD evidence: vacancies desktop63/mobile44, share/assignment/status desktop37/mobile35 PASS; not repeated for editor-only fix.
- Fresh build/typecheck/focused lint/format/diff-check PASS. Typecheck/build/Playwright require elevation for existing native cache/browser access, not a reinstall. perf:size all routes PASS: content/edit164.35, card165.27, draft edit179.85, create179.64 kB gz. Runtime/Lighthouse performance not rerun. Card's extra post-mount GET remains V-block perf follow-up.
- Existing harness changes preserved without publishing. Shared edit lease and integration lock released after checkpoint; acquire your own before edits/heavy runs. Source-level reviews do not approve whole-feature publishing.

## Next (in order)

1. Finish remaining consolidated browser gates: mixed-role MFA and delayed completions/chunk failures; see ADR-020 and QA checkpoint. Terminal, actor-switch, same-user/new-session, real recruiter-removal and status-during-edit cases are done; do not duplicate passing full suites.
2. V-block UX/new-state screenshots (D125), runtime/bundle perf and final independent feature QA before publish; update PR description for actual feature batch, then authorized commit/push/hosted CI. No automatic owner merge.
3. D117 create/draft adoption is explicit following work. Phase 2/V4/candidates/files/dedup/talent pool/dashboard/custom roles remain unfinished; never advance automatically to Phase 3.
4. Owner physical-phone keyboard/selection/sticky-footer/toast checks remain open. 200% zoom is a viewport surrogate. Retain D126 deferred nits and Phase 7 demo-video reminder.

## Run notes

- `corepack pnpm ...`; Vitest from PowerShell. One checkout edit lease via `scripts/ai-edit-lease.mjs`; latest session owner was `codex-content-session-20261121`.
- Shared heavy-test lock `D:/recruiting-wt/.integration.lock`: acquire exclusively; never overlap build/integration/Playwright. Desktop then mobile sequentially. Initial sessions dependency once, repeats `--no-deps`.
- Never print `.env`/full Supabase status, delete rate-limit rows or reinstall approved dependencies without cause. Existing audit exemption expires 2026-12-18.

## Checkpoint — 2026-11-21 (Codex, CONTENT-E2E-STATUS with agents)

- Branch `phase-2`, HEAD/pushed baseline `b0e7c3e` unchanged. Prior hosted CI 44474819422 passed for the committed PATCH/audit-label slice only; all later GET/editor and harness work remains local. No commit/push/merge/deploy this session; owner merges.
- Latest tests-only slice with two reused agents: `tests/e2e/vacancy-content-status.spec.ts`, real HOLD stale/confirmed reload/deliberate save, real CANCEL locked/readable buffer/no replay, fixture-only FILLED background gate/discard guard. Explicit browser GET/codes/server immutability/no reopen. Desktop3/3, mobile3/3 PASS without repair; focused lint/format/tsc PASS, security PASS. Existing build/sessions reused; total content scenarios21. Evidence `docs/qa-phase-2-content-browser.md` status follow-up.
- New small tests-only slice: two real-API recruiter-removal cases, desktop2/2 + setup11 PASS and mobile2/2 PASS; explicit browser GET200/canEditContent:false or GET404 after denied PATCH, retained disabled text versus full removal, no replay/persistence. TypeScript/lint/format PASS; focused security PASS after browser-GET coverage finding fixed. Existing verified build reused; no full checks repeated. Total content scenarios now18; evidence `docs/qa-phase-2-content-browser.md` follow-up.
- Earlier local READ/F10-A/ACCESS/STATE/F10-B/PAGE/CARD slices retain their individual APPROVED/security PASS evidence (see reports and archived 2026-11-19 handoff). Do not reinstall dependencies or duplicate completed checks. Fifteen Tiptap packages pinned 3.34.0. D133 remains OPEN/ON_HOLD only; FILLED requires existing reopen, CANCELLED immutable.
- CONTENT-E2E added `tests/e2e/vacancy-content-edit.spec.ts` and `support/vacancy-content.ts`: 16 real-Tiptap scenarios; real persistence/stale/roles, safe paste/link and WCAG, NULL/empty/Clear/undo, keyboard/IME/discard, denial cleanup, actor switch, closed states and owning TL on ON_HOLD. Fixtures clean up by exact ID/title, never mutable description.
- Fresh fixed build: desktop 16/16 PASS. Mobile 15 PASS, then keyboard case PASS after test-only Ctrl/Meta+End/collapsed-selection correction; corrected case also PASS desktop. All 16 scenarios verified both viewports. Details and remaining gaps: `docs/qa-phase-2-content-browser.md`.
- BUG-CONTENT-SESSION-01 fixed: dirty editor teardown's history.back cancelled router.refresh's login redirect. ContentEditor captures existing guardRef and releases in layout cleanup before passive teardown; shared guard unchanged. Three regressions failed before (back called once); 28/28 form units PASS after (engineer). Actual PATCH401 login destination PASS both viewports. Code APPROVED `docs/review-phase-2-content-terminal.md`; integrated security/focused fix PASS `docs/security/content-integrated-browser-review.md`.
- Shared auth/mfa/profile/draft edit/access regression: desktop 81 + 11 session setup PASS; mobile 80 PASS/one existing desktop-only skip. `captures` cases intentionally excluded for D125; no PNGs regenerated. Earlier CARD evidence: vacancies desktop63/mobile44, share/assignment/status desktop37/mobile35 PASS; not repeated for editor-only fix.
- Fresh build/typecheck/focused lint/format/diff-check PASS. Typecheck/build/Playwright require elevation for existing native cache/browser access, not a reinstall. perf:size all routes PASS: content/edit164.35, card165.27, draft edit179.85, create179.64 kB gz. Runtime/Lighthouse performance not rerun. Card's extra post-mount GET remains V-block perf follow-up.
- Existing harness changes preserved without publishing. Shared edit lease and integration lock released after checkpoint; acquire your own before edits/heavy runs. Source-level reviews do not approve whole-feature publishing.

## Next (in order)

1. Finish remaining consolidated browser gates: mixed-role MFA/same-user new-session and delayed completions/chunk failures; see ADR-020 and QA checkpoint. Terminal, actor-switch, real recruiter-removal and status-during-edit cases are done; do not duplicate passing full suites.
2. V-block UX/new-state screenshots (D125), runtime/bundle perf and final independent feature QA before publish; update PR description for actual feature batch, then authorized commit/push/hosted CI. No automatic owner merge.
3. D117 create/draft adoption is explicit following work. Phase 2/V4/candidates/files/dedup/talent pool/dashboard/custom roles remain unfinished; never advance automatically to Phase 3.
4. Owner physical-phone keyboard/selection/sticky-footer/toast checks remain open. 200% zoom is a viewport surrogate. Retain D126 deferred nits and Phase 7 demo-video reminder.

## Run notes

- `corepack pnpm ...`; Vitest from PowerShell. One checkout edit lease via `scripts/ai-edit-lease.mjs`; latest session owner was `codex-content-status-20261121`.
- Shared heavy-test lock `D:/recruiting-wt/.integration.lock`: acquire exclusively; never overlap build/integration/Playwright. Desktop then mobile sequentially. Initial sessions dependency once, repeats `--no-deps`.
- Never print `.env`/full Supabase status, delete rate-limit rows or reinstall approved dependencies without cause. Existing audit exemption expires 2026-12-18.

## Checkpoint — 2026-11-21 (Codex, CONTENT-E2E-UNASSIGN small follow-up)

- Branch `phase-2`, HEAD/pushed baseline `b0e7c3e` unchanged. Prior hosted CI 44474819422 passed for the committed PATCH/audit-label slice only; all later GET/editor and harness work remains local. No commit/push/merge/deploy this session; owner merges.
- New small tests-only slice: two real-API recruiter-removal cases, desktop2/2 + setup11 PASS and mobile2/2 PASS; explicit browser GET200/canEditContent:false or GET404 after denied PATCH, retained disabled text versus full removal, no replay/persistence. TypeScript/lint/format PASS; focused security PASS after browser-GET coverage finding fixed. Existing verified build reused; no full checks repeated. Total content scenarios now18; evidence `docs/qa-phase-2-content-browser.md` follow-up.
- Earlier local READ/F10-A/ACCESS/STATE/F10-B/PAGE/CARD slices retain their individual APPROVED/security PASS evidence (see reports and archived 2026-11-19 handoff). Do not reinstall dependencies or duplicate completed checks. Fifteen Tiptap packages pinned 3.34.0. D133 remains OPEN/ON_HOLD only; FILLED requires existing reopen, CANCELLED immutable.
- CONTENT-E2E added `tests/e2e/vacancy-content-edit.spec.ts` and `support/vacancy-content.ts`: 16 real-Tiptap scenarios; real persistence/stale/roles, safe paste/link and WCAG, NULL/empty/Clear/undo, keyboard/IME/discard, denial cleanup, actor switch, closed states and owning TL on ON_HOLD. Fixtures clean up by exact ID/title, never mutable description.
- Fresh fixed build: desktop 16/16 PASS. Mobile 15 PASS, then keyboard case PASS after test-only Ctrl/Meta+End/collapsed-selection correction; corrected case also PASS desktop. All 16 scenarios verified both viewports. Details and remaining gaps: `docs/qa-phase-2-content-browser.md`.
- BUG-CONTENT-SESSION-01 fixed: dirty editor teardown's history.back cancelled router.refresh's login redirect. ContentEditor captures existing guardRef and releases in layout cleanup before passive teardown; shared guard unchanged. Three regressions failed before (back called once); 28/28 form units PASS after (engineer). Actual PATCH401 login destination PASS both viewports. Code APPROVED `docs/review-phase-2-content-terminal.md`; integrated security/focused fix PASS `docs/security/content-integrated-browser-review.md`.
- Shared auth/mfa/profile/draft edit/access regression: desktop 81 + 11 session setup PASS; mobile 80 PASS/one existing desktop-only skip. `captures` cases intentionally excluded for D125; no PNGs regenerated. Earlier CARD evidence: vacancies desktop63/mobile44, share/assignment/status desktop37/mobile35 PASS; not repeated for editor-only fix.
- Fresh build/typecheck/focused lint/format/diff-check PASS. Typecheck/build/Playwright require elevation for existing native cache/browser access, not a reinstall. perf:size all routes PASS: content/edit164.35, card165.27, draft edit179.85, create179.64 kB gz. Runtime/Lighthouse performance not rerun. Card's extra post-mount GET remains V-block perf follow-up.
- Existing harness changes preserved without publishing. Shared edit lease and integration lock released after checkpoint; acquire your own before edits/heavy runs. Source-level reviews do not approve whole-feature publishing.

## Next (in order)

1. Finish remaining consolidated browser gates: mixed-role MFA/same-user new-session, delayed completions/chunk failures and status changes during editing; see ADR-020 and QA checkpoint. Terminal, actor-switch and real recruiter-removal cases are done; do not duplicate passing full suites.
2. V-block UX/new-state screenshots (D125), runtime/bundle perf and final independent feature QA before publish; update PR description for actual feature batch, then authorized commit/push/hosted CI. No automatic owner merge.
3. D117 create/draft adoption is explicit following work. Phase 2/V4/candidates/files/dedup/talent pool/dashboard/custom roles remain unfinished; never advance automatically to Phase 3.
4. Owner physical-phone keyboard/selection/sticky-footer/toast checks remain open. 200% zoom is a viewport surrogate. Retain D126 deferred nits and Phase 7 demo-video reminder.

## Run notes

- `corepack pnpm ...`; Vitest from PowerShell. One checkout edit lease via `scripts/ai-edit-lease.mjs`; latest session owner was `codex-content-unassign-20261121`.
- Shared heavy-test lock `D:/recruiting-wt/.integration.lock`: acquire exclusively; never overlap build/integration/Playwright. Desktop then mobile sequentially. Initial sessions dependency once, repeats `--no-deps`.
- Never print `.env`/full Supabase status, delete rate-limit rows or reinstall approved dependencies without cause. Existing audit exemption expires 2026-12-18.

## Checkpoint — 2026-11-21 (Codex, CONTENT-E2E + session teardown fix)

- Branch `phase-2`, HEAD/pushed baseline `b0e7c3e` unchanged. Prior hosted CI 44474819422 passed for the committed PATCH/audit-label slice only; all later GET/editor and harness work remains local. No commit/push/merge/deploy this session; owner merges.
- Earlier local READ/F10-A/ACCESS/STATE/F10-B/PAGE/CARD slices retain their individual APPROVED/security PASS evidence (see reports and archived 2026-11-19 handoff). Do not reinstall dependencies or duplicate completed checks. Fifteen Tiptap packages pinned 3.34.0. D133 remains OPEN/ON_HOLD only; FILLED requires existing reopen, CANCELLED immutable.
- CONTENT-E2E added `tests/e2e/vacancy-content-edit.spec.ts` and `support/vacancy-content.ts`: 16 real-Tiptap scenarios; real persistence/stale/roles, safe paste/link and WCAG, NULL/empty/Clear/undo, keyboard/IME/discard, denial cleanup, actor switch, closed states and owning TL on ON_HOLD. Fixtures clean up by exact ID/title, never mutable description.
- Fresh fixed build: desktop 16/16 PASS. Mobile 15 PASS, then keyboard case PASS after test-only Ctrl/Meta+End/collapsed-selection correction; corrected case also PASS desktop. All 16 scenarios verified both viewports. Details and remaining gaps: `docs/qa-phase-2-content-browser.md`.
- BUG-CONTENT-SESSION-01 fixed: dirty editor teardown's history.back cancelled router.refresh's login redirect. ContentEditor captures existing guardRef and releases in layout cleanup before passive teardown; shared guard unchanged. Three regressions failed before (back called once); 28/28 form units PASS after (engineer). Actual PATCH401 login destination PASS both viewports. Code APPROVED `docs/review-phase-2-content-terminal.md`; integrated security/focused fix PASS `docs/security/content-integrated-browser-review.md`.
- Shared auth/mfa/profile/draft edit/access regression: desktop 81 + 11 session setup PASS; mobile 80 PASS/one existing desktop-only skip. `captures` cases intentionally excluded for D125; no PNGs regenerated. Earlier CARD evidence: vacancies desktop63/mobile44, share/assignment/status desktop37/mobile35 PASS; not repeated for editor-only fix.
- Fresh build/typecheck/focused lint/format/diff-check PASS. Typecheck/build/Playwright require elevation for existing native cache/browser access, not a reinstall. perf:size all routes PASS: content/edit164.35, card165.27, draft edit179.85, create179.64 kB gz. Runtime/Lighthouse performance not rerun. Card's extra post-mount GET remains V-block perf follow-up.
- Existing harness changes preserved without publishing. Shared edit lease and integration lock released after checkpoint; acquire your own before edits/heavy runs. Source-level reviews do not approve whole-feature publishing.

## Next (in order)

1. Finish remaining consolidated browser gates: mixed-role MFA/same-user new-session, delayed completions/chunk failures, assignment/status changes during editing; see ADR-020 and QA checkpoint. Current terminal and actor-switch cases are done; do not duplicate passing full suites.
2. V-block UX/new-state screenshots (D125), runtime/bundle perf and final independent feature QA before publish; update PR description for actual feature batch, then authorized commit/push/hosted CI. No automatic owner merge.
3. D117 create/draft adoption is explicit following work. Phase 2/V4/candidates/files/dedup/talent pool/dashboard/custom roles remain unfinished; never advance automatically to Phase 3.
4. Owner physical-phone keyboard/selection/sticky-footer/toast checks remain open. 200% zoom is a viewport surrogate. Retain D126 deferred nits and Phase 7 demo-video reminder.

## Run notes

- `corepack pnpm ...`; Vitest from PowerShell. One checkout edit lease via `scripts/ai-edit-lease.mjs`; current session owner was `codex-content-e2e-20261121`.
- Shared heavy-test lock `D:/recruiting-wt/.integration.lock`: acquire exclusively; never overlap build/integration/Playwright. Desktop then mobile sequentially. Initial sessions dependency once, repeats `--no-deps`.
- Never print `.env`/full Supabase status, delete rate-limit rows or reinstall approved dependencies without cause. Existing audit exemption expires 2026-12-18.

## Checkpoint — 2026-11-19 (Codex, content editor in progress)

- `phase-2` HEAD/pushed `b0e7c3e`; PR #1 OPEN/CLEAN at verification. **CI 44474819422 fully SUCCESS**: all tests, performance, E2E, screenshots, Newman and secrets. The previous watchers exited. This verifies the committed content PATCH/audit-label fix, not later local changes.
- Owner D133/Q-195: published content editable only on OPEN/ON_HOLD; FILLED must reopen first, CANCELLED remains immutable. ADR-018 records the narrow permission union and fresh actor/vacancy/assignment authorization under ordered locks.
- Committed PATCH: code APPROVED/security/QA PASS in the content reports; narrow permission union, fresh locked authorization and metadata-only history. Draft PATCH unchanged. Earlier label failure fixed with 3 failing-before assertions and 9/9 passing afterwards.
- Local ADR-019 GET/query/loader (153 production lines): coherent scoped document/version/status/assignment snapshot, advisory edit flag and no writes/throttle. Units 145 passed; read plus write/race integration 58 passed; 12 new GET Postman cases. F10-A viewer/adapter (181 lines), 14 Tiptap packages pinned 3.34.0 and 17 units passed. Combined code APPROVED (`docs/review-phase-2-content-read-f10.md`), security PASS (`docs/security/content-read-f10-review.md`); dependency audit passed. Independent feature/browser QA remains.
- ADR-020/content-edit wireframe are security/UX-contract approved. Planned route `/vacancies/[vacancyId]/content/edit`; full-card viewer only, preview/list stay small. Contract approval is not a runtime UI approval.
- CONTENT-ACCESS complete locally: 238 lines, 18 React/provider tests, typecheck/lint/format passed; code APPROVED and security PASS. Whole-feature browser gates remain. CONTENT-STATE complete locally: 39 tests/3 files; code APPROVED (`docs/review-phase-2-content-state.md`), security PASS (`docs/security/content-state-review.md`).
- F10-B shell/runtime/toolbar/link-dialog code APPROVED and security PASS before small keyboard follow-ups. Root-inspected Mod+Enter fix and standard UndoRedo addition: latest 12 actual-runtime tests passed, earlier 3 shell tests passed, final types/lint/format passed. Fifteen Tiptap packages now pinned 3.34.0 (UndoRedo runtime-only). Explicit resetKey adoption clears old undo history without moving an equal document's selection; normal equal-save keeps resetKey/history. Final integrated security/browser/perf remains. `richText.*` messages ownership released; never edit/format messages concurrently.
- CONTENT-PAGE complete locally (Claude, 2026-11-19): route `/vacancies/[id]/content/edit` layout/page/loading, `vacancy-content-{edit-form,feedback,field}.tsx`, messages selector, `vacancies.contentEdit.*`; ~880 prod + 733 test lines; 47 new units, vacancies unit set 957 passed, typecheck/lint/format clean. Code APPROVED (`docs/review-phase-2-content-page.md`), security PASS; Low F1 (GET 403 not terminal) FIXED: GET 403 → terminal notFound, PATCH 403 unchanged, failing-before 2, after 72/72, security verified, ADR-020 §Access loss updated. Not linked from card yet; no E2E/bundle measured.
- CONTENT-CARD complete locally (Claude, 2026-11-19): `vacancy-content-panel.tsx`, card layout/detail-view/overview slots, `vacancies.contentCard.*`, shared `isEditableStatus` in `lib/vacancy-content-form.ts`. Code APPROVED (`docs/review-phase-2-content-card.md`), security PASS (`docs/security/content-card-review.md`); fix round done (layout `unstable_rethrow` + log, retry feedback, detail-view denial test + no refetch after eviction, notFound evicts detail cache, lazy ConfirmDialog). Units 998 passed; E2E vacancies desktop 63/mobile 44, share/assignment/status desktop 37/mobile 35, 0 failures. perf:size: content/edit 164.31, edit 179.85 (0.15 headroom), card 165.27 kB. Deferred to V-block perf: card panel waits for post-mount revalidation (extra GET per visit).
- Both engineers resumed successfully after a usage-limit interruption; preserve saved work. Do not reinstall dependencies or rerun completed GET/F10-A checks without new cause. Local ACCESS/editor work is not approved for push yet. Full Phase 2/V4 and candidates remain unfinished.

## Next (in order)

1. ACCESS, F10-B and STATE are APPROVED/PASS. Next: feature is visible end-to-end; remaining before publish: `vacancy-content-edit.spec.ts` E2E + browser QA (real Tiptap, 390px, keyboard, 401/404 eviction, identity switch), UX/screenshots at V-block end; then commit/push; D117 create/draft adoption remains explicit follow-on work.
2. Consolidated browser/auth/mfa/profile/shared-screen, bundle/performance, UX/screenshots and independent QA gates precede publishing the visible feature. Do not duplicate passing full CI locally (D129).
3. PR description is reconciled with the committed API and fixed V3 captures; update for the next feature batch when ready. Owner merges; do not advance to Phase 3 automatically.
4. Owner physical-phone selection/sticky-footer/toast check remains open; 200% zoom test is a viewport surrogate. Phase 7 demo videos reminder and D126 nits remain.

## Run notes

- `corepack pnpm …`; Vitest from PowerShell. Typecheck/build may need elevation for native bindings/cache.
- Shared integration lock = `D:/recruiting-wt/.integration.lock`; acquire exclusively before integration/Playwright and release only your lock. Never overlap build, integration or Playwright runs.
- Desktop then mobile E2E sequentially (429 on concurrent sign-ins/writes). First run with session dependency; repeats may use `--no-deps`.
- Screenshots only at V-block end (D125/D126); do not recapture unchanged screens. CI triggers on PRs; push branches are main/phase-1.
- Never print `.env`/full `supabase status`; never delete local rate-limit rows. Dependency audit exemption expires 2026-12-18 (`docs/security/dependency-audit-picomatch.md`).

## Checkpoint — 2026-11-19 (Codex, content API CI follow-up)

- Following baseline `bc8f061`, STORY-VAC-01-2a implements `PATCH /api/v1/vacancies/{vacancyId}/content`: description/requirements only, strict shared rich-text schema, omission/null/replacement semantics, version/no-op checks and atomic metadata-only history. Existing draft PATCH is unchanged. No migration or UI change.
- Owner D133/Q-195: published content editable only on OPEN/ON_HOLD; FILLED must reopen first, CANCELLED remains immutable. ADR-018 records the narrow permission union and fresh actor/vacancy/assignment authorization under ordered locks.
- Code review APPROVED; security PASS; independent QA PASS. Reports: `docs/review-phase-2-vacancy-content.md`, `docs/security/vacancy-content-review.md`, `docs/qa-phase-2-vacancy-content.md`. One nonblocking race-harness synchronization nit deferred under D126.
- Local verification: affected units 1667 passed; content integration/races 33 passed; affected draft/urgency/assignment/status regressions 319 passed; independent mixed-role aal1 QA 1 passed. Typecheck, lint, formatting and generated OpenAPI/Postman consistency passed. Shared integration lock released; test PostgreSQL remains running.
- Content code committed/pushed as `fea6edd`. CI 44396538695 passed lint/format/types/secrets but failed three `audit-vacancy-labels` assertions: new `vacancy.updated` lacked its Ukrainian viewer label. Minimal follow-up adds the label and expected emitted action; targeted suite reproduced 3 failures before and passed 9/9 afterwards. Existing scan/unused-label checks remain intact; verify the follow-up commit's CI before implementation continues.
- Hosted verification is authoritative at PR #1 latest checks: https://github.com/tolkyu/rcrt-app/pull/1/checks . Baseline CI 44382912511 on bc8f061 passed all gates; it is not evidence for the new content code. The orchestrator must verify the content commit's CI before the next implementation slice.
- V3 mobile fixes/captures have focused UX approval (`docs/ux/review-phase-2-v3-fixed-captures.md`). Follow-on form: `docs/ux/wireframes/vacancy-content-edit.md`; ADR-019 designs the narrow authorized content GET and eligibility flag, pending security review. GET and F10 editor/view remain unimplemented. Full Phase 2/V4 and candidates remain unfinished.

## Next (in order)

1. Verify the content commit's hosted CI, including 16 new Postman cases; fix any red gate before more implementation. Do not duplicate passing full suites locally (D129).
2. After green CI/security contract review, implement ADR-019's narrow initial content GET/query in a bounded critical slice, then approved F10 editor/view and two-field UI. Keep D133 and draft isolation; PATCH is never a read path.
3. PR #1 description has stale V3 bug/capture claims; reconcile for owner merge. Do not merge or advance to Phase 3 automatically.
4. Owner physical-phone selection/sticky-footer/toast check remains open; the existing 200% zoom test is a viewport surrogate. Phase 7 demo videos reminder and D126 nits remain.

## Run notes

- `corepack pnpm …`; Vitest from PowerShell. Typecheck/build may need elevation for native bindings/cache.
- Shared integration lock = `D:/recruiting-wt/.integration.lock`; acquire exclusively before integration/Playwright and release only your lock. Never overlap build, integration or Playwright runs.
- Desktop then mobile E2E sequentially (429 on concurrent sign-ins/writes). First run with session dependency; repeats may use `--no-deps`.
- Screenshots only at V-block end (D125/D126); do not recapture unchanged screens. CI triggers on PRs; push branches are main/phase-1.
- Never print `.env`/full `supabase status`; never delete local rate-limit rows. Dependency audit exemption expires 2026-12-18 (`docs/security/dependency-audit-picomatch.md`).

## Checkpoint — 2026-11-18 (Codex, published vacancy content API)

- Following baseline `bc8f061`, STORY-VAC-01-2a implements `PATCH /api/v1/vacancies/{vacancyId}/content`: description/requirements only, strict shared rich-text schema, omission/null/replacement semantics, version/no-op checks and atomic metadata-only history. Existing draft PATCH is unchanged. No migration or UI change.
- Owner D133/Q-195: published content editable only on OPEN/ON_HOLD; FILLED must reopen first, CANCELLED remains immutable. ADR-018 records the narrow permission union and fresh actor/vacancy/assignment authorization under ordered locks.
- Code review APPROVED; security PASS; independent QA PASS. Reports: `docs/review-phase-2-vacancy-content.md`, `docs/security/vacancy-content-review.md`, `docs/qa-phase-2-vacancy-content.md`. One nonblocking race-harness synchronization nit deferred under D126.
- Local verification: affected units 1667 passed; content integration/races 33 passed; affected draft/urgency/assignment/status regressions 319 passed; independent mixed-role aal1 QA 1 passed. Typecheck, lint, formatting and generated OpenAPI/Postman consistency passed. Shared integration lock released; test PostgreSQL remains running.
- Hosted verification is authoritative at PR #1 latest checks: https://github.com/tolkyu/rcrt-app/pull/1/checks . Baseline CI 44382912511 on bc8f061 passed all gates; it is not evidence for the new content code. The orchestrator must verify the content commit's CI before the next implementation slice.
- V3 mobile fixes/captures have focused UX approval (`docs/ux/review-phase-2-v3-fixed-captures.md`). Follow-on content form design: `docs/ux/wireframes/vacancy-content-edit.md`; initial authorized document/version/eligibility read and F10 editor/view remain unimplemented dependencies. Full Phase 2/V4 and candidates remain unfinished.

## Next (in order)

1. Verify the content commit's hosted CI, including 16 new Postman cases; fix any red gate before more implementation. Do not duplicate passing full suites locally (D129).
2. Design the authorized initial content read and effective edit eligibility, then implement approved F10 editor/view and the two-field UI in bounded reviewed slices. Do not invent GET routes or use PATCH for reading. Keep D133 and draft isolation.
3. PR #1 description has stale V3 bug/capture claims; reconcile for owner merge. Do not merge or advance to Phase 3 automatically.
4. Owner physical-phone selection/sticky-footer/toast check remains open; the existing 200% zoom test is a viewport surrogate. Phase 7 demo videos reminder and D126 nits remain.

## Run notes

- `corepack pnpm …`; Vitest from PowerShell. Typecheck/build may need elevation for native bindings/cache.
- Shared integration lock = `D:/recruiting-wt/.integration.lock`; acquire exclusively before integration/Playwright and release only your lock. Never overlap build, integration or Playwright runs.
- Desktop then mobile E2E sequentially (429 on concurrent sign-ins/writes). First run with session dependency; repeats may use `--no-deps`.
- Screenshots only at V-block end (D125/D126); do not recapture unchanged screens. CI triggers on PRs; push branches are main/phase-1.
- Never print `.env`/full `supabase status`; never delete local rate-limit rows. Dependency audit exemption expires 2026-12-18 (`docs/security/dependency-audit-picomatch.md`).

## Checkpoint — 2026-11-18 (Codex, vacancy V-block CI green)

- `phase-2` @ `bc8f061`, committed and pushed with owner authorization. V2/V3 vacancy implementation, row status menu and `needsMfa` are merged; this is not full Phase 2 completion. V4 remains; candidates, files, deduplication, talent pool, dashboard and custom roles are outside this vacancy block.
- BUG-V3-1/D132 and BUG-V3-2 fixed in `1fe09aa`; BUG-V3-3 mobile bottom action sheet fixed in `d9bfd0e`. Review `33b7524` APPROVED; records typecheck and 128 passing unit tests (`docs/review-phase-2-v3-bugs.md`). No new product tests run for this assessment.
- Captures updated in `0530cf1` + `3edabbb`; all 41 changed phase-2 PNGs match `screenshots/latest/`. Focused UX review approves the fixed claim notice and status sheet: `docs/ux/review-phase-2-v3-fixed-captures.md`; existing D126 nits remain deferred.
- **Current-head CI 44382912511 SUCCESS** on `bc8f061`: quality and secrets passed, including E2E, screenshots, Newman, performance and security checks. PR #1 merge state CLEAN. The earlier run hit the 45-minute job timeout; `bc8f061` raises it to 60 without relaxing checks. New quality job completed in 39m33s.
- Latest UX review and `docs/stories/phase-2-next-slice.md` are local documentation only. Proposed next slice: published vacancy description/requirements editing, API first; closed-state edit policy needs an owner decision before implementation. No application code or duplicate local suites.

## Next (in order)

1. Report the vacancy V-block in Ukrainian: gallery, demo, green CI and open boundaries. PR #1 description still has stale BUG-V3-1..3/open-capture claims; reconcile when preparing it for owner merge. Do not merge automatically.
2. Use `docs/stories/phase-2-next-slice.md` to plan remaining Phase 2/V4 work; resolve its closed-state policy question and architecture/security contract before implementation. Do not report full Phase 2 complete or advance automatically to Phase 3.
3. Owner physical-phone selection/sticky-footer/toast check remains open; the existing 200% zoom test is a viewport surrogate.
4. Phase 7: demo videos reminder; D126 gallery/style nits remain deferred.

## Run notes

- `corepack pnpm …`; Vitest from PowerShell. Typecheck/build may need elevation for native bindings/cache.
- Shared integration lock = `D:/recruiting-wt/.integration.lock`; acquire exclusively before integration/Playwright and release only your lock. Never overlap build, integration or Playwright runs.
- Desktop then mobile E2E sequentially (429 on concurrent sign-ins/writes). First run with session dependency; repeats may use `--no-deps`.
- Screenshots only at V-block end (D125/D126); do not recapture unchanged screens. CI triggers on PRs; push branches are main/phase-1.
- Never print `.env`/full `supabase status`; never delete local rate-limit rows. Dependency audit exemption expires 2026-12-18 (`docs/security/dependency-audit-picomatch.md`).

## Checkpoint — 2026-11-18 (Codex QA, VERIFY-V3)

- Assessed `phase-2` @ `1abc02a`. V2/V3 vacancy implementation, row status menu and `needsMfa` are merged; this is not full Phase 2 completion. V4 remains; candidates, files, deduplication, talent pool, dashboard and custom roles are outside this vacancy block.
- BUG-V3-1/D132 and BUG-V3-2 fixed in `1fe09aa`; BUG-V3-3 mobile bottom action sheet fixed in `d9bfd0e`. Review `33b7524` APPROVED; records typecheck and 128 passing unit tests (`docs/review-phase-2-v3-bugs.md`). No new product tests run for this assessment.
- Captures updated in `0530cf1` + `3edabbb`; all 41 changed phase-2 PNGs match `screenshots/latest/`. QA visually checked the corrected mobile claim notice and status sheet. This is QA acknowledgement, not UX designer approval; gallery review remains `docs/ux/review-phase-2-v3-gallery.md` with D126 nits.
- Current-head CI run **44360353603 is incomplete**: secrets and all pre-E2E gates (including lint, format, typecheck, tests, perf, security and API contracts) passed; E2E hit the 45-minute job limit at passing test 1116/1193, with no failure/retry markers; screens/API skipped. DevOps prepared the focused `ci.yml` timeout change 45 → 60 minutes; no checks relaxed. Fix is local, pending commit/push and green CI; CI has not restarted. Earlier green run 44336031730 does not close the current head.
- Latest local Playwright report is only 5 passing screenshot tests / 12 skipped in `vacancy-team-screens.spec.ts`; it is not a complete shared-screen regression result.

## Next (in order)

1. Obtain owner authorization to commit/push the reviewed CI configuration change (CLAUDE.md §12), then obtain green current-head E2E, screenshots and Newman results. D129: do not duplicate full CI suites locally.
2. Reconcile PR #1 description (stale BUG-V3-1..3/open-capture claims), then report the vacancy V-block in Ukrainian: gallery, demo, checks and open boundaries. Confirm remaining Phase 2/V4 scope with the owner; do not report full Phase 2 complete or advance automatically to Phase 3.
3. Owner physical-phone selection/sticky-footer/toast check remains open; the existing 200% zoom test is a viewport surrogate.
4. Phase 7: demo videos reminder; D126 gallery/style nits remain deferred.

## Run notes

- `corepack pnpm …`; Vitest from PowerShell. Typecheck/build may need elevation for native bindings/cache.
- Shared integration lock = `D:/recruiting-wt/.integration.lock`; acquire exclusively before integration/Playwright and release only your lock. Never overlap build, integration or Playwright runs.
- Desktop then mobile E2E sequentially (429 on concurrent sign-ins/writes). First run with session dependency; repeats may use `--no-deps`.
- Screenshots only at V-block end (D125/D126); do not recapture unchanged screens. CI triggers on PRs; push branches are main/phase-1.
- Never print `.env`/full `supabase status`; never delete local rate-limit rows. Dependency audit exemption expires 2026-12-18 (`docs/security/dependency-audit-picomatch.md`).

## Checkpoint — 2026-11-18 night (Claude)

- **PR #1 `phase-2` → `main` (Phase 1 + 2) is fully GREEN** (run 44336031730: quality incl. e2e, screens, Newman; secrets). Merge state CLEAN. `gh` installed and authed (`tolkyu`).
- CI fixes this session: `.gitleaksignore` (6 reviewed test fixtures), scoped time-boxed prod audit exemption for picomatch GHSA-fc5q-39xc-vjpf (lapses 2026-12-18 → re-check `npm view picomatch version`), prettier on docs, event `orderBy` in two tests, perf audit fixture inside the 7-day window, pre-V3 E2E specs aligned, `vacancy-share.spec.ts` runs last (its Admin TOTP ends shared aal1 sessions), table scroller `relative` (page overflow 900–1100 px).
- CI triggers on PRs only (push trigger = main, phase-1). Each push runs ~40 min: batch docs with code pushes.
- Owner D132: late claim shows «Вакансію вже взяв інший рекрутер» (BUG-V3-1).

## Next (in order)

1. Engineer: BUG-V3-1 (D132) + BUG-V3-2 (390 px claim sheet clamps the irreversibility notice). UX: gallery review `screenshots/phase-2/index.html` + BUG-V3-3 (mobile `[⋯]` dropdown vs sheet).
2. Push → CI green (babysit) → owner phase report (Ukrainian): done, gallery, demo script, open questions → wait for «go phase 3» and owner merge of PR #1.
3. Tech debt: flaky in CI — perf P95 profile write (124 vs 120 ms) and audit interaction (104 vs 100 ms) on slow runners; `mfa.spec.ts:172` desktop; `vacancies-create-team-lead.spec.ts:216` mobile draft count race. Edit route JS 179.04/180 kB.
4. Phase 7: demo videos reminder.

## Run notes / open checks

- `corepack pnpm …`; Vitest from PowerShell. Typecheck/build may need elevation for native bindings/cache.
- Docker/Supabase + integration DB were running. Shared integration lock = `D:/recruiting-wt/.integration.lock`; acquire exclusively before integration/Playwright and release only your lock. Never overlap build, integration or Playwright runs.
- Desktop then mobile E2E sequentially (429 on concurrent sign-ins/writes). First run with session dependency; repeats may use `--no-deps`.
- Latest focused E2E: `corepack pnpm exec playwright test tests/e2e/vacancy-share.spec.ts --project=e2e-desktop --workers=1 --grep 'clipboard|fallback|inside the screen|preview'`; mobile with `--no-deps`.
- Screenshots only at V-block end (D125/D126). Phone selection/sticky-footer/toast check remains owner-run; existing “200% zoom” test is a viewport surrogate. No visual gallery review in this slice.
- Never print `.env`/full `supabase status`; never delete local rate-limit rows.

## Checkpoint — 2026-11-18 evening (Claude, before VS Code restart)

- `phase-2` @ `412dd43`+, pushed. All V2 + V3 code merged: slices 1–7, 6b row status menu, needsMfa step-up reason, share fallback (Codex), API contracts + Newman. Every slice: code review APPROVED; security PASS (`docs/security/v3-*.md`); UX deviations in wireframes.
- **Owner rule 2026-11-18 (CLAUDE.md §6.7, memory risk-based-dod-d129): never duplicate GitHub CI locally.** Merge = resolve conflicts → run only affected test files → push → CI → `babysit`/`fix-ci`. CI (`.github/workflows/ci.yml`) runs lint, typecheck, test, perf:check, test:e2e, test:screens, test:api.
- Owner is installing `gh` (`winget install --id GitHub.cli`, `gh auth login`). CI status of recent pushes is UNKNOWN until then.
- V-block end merged (`v3-vblock`): `vacancy-assignment.spec.ts` 13/13, `vacancy-status.spec.ts` 7/7, `vacancy-team-screens.spec.ts` (desktop 12 + mobile 5), 22 PNGs (U1 re-captured, C1–C5, T1–T8, S1–S8), axe pass, deterministic. Specs run in isolated `e2e-request-*` projects (`OPEN_LIST_SPECS` in `playwright.config.ts`). Older `30-*`/`31-*` PNGs predate V3 — CI may show a PNG diff.
- Bugs (`docs/bugs.md`): **BUG-V3-1** late claim (other recruiter committed first) shows generic 404 toast instead of «Вакансію вже взяв інший рекрутер» — owner decision: keep + amend wireframe, or map 404-after-open-dialog to the conflict toast (recommend: map). **BUG-V3-2** 390 px claim sheet clamps the body at 3 lines and hides the irreversibility notice — fix. **BUG-V3-3** mobile `[⋯]` opens a small dropdown, wireframe says bottom sheet — UX review.

## Next (in order)

1. `gh auth status`; `gh run list --branch phase-2 --limit 5`; fix red CI with `fix-ci`.
2. UX reviews the gallery (`screenshots/phase-2/index.html`) + BUG-V3-3; engineer fixes BUG-V3-2 (+ BUG-V3-1 after owner answer).
3. Open PR `phase-2` → `main` with `make-pr-easy-to-review`, keep green with `babysit`.
4. Owner report (Ukrainian): done, gallery path, demo script, open questions; wait for «go phase 3». Edit route JS 179.04/180 kB — perf follow-up before any form growth.
5. Phase 7: demo videos reminder; tech debt in PROGRESS.

## Checkpoint — 2026-11-18 afternoon (Claude)

- `phase-2` @ `b8d7709`, pushed. Merged: V3 slices 1–5, 7, API contracts/Newman (658 req / 3831 assertions / 0 fail), Codex share-fallback fix (verified, one stale test fixed), Codex config, story wording (D46/D130/D131/errata). Full unit+integration 5110 green at `c712eb9`.
- Owner D131: no claim cap; removed last recruiter may reclaim.
- V3 slice 6 (status menu card/preview) @ `4fb4814` in `D:/recruiting-wt/v3-status-ui`: two code reviews (s6a logic, s6b dialogs) + UX deviation review running. ~930 non-test lines.
- Decision (orchestrator, tech only): list-row `[⋯]` status items = option A — server sends per-vertical status-grant mirror (like `selfAssignVerticals`), row menu reads card version on open.

## Next (in order)

1. Slice 6 review fixes → merge (typecheck, lint, full `pnpm test` under lock, build + perf:size) → push.
2. Slice 6b: list-row status menu (option A).
3. `needsMfa` DTO flag + DisabledReason for Admin without 2FA on team/status controls (PROGRESS gap).
4. V-block end: E2E (assignment, status, share), Newman rerun, V2+V3 gallery PNGs (+ register PNG 47), UX gallery review, perf check. Then owner report (Ukrainian).
5. Phase 7: demo videos reminder; tech debt (PROGRESS). Flaky under load: `tests/unit/auth/lazy-validation-forms.test.ts` MFA button, combobox listbox timeout.

## Checkpoint — 2026-11-18 (Codex, SHARE-FALLBACK)

- Branch `phase-2` @ `c712eb9`; V3 assignment/status/Team Lead APIs, team panel and API/review tests already merged. Old “merge slices 2–5” tasks are superseded.
- Small slice **SHARE-FALLBACK / STORY-UI-09-1 complete, uncommitted**: full selected read-only URL, warning alert, Ukrainian label and «Закрити»; focus and rapid/stale clipboard outcomes covered. Card/preview share the fix; same-ID draft focus lifecycle retained.
- Verification: 56 focused unit tests, scoped ESLint, typecheck, build, bundle checks and code review APPROVED. Desktop Playwright: 7 share cases + 11 session setup passed; mobile: 5 passed, 2 desktop-preview skips.
- Initial JS gzip: card 160.32 kB; list/preview 169.19; edit 178.95; new 178.73; all ≤180. No PNG recaptures, full suites, commits or pushes. QA lock released; screenshots and tsconfig unchanged.
- Codex optimization remains uncommitted too: Sol Medium defaults; High critical work; two subagents max; see `CLAUDE.md` §12. Preserve existing untracked `.agents/skills/`.
- Detailed evidence/current gaps: `docs/PROGRESS.md`.

## Next (one small slice at a time)

1. Reconcile existing **dirty** status work at `D:/recruiting-wt/v3-status-ui`. HEAD `3899dee` is already merged; status code exists only as four modified tracked files plus nine new files (~1,566 new lines), including shared urgency cache changes. Inspected read-only, left intact. Do not blindly merge/copy or duplicate it.
2. Finish bounded hold/resume request/cache work with urgency regressions, then dialogs/menu integration (STORY-VAC-02-1). Follow ADR-017 and its errata. Resolve Admin-without-2FA `needsMfa`/DisabledReason gap before status UI closure.
3. V-block end: reconcile story wording (HR share access vs D46), E2E/API/Newman, updated PNG47/U1 and V2/V3 gallery, UX review. Existing audit/unit gap labels may already be covered by `9db162c`; verify before repeating work.
4. Phase 7: retain D126 tech debt and remind owner about demo videos.

## Checkpoint — 2026-11-18 midday (Claude)

- `phase-2` local HEAD has slice 7 merged (share tests, `24cd363`) + docs; pushed up to `c64c941`. Merged + pushed: urgency filter (slice 4 of V2), V3 slice 1 foundation (code APPROVED, security CONDITIONAL → S1-1 fixed).
- ADR-017 has an **Errata** table (E1–E6) from security pre-review `docs/security/v3-adr-017-prereview.md` — binding for slices 2–4.
- V3 slice 4 (Team Lead API) `v3-teamlead` @71f8499: code APPROVED; security review running (with slice 3).
- V3 slice 3 (status API) `v3-status` @da50f0a: code review + security running.
- V3 slice 2 (assignment API) `v3-assign`: engineer still building.
- Integration DB shared by agents: lock = `mkdir D:/recruiting-wt/.integration.lock`, `rmdir` after. Orchestrator also takes it for `pnpm test` (includes integration).

## Next (in order)

1. After security PASS: merge slices 3, 4 (then 2) into `phase-2`, full `pnpm test` under lock, push; remove worktrees.
2. Slice 5 (UI «Команда» + share fix `useShareLink`/`ClipboardFallbackAlert`, see PROGRESS share follow-ups) → slice 6 (status menu). Card route has room (158 kB); edit/new at 178.8/178.6 of 180.
3. Slice 8: E2E, OpenAPI/Postman, Newman, V2+V3 gallery (PNG 47 share already captured), audit labels, S1-5 unit cases, story copy fixes, UX review.
4. Owner report: UX §14 defaults applied; A5 daily claim cap question; HR share AC vs D46.
5. Phase 7: demo videos reminder; tech debt in PROGRESS.

## Open, not blocking

- Owner's real-phone check of the sticky footer + toast.
- 10 Phase-1 PNGs (+ latest copies) modified in tree without UI change — keep out of commits; determinism triage later.
- E2E: running desktop + mobile projects in parallel hits 429 (30 writes/min, sign-in window). Run per project.

## Run notes (Windows)

- `corepack pnpm …` (pnpm not on PATH). Vitest only from PowerShell (Git Bash: "failed to find the current suite").
- Docker Desktop → `npx supabase start`; `corepack pnpm test:db:up` for integration; never two integration or Playwright runs at once.
- `corepack pnpm build` before E2E. First E2E of the day without `--no-deps`; repeats may use `--no-deps`.
- Contracts: `corepack pnpm api:openapi`, then `corepack pnpm exec tsx scripts/postman.ts`.
- Corrupt `.next` (`reading 'length'`) → delete `.next`, rebuild.
- Never print `.env` or full `supabase status`. Local DB rate-limit rows: never delete.
- Codex fallback: on return verify its work, commit, code-review. `AGENTS.md`/`.codex` only point to `CLAUDE.md`.

## Checkpoint — 2026-11-17 evening (Claude)

- Branch `phase-2`, HEAD `b48910d`, pushed. Owner approved pushes; work continues without waiting for the owner.
- Done: S3.5 + S3.6 reviewed (code APPROVED x3, security PASS), BUG-S3-14 fixed, D123/D124/D125 recorded, lean gallery captures (`c955138`), rich-text fragment fix `6cd0276`.
- New skills (`.claude/skills/`): deslop, no-comments, thermo-nuclear (QA), blast-radius (reviewer), benchmark-checklist (perf), tdd, typescript-best-practices, make-pr-easy-to-review, babysit, fix-ci, fix-merge-conflicts. Wired into `docs/engineering-self-check.md` and agent files.
- **S3.7 closed (D126):** part 1 `b48910d` (items 7, 8, BUG-S3-20), part 2 (items 1, 6: pure `planAttempt`/`settle` in `lib/vacancy-draft-retry.ts`). Both code-reviewer APPROVED. Rest of thermo items → Phase 7 tech debt (PROGRESS «Gaps»).
- **D126 (owner, 2026-11-17):** one review round per slice; only bugs/security/authz/PII/PRD mismatch block; screenshots once per V-block.

## Next (in order) — 2026-11-17 late, wave 2

1. Done + pushed: VAC-03-3 (`3a1b504`, `95672ac`); urgency API slice 1 + highlight slice 3 merged `7d46438` (highlight code-review APPROVED).
2. Running: security + code-review of urgency API (377c50c); slice 2 client control in `D:/recruiting-wt/urgency-client` (branch `vac-08-2-client`); slice 4 list filter in `D:/recruiting-wt/urgency-filter` (`vac-04-4-filter`); QA fixes flaky unit `waitFor` timeouts in main tree (uncommitted).
3. Then merge slices 2+4 (uk.json may conflict trivially), review, slice 5 (E2E, Postman success/stale/locked, V2 gallery PNGs, perf + UX gallery review), remove worktrees. Worktrees are manual (tool isolation fails on d:/D: case).
4. Owner questions open: Q-190..Q-194 (V3 defaults apply). Then V3 design (architect + UX) and build.
5. Tech debt (Phase 7): private cancelled urgent draft shows only Lock note; record dark-hover 2.94:1 in UX contrast table; `change_feed` row for urgency not emitted (no consumer).
6. Phase 7: remind owner about demo videos.

## Checkpoint — 2026-11-17 (Codex: S3.5 fixes and S3.6 gallery)

- Implementation/gallery checkpoint: **`ac0b63f`**, saved locally. **Push is blocked pending explicit owner approval:** automatic approval review rejected `git push origin phase-2` because the configured destination `https://github.com/tolkyu/rcrt-app.git` was not explicitly authorized for sending this private-code checkpoint. Do not retry or work around the rejection until the owner approves that remote write. No remote push succeeded in this session.
- Resumed Claude's uncommitted S3.5 from `42e41ac`. Cancel/delete implementation is present; **S3.5/S3.6 are still in progress**, not independently approved. Astra code/perf/QA agents hit their usage limit; model policy was not changed.
- Initial code review found four issues; fixed all: old detail GET restoring DRAFT, changed-reason uncertain retries, collapsed internal breaks (D113), and reconciliation publishing status before dialog close/focus. Retry regressions also cover two lost answers and intervening 403/429. The security review initially passed; see coordinator addendum and remaining Low.
- S3.6 exposed/fixed a stale «Виправте N полів» summary. Both forms dismiss its snapshot when values change, including picker `setValue`, without removing field errors. A refused-work integration snapshot now orders rows by stable primary keys.
- Verified: production build (lint/TypeScript), **4,163 Vitest / 163 files**, secret/dev-route check and all JS gates. `/vacancies` 165.44 kB, card 157.14, create 177.73, edit 177.95. Generated OpenAPI/Postman hashes are stable (42 paths). Newman: **502 requests / 2,910 assertions**, zero failures (`docs/qa-phase-2-s3.md`).
- E2E: main run **755 passed**, one known **BUG-S3-14** desktop 403 toast failure, 29 skips and 160 dependent cases not run. Those Admin cases passed separately in order: **96 desktop + 64 mobile**. The 403 test then passed **3/3** focused repeats; it stays open. Do not call the one-shot full E2E gate green.
- Gallery: **180 new S3 PNGs**, **522 Phase-2 PNGs**, both themes and viewports; all 22 new gallery cases passed. Phase-2/latest images and HTML match. Representative coordinator visual review is recorded; the remaining wireframe §10 matrix, 320 px/200% visual pass, owner's real-phone check and independent UX verdict remain open.
- Reports: `docs/review-phase-2-s3-5.md`, `docs/security/review-phase-2-s3-5.md`, `docs/perf/report-phase-2-s3-5.md`, `docs/qa-phase-2-s3.md`, `docs/ux/review-phase-2-s3.md`. **Next:** independent re-review when Astra is available, BUG-S3-14 investigation, finish S3.6; then F10. Do not rebuild S3.5 from scratch.
- Test notes: full E2E must preserve project dependencies (no `--no-deps` on the combined four-project command). Focused reruns reuse sessions with `--no-deps`. Nested `pnpm` is absent in this shell: generate contracts with `corepack pnpm api:openapi`, then `corepack pnpm exec tsx scripts/postman.ts`.
- Screenshot carry-over: this run also changed ten unrelated Phase-1 PNGs plus their latest copies (reactivation backgrounds and mobile priorities). They are intentionally left outside this checkpoint for determinism triage; no Phase-1 product UI changed. One inspected reactivation difference is 523 pixels in the background table only. Do not promote these as an intended UI change.

## Checkpoint — 2026-11-17 (S3.2b + S3.2c pushed)

- Pushed: S3.2b `5ef93bd` (D122 one TL predicate, test-only create limit), S3.2c `f8fc4f3` («Умови», readiness rail, draft-limit reason, BUG-S3-1/2 fixed). QA green (integration 309, E2E create 159, Newman 463/2691), code review APPROVED, security PASS.
- Review follow-ups pushed `5dd7515` (re-review APPROVED). BUG-S3-4 (focus-then-hover tooltip, Minor) open — fix in S3.6 polish.
- S3.3 pushed `b031f15` (QA green, security PASS `docs/security/review-phase-2-s3-3.md`, review APPROVED). Orchestrator decision: blank headcount/probation on EDIT = required error (create keeps defaults) — tell owner. Headroom: `/vacancies/new` 179.27 kB (0.73 left) — perf cut before any form growth (F10!).
- S3.4 pushed `4f8fe3a` (QA full E2E 850/0, review APPROVED x2, designer decisions in wireframe §6.2, perf C lazy own-draft UI). Last full test:e2e was before the final S3.4 fixes — rerun at S3.6.
- Perf slice pushed `9ae739b` (ADR-015 app-core chunk; /vacancies/new 177.71, edit 177.93, list 165.33, card 156.91). Next cut if needed: tooltip trigger shell (~0.7 kB, risky). Mobile flake once: vacancies-create-basics.spec.ts:456 (403 toast), 3/3 alone.
- In progress: S3.5 (cancel/delete dialogs) → S3.6. Then S3.3 (edit + publish + stale version) → S3.4 → S3.5 → S3.6 (regenerate gallery; `screenshots/*38-admin-ui-page-frame-*` modified in tree, uncommitted on purpose).
- Accepted: probation field visible only with the GLOBAL grant (D115) while the API accepts a vertical grant (D78) — intentional, not a predicate bug.
- `pnpm` is not on PATH for agents: use `corepack pnpm`.

## Checkpoint — 2026-11-16 evening (perf slice, S3.2a pushed)

- Pushed: perf slice `c961c67` (ADR-014 precompiled messages, owner OK), flake fix `2909c3f`, S3.2a Team Lead picker + «Чернетки» count/empty/row `5bb0cb0`. Owner decision D122 (Q-187): TL must have accepted invite, one predicate everywhere.
- Next: S3.2b-server (D122 eligibility in create/draft/publish + higher create limit only under `APP_ENV=test`, E2E bucket exhaustion B-1) ‖ S3.2c-UI (group «Умови», readiness rail, draft-limit `DisabledReason`). Then S3.3 → S3.4 rest → S3.5 → S3.6, F10.
- Agents must run `docs/engineering-self-check.md`. Local DB rate-limit rows: never delete (classifier blocks; owner decides).

## Checkpoint — 2026-11-16 (S3.1 create form pushed)

- **S3.1 done and pushed** (QA all green, code review APPROVED after B1/B2/N1 fixes, security PASS `docs/security/review-phase-2-s3-1.md`): entry points, `/vacancies/new`, group «Основне», both submits, D110 list fix (`vacancyListWhere`: «Усі» hides own drafts). Details + gaps in `docs/PROGRESS.md`.
- **Owner decisions D114–D121 (2026-11-16):** no bonus fields in the vacancy form; separate Admin «Бонуси» menu presets bonus per position; Head Recruiter may change a vacancy's bonus with Admin approval; opened vacancies keep the old bonus. Q-186 answered.
- **Next (owner said «працюй по максимуму» — continue without asking per slice):** perf slice first — `/vacancies/new` is at exactly 180.00 kB (0 headroom); cut the shared `(app)` layout chunk (`vacancy-filters`, intl parser) and fix the mobile toast covering the form footer (`useStickyBar` in `FormPageFooter`). Then S3.2 → S3.3/S3.4 → S3.5 → S3.6, then F10.
- **Owner reply style:** ASD-STE100 rules, in Ukrainian.

## Checkpoint — 2026-11-16 (F6b, D111/D112, F9a, F9b, F9c reviewed and pushed)

- **All reviews APPROVED and pushed to `origin/phase-2` (HEAD `1142038`)**: F6b `29620cc` + follow-up `30ca0eb`; D111/D112 `341eeb3` (code + security, `docs/security/review-phase-2-d111-d112.md`) + follow-up `30ca0eb`; F9a `ef0e83a`; F9b `f0a443e` + leave-guard fix `1142038`. Details and gaps in `docs/PROGRESS.md`.
- **Owner decisions 2026-11-16 («згоден з реками»):** busy-dim contrast exemption accepted; no visible «Статус» label over the chips; the owner checks the sticky bar / form footer on a real phone.
- **S3 must follow the leave-guard contract:** after a successful save call `guardRef.current.release()` then `router.replace(target)` (a push without `release()` leaves a stale history entry).
- **F9c done and pushed (2026-11-16)**: RowSkeleton (in «Вакансії»), FormSkeleton (gallery, for S3), DetailHeader (preview title clamp + actions slot). Owner kept the ~68.5 px row (G11, 2026-11-16). **Next: S3** (create form UI + «Чернетки» chip count + draft actions; uses FormPageLayout/FormSkeleton/RowActionsMenu/DetailHeader); F10 rich text trails S3 core (`docs/ux/ui-foundation.md`). Do not start without the owner's go.
- Run notes: a corrupted `.next` from the dev-ui dev server made `next build` die with `uncaughtException … reading 'length'` — move/delete `.next` and rebuild. Vitest from Git Bash fails ("failed to find the current suite"); run it from PowerShell (`corepack pnpm test` or `node node_modules/vitest/vitest.mjs run --project unit …`). Integration files share one test DB — do not run two integration runs at once (`42P01`).

## UI foundation checkpoint — 2026-11-13 (F1–F5, F6a, F7, F8, F8.1 + hydration fix committed)

- **F6a (`FilterChips`) done and committed** (Codex build → Claude review/fixes → APPROVED; details + gaps in `docs/PROGRESS.md`). **Next: F6b**, then F9, F10, then S3 UI. F6b extra notes: selection follows focus → `router.replace`, stable options array, review the start-aligned reveal.

- **Codex model policy (owner, 2026-11-12):** coordinator GPT-6.1 Sol; subagents GPT-6 Astra, effort high, bounded fresh contexts. See `CLAUDE.md` §12 and `.codex/config.toml`; Claude Code keeps Sonnet agents. Product work still resumes at F6a.
- **F8.1 done and committed**: pointerdown opener capture, menu/submenu trigger focus fallback, `DisabledReason reserveSpace`, test isolation, tab theme assertion; tracker stays in `(app)` (root install would cost `/login` +0.31 kB). Full gates green (details + gaps in `docs/PROGRESS.md`). `/login` 179.55 kB → **0.45 kB headroom**.
- **Next: F6b, then F9, F10** (per `docs/ux/ui-foundation.md`), then S3 UI.
- **F6 brief (ready to launch, split in two small slices; spec = `docs/ux/ui-foundation.md` row F6 + gaps G7/G9):**
  - **F6a — `FilterChips` only** (`components/ui/filter-chips.tsx` + gallery section + tests): single-select `radiogroup`, pill chips, selected = `--primary-subtle` + 2 px `--brand` ring, optional `count` (`tabular-nums`), arrow keys move within the group, horizontal scroll-snap with edge fade, selected chip scrolled into view, `pointer-coarse:min-h-11`, no animation on selection change; 390 px row scrolls with no page overflow and no clipped first chip. No production page changes → no `perf:size` risk.
  - **F6b — `FilterBar` + `vacancies-view.tsx`**: labelled controls grid, «Скинути фільтри» slot, `busy` dims results only after 150 ms; status `<select>` → chips keyed to `VACANCY_STATUSES` incl. «Чернетки» (count only when the API supplies a scoped total — S3), search + vertical via F3 Select; URL stays the source of truth. Re-check `perf:size` (`/vacancies` 170.44).
  - Flow per slice: senior-fullstack-engineer → qa-engineer full gates (PowerShell + `npx.cmd`; start Docker Desktop first) → code-reviewer → fixes/re-checks → commit + push.

- **DisabledReason hydration fix committed** (`80ee5e4`): id pair created after hydration; root cause was dev-only `useId` path divergence, not the Tooltip Suspense. Open: Select/Combobox/Form sections still log a dev-only hydration mismatch in ~3–6 % of loads under load.
- **F8 (Dialog family + ConfirmDialog) done and committed**: sizes, header/footer, mobile slide, `ConfirmDialog` (tone, consequence, reason, pending, 409 slot), focus return to the opener (`use-opener-focus.ts` + `lib/last-focus.ts`), global `@custom-variant dark` (all `dark:` now follow the app theme), per-open menu source. Full gates green (details in `docs/PROGRESS.md`).
- S3 UI is the first production user of ConfirmDialog → re-check `perf:size`.

- **F5 (form kit) done and committed** (details + gaps in `docs/PROGRESS.md`). Owner decision D113 (Q-180): reason fields are multi-line — S3 adds a server multi-line schema helper for reasons and uses the matching counter.
- **F3 (Select) done and committed** (details + non-blocking gaps in `docs/PROGRESS.md`).
- **F3 focus race fixed and committed** (`c49dbb9`; root cause + verification in `docs/PROGRESS.md`).
- **F4 (Combobox) done and committed** (details + gaps in `docs/PROGRESS.md`; F8 must fix Select `z-30` inside Dialog and set the z-scale).
- **F7 (Toasts + z-scale) done and committed** (details + gaps in `docs/PROGRESS.md`; F8's z-index AC is already done).
- Flow per slice: senior-fullstack-engineer → qa-engineer + code-reviewer → fixes → re-review; orchestrator verifies and commits. Full `pnpm test` needs `pnpm test:db:up` first (integration project).
- Run notes: stored E2E sign-ins expire overnight — the first E2E run of a day must **not** use `--no-deps` (the setup project refreshes them; otherwise every test lands on `/login`); `--no-deps` only for repeat runs within the session (avoids the sign-in 429). Local stack: start Docker Desktop, then `npx supabase start`; `corepack pnpm build` before E2E (`next start` serves `.next`).
- F2 done (Badge, Tooltip, DisabledReason; size-limit `[param]` fix; dev-server suite `pnpm test:e2e:dev-ui`).
- F1 done (details in `docs/PROGRESS.md`). **Next: F2–F10 per `docs/ux/ui-foundation.md`** — order F2, F3, F5, F7, F8 (parallel-safe where files don't overlap), then F4, F6, F9, F10; then S3 UI. Agents read design skills as files (CLAUDE.md §11); Claude Code agents run on Sonnet, Codex agents on GPT-6 Astra, both with effort high (§12).
- Owner questions answered 2026-11-10 («ок реки»): (1) own drafts only under chip «Чернетки» (D110); (2) seniority / employment type fixed lists, no free text (D111; API/Zod must be restricted in S3 or a backend follow-up); (3) Q-177 → 1a/2a/3a (D112; author may delete a cancelled draft: backend follow-up).
- Run notes: `pnpm` only via `corepack pnpm` in the agent shell; Playwright Chromium was reinstalled 2026-11-10; screenshots for phase-2 screens come from `test:e2e` (`captureScreen`), not `test:screens`.

## V2b S2 checkpoint — 2026-11-10 (draft lifecycle backend, committed)

- **Status:** code review (2 rounds), security and perf APPROVED, all findings fixed. Verified: typecheck, lint, prettier, 2,979 Vitest, build, Newman 441 requests / 2,565 assertions 0 failed. E2E/screens not run (no UI in S2). Local Supabase was recreated fresh on 2026-11-10 (new image) → migrations 0000–0015 + provision + seeds applied; the 0015 hash note below no longer applies to this machine.
- **Next (owner chose hybrid, 2026-11-10):** UI foundation slice before S3 — shared components to the mockups (`UI FROM DESIGNER/`, `docs/ux/design-system.md`) + motion rules, using the design skills (CLAUDE.md §11); then S3 UI built with them. Old screens retrofit in one later pass. Q-177 decided (D112).
- Done: author-only `PATCH` / `POST publish` / `POST cancel` / `DELETE` on `/api/v1/vacancies/{id}` (details in `docs/PROGRESS.md`, design in the ADR-012 S2 addendum), migration `0015` (column-level UPDATE for `app_rw` + lifecycle trigger `vacancy_lifecycle_guard`; edited in place, never committed), `vacancy-draft.ts` service, `vacancyEventReadWhere`, OpenAPI/Postman, tests (`vacancies-draft-lifecycle`, `vacancies-draft-routes`, schema/authz unit tests). **Next: S3** — create form UI + «Чернетки» chip + draft actions (edit / publish / cancel with reason / delete), screenshots; then S4 TL request, S5 urgency.
- Rules the UI must follow: **publish body is `{ expectedVersion }`** (the version the user last saw; 409 `STALE_STATE` → refetch) next to the `Idempotency-Key`; PATCH needs `expectedVersion` (409 `STALE_STATE` → conflict toast + refetch); publish sends an `Idempotency-Key` (reuse the same key for a retry of the same click); cancel needs a reason (1..500 chars); delete has no body and answers `{id}`; error codes `VACANCY_NOT_DRAFT`, `POSITION_INACTIVE`, `STALE_STATE` and field errors `body.positionId required|invalid_position`, `body.teamLeadId invalid_team_lead`, `body.salary*` (messages already in `vacancies.draftErrors`). A cancelled draft stays visible to its author only, under status «Скасовані».
- Product decisions I took that the owner may want to change (see report): cancel requires a reason, delete uses a fixed reason, a cancelled draft stays private, the vertical of a draft is not editable. **HR, Head HR, Team Lead and Finance now get 404 (not 403) on every draft route** (STORY-VAC-01-3 AC); 403 remains only for a lost Team Lead / probation permission and for a caller who authors in another vertical.
- Local DB: run `pnpm db:migrate` (0015). **0015 was edited in place after review (index dropped, trigger added): a dev DB that applied the earlier 0015 must `drop index app.vacancy_cancelled_draft_author_idx`, apply the trigger part of `0015_vacancy_draft_lifecycle.sql` by hand and update the stored hash/`created_at` row in `drizzle.__drizzle_migrations`, or be recreated. The integration test DB is rebuilt on every run.** Newman now leaves one soft-deleted invisible vacancy per run (cannot be cleaned: events are append-only).

## V2b S1 checkpoint — 2026-11-09 (vacancy creation backend + draft visibility, uncommitted)

- Done: `POST /api/v1/vacancies` (OPEN / author's DRAFT, idempotent, rate-limited), migration `0014`, one draft-aware read predicate, tests (details and gaps in `docs/PROGRESS.md`, design in the ADR-012 addendum). **Next: S2** — edit / publish / cancel (`DRAFT → CANCELLED` with `cancelled_at`, D82) / soft-delete of the author's own draft; needs `UPDATE`/`DELETE` grants in its own migration (runtime has INSERT only), publish re-validation and the race tests of STORY-VAC-01-3 AC2–AC8. Then S3 UI, S4 TL request, S5 urgency.
- S2 must reuse `vacancyReadWhere` / `findVisibleVacancyOrThrow` (never `vacancyScope` directly — a unit test fails on it), `vacancyAuthorKind` for who may act on a draft, and `claimIdempotencyKey` for double-click publish. A vacancy timeline reader must hide a DRAFT's `entity_event` rows from everyone but the author (D92).
- Local DB: run `pnpm db:migrate`; the old seeded V-0008 draft was authored by a Team Lead, so set `created_by` to `admin@demo` once (`update app.vacancy set created_by = (select id from app.app_user where email = 'admin@demo') where public_no = 8`); done on my DB. Other roles no longer see V-0008 (E2E map `VISIBLE_VACANCIES` and the Head Recruiter / Team Lead / Head HR list screenshots changed; 40 PNGs in `screenshots/phase-2` + `latest` regenerated by the E2E run, gallery `index.html` unchanged because file names are the same).
- Test notes: Newman creates no vacancies (they cannot be deleted: events are append-only); success paths live in `tests/integration/vacancies-create*.test.ts`. Run `test:e2e` before `test:api`; E2E takes ~10 minutes and consumes ~13 sign-ins of the 30 per 15 min budget.

## V2a T3 checkpoint — 2026-11-09 (position catalog UI done, committed)

- Done: «Довідник посад» `/vacancies/positions` (details in `docs/PROGRESS.md`). QA, code-reviewer, security (APPROVED, `docs/security/review-phase-2-positions.md`) and perf (`docs/perf/report-phase-2-positions.md`) completed; fixes applied. Verified: lint, typecheck, prettier, 2,657 Vitest, build, `/vacancies/positions` 170.16 kB, full E2E 440 + 13 skips, Newman 368 / 2,118 / 0 failed, gallery `screenshots/phase-2/index.html` (+ latest).
- **V2b S0 and S1 done (see the S1 checkpoint above); next S2. V2b has no open questions** (Q-166..Q-172 resolved by D86..D99; Q-171 «orphan drafts» → D98 author-only lifecycle, no Admin action/cleanup; Q-172 → D99). Scope: vacancy creation `OPEN` or author's `DRAFT` by Recruiter / Head Recruiter / Admin (recruiter-initiated may lack a TL; probation default 90, 30..90 Admin/Head HR only; bonus fields Admin only) + draft save/edit/publish/cancel/delete **by the author only** (D92 — not Head Recruiter, not Admin; `vacancy.approve` unused) + TL «Запросити вакансію» creating `OPEN` with a creation event listing addressees, no notification delivery (D87, D89..D91, D93) + `DRAFT→CANCELLED` with `cancelled_at` (D82) + role-based landing (D84/D88). Naming: «Терміновість вакансії» ≠ «Пріоритет тімліда» (D94). **Must-do when adding drafts:** the V1 vacancy scope/list/search/counts/detail must exclude `DRAFT` for everyone except the author, including Admin (`G`) and Head Recruiter (D92, `docs/authz-matrix.md` note ᵇ). Stories: `docs/stories/phase-2.md` STORY-VAC-01-1, 01-3, 03-3, 08-2. Also D97: urgent vacancy highlighted red + text «Термінова» (S0 done; D99: red only for DRAFT/OPEN/ON_HOLD, closed FILLED/CANCELLED keep a neutral «Термінова» badge). Proposed slices (≤400 lines each): **S0** (small, existing V1 UI, no backend) shared urgent highlight in list row/card, preview, detail header, light/dark contrast, seed has an urgent + a normal open vacancy per vertical, screenshots [STORY-VAC-04-4 AC1–AC6]; **S1** backend create (`OPEN`/`DRAFT`), migration `cancelled_at` + relaxed constraint + `vacancy_position_open_idx`, draft-author scope in all read paths, events, authz allowed/denied tests, OpenAPI/Postman [VAC-01-1 AC1–AC8]; **S2** backend draft lifecycle edit/publish/cancel/delete + publish re-validation + race tests [VAC-01-3 AC2–AC8]; **S3** create form UI + «Чернетки» chip + draft actions, screenshots [VAC-01-1 AC1–AC5, VAC-01-3 AC1,AC3,AC5]; **S4** TL «Запросити вакансію» endpoint + form + TL landing and own list, addressee event [VAC-03-3 AC1–AC8]; **S5 (may merge into V3)** urgency edit + Admin TL-priority override [VAC-08-2 AC1–AC5].
- **V2b S0 done (2026-11-09) [STORY-VAC-04-4, D97, D99]:** one shared condition `isUrgentHighlighted` (`priority = URGENT` and status not `FILLED`/`CANCELLED`) in `components/vacancies/vacancy-badges.tsx` drives the red badge (`--destructive-subtle` / `--error-text`), the `--destructive` row/card edge in `vacancies-list.tsx` and the preview/detail header; closed urgent keeps the neutral label. Seed: urgent `ON_HOLD` (V-0002), `CANCELLED` (V-0006) and new `FILLED` (V-0014, crypto, display fixture only, visible to Admin/HR/Head HR/`recruiter.crypto`/`tl.crypto`); existing identifiers unchanged. An existing local DB needs `pnpm db:seed:vacancies` plus `update app.vacancy set priority_flag='URGENT'` for V-0002/V-0006 (the seed never edits existing rows). Next: S1.
- Done after the checkpoint: SEC-POS-09 limit, single list layout, header button in the column, band count «N активних, M неактивних» (see `docs/PROGRESS.md`).
- Carry-overs for V2b: optional partial index `vacancy_position_open_idx` in the V2b migration, positions in perf seed / `tests/perf/foundation.spec.ts`, `settings` messages out of the global provider.
- Test notes: positions writes limited 30/min/user (two e2e runs <1 min apart can 429); `--no-deps` e2e fails on the MFA-pending test after `pnpm test:api` (Newman revokes Admin sessions) — run `test:e2e` before `test:api`; Radix focus-restore quirk probably affects existing verticals dialogs (not touched).

## V2a checkpoint — 2026-11-09 (position catalog backend)

- Backend of ADR-013 done (T1 migration 0012/0013 + authz, T2 API/service); details in `docs/PROGRESS.md`. **Next: T3 UI** `/vacancies/positions` per `docs/ux/wireframes/position-catalog.md` (strings under `positions.*`, query key `['positions', {status, verticalId}]`, keep cached count on optimistic updates, `notFound` without `position.manage`, MFA redirect), then QA/E2E/screenshots, then V2b vacancy creation + TL «Запросити вакансію» (OPEN, D87/D89..D91).
- DB note: migration 0013 was edited before commit; the local ledger hash was updated by hand. Any other local DB that applied the earlier 0013 needs the same hash fix or a recreate. 0012 is unchanged.
- Newman now deletes its throwaway `Тест API %` positions after each run (loopback + demo-data guarded).

## Phase 2 V1 checkpoint — 2026-11-08 (vacancy list + detail complete locally)

- Branch `phase-2`. V1 = real scoped read slice; details and numbers in `docs/PROGRESS.md` (same date). All gates green and re-review APPROVED; committed as one `feat(vacancies)` commit.
- **DB note:** migration `0011` was edited before ever being committed (role-guarded revoke). Any local DB that already applied the old 0011 (dev, test, Codex's) fails `pnpm db:migrate` with a checksum mismatch → recreate it (`supabase db reset --local` → `db:migrate` → `db:provision:local` → `db:seed` → `db:seed:auth` → `db:seed:vacancies`) or update the stored hash. Mine was updated in place.
- Run order notes: sign-in limit 30/15 min — full E2E ≈ 13 sign-ins, Newman 4–7; don't run two full suites back to back. `pnpm build` before `test:api`/`test:screens`.
- Owner answers 2026-11-08 recorded as D79..D85 (PRD §14); V1.1 shipped search ≥ 3 chars + salary role-snapshot test. **V1.2 (2026-11-09) shipped D83** (switcher presets the filter; deep-linked `vacancy=` is never redirected). Owner also decided: TL request creates `OPEN` (D87), HR/Head HR land on their own polygraph screen (D88); open Q-167/Q-168/Q-169 (Q-168 blocks V2 creation). **Still to build from them:** role-based landing / TL «Запросити вакансію» (D84, Q-166 open), `DRAFT→CANCELLED` + `cancelled_at` with the status service (D82).
- **Next: V2** — position catalog + vacancy creation (D75..78: Admin/Head Recruiter manage catalog and assign TLs; recruiter-initiated vacancies may lack a TL; probation 30..90, default 90). Lock order: users before vacancies. Also: perf seed + Lighthouse/runtime/k6 for vacancy routes, move `settings` messages out of the global provider, NUL guard in users/audit search, V1-5.

## Phase 2 checkpoint — 2026-11-06 (vacancies started)

- Owner approved Phase 2 starting with vacancies and the original `UI FROM DESIGNER/` references. Phase 1 closure commit `68e3375` is pushed to `origin/phase-1`.
- First increment: real scoped list/search/filters and read-only vacancy details, with positions/vacancies/recruiter assignments and deterministic seed data. Plan/design are in progress; no vacancy implementation is marked complete yet.
- Owner confirmed Q-26, Q-48/Q-49 and Q-50 (D75–D78): scoped editing/catalog/TL assignment rules and probation 30–90 days, default 90, changed only by Admin/Head HR. First read increment remains in progress on `phase-2`; exact opening dates avoid the open Q-86 days-on-hold rule.
- Adding real vacancies activates vacancy-related ROLE-06/D24/D43 safety checks for deactivation/role removal; the first increment must fail closed before an open vacancy loses its responsible user.

## Closure checkpoint — 2026-11-06 (local Phase 1 complete)

- Local Phase 1 is complete. Foundation polish, MFA recovery/reset, actual protected HTTP 404, bounded audit keyboard navigation, lazy users virtualization, CI/local Supabase tooling and additive migration 0010 are implemented. Independent code/security/database/visual reviews approve the local implementation; all local combined gates pass.
- Phase 2 is not started. The next work is vacancies/candidates under PRD §15; wait for the owner's «go phase 2» before starting it.
- Fresh verification: lint, TypeScript, production build, **2,293 Vitest tests**, schema consistency, secret/dev-route scan and dependency audit pass. All initial JavaScript is ≤180 kB: users **166.10**, audit **166.41**, login **179.32** kB. Audit: zero production advisories, 48 reviewed tooling advisories.
- Fresh native runtime **5/5** and authenticated Lighthouse **10/10** pass on 2026-11-06 (`docs/perf/report-phase-1.md`). Runtime list/detail/write P95 ≤42.57/30.79/40.61 ms; desktop/mobile median LCP ≤508/1,100 ms, CLS 0; route interaction ≤64/160 ms, 100-row interaction 48/168 ms and warm navigation 65.7/118.5 ms. Lighthouse uses three samples per screen/device. Lab interaction is not field INP; hosted performance remains unverified.
- Fresh browser gates pass: default-order E2E **228 passed + one existing mobile hover skip**; public screenshot suite **52/52**; corrected dialog screenshot spec **2/2 on two repeated runs**. Do not use `--no-deps` across the whole suite; it removes required desktop-before-mobile mutation sequencing.
- Gallery: **274 Phase-1 PNGs plus four Foundation 404 captures**, 278 unique valid image links. Independent QA approves repeat determinism: 270 Phase-1 + four Foundation images match the old baseline; four desktop JSON/missing-record captures intentionally changed to a fixed backdrop and remain stable on repeat. Phase/latest PNG and HTML bytes match. Local visual review is approved; G-21/G-14 horizontal-scroll polish has an explicit nonblocking disposition.
- Newman: **289 requests / 1,679 assertions, zero failures**. OpenAPI/Postman generated twice with identical bytes. Final source formatting/lint/TypeScript pass after the test-only screenshot fixture correction.
- T7 tests/gallery, T8 Foundation performance and T9 applicable hardening/reviews are complete locally. The orchestrator records the reviewed closure commit and Ukrainian owner report. Remote CI execution and hosted verification remain separate evidence; no demo-data reset or deployment was performed.
- Boundaries: hosted Auth/Google/Frankfurt verification remains pre-deployment; candidate/vacancy volume and reassignment Phase 2–3; orphan Auth/rate-bucket cleanup Phase 6 jobs; backups/monitoring/final launch checks Phase 7. Telegram requires owner answers first. See `docs/phase-1-completion.md` and final security review.
- Owner demo: local `admin@demo` → «Налаштування» → «Користувачі та ролі» → user card/roles/invite; «Журнал» → filters/detail; «Профіль» → theme/security. Gallery: `screenshots/phase-1/index.html`. No new product question remains for this closure.

## Previous state — 2026-11-04

- **Working mode (owner):** one small slice end-to-end → commit → report → wait for «далі».
- **Working mode:** owner wants the team agents used (engineer → QA → code-reviewer + security → engineer fixes); orchestrator verifies, commits, reports in Ukrainian only.
- **Latest checkpoint — Codex team, gallery step C:** G-07/08/09/12 and optional/backup 2FA exits complete. Direct mobile destinations; lazy multi-filter sheet with atomic draft apply, URL/reload/Back preservation and desktop summaries; invalid-link recovery; ≥44 px touch targets. Optional «Пізніше» / backup «Скасувати» → `/profile`, required MFA/D63/backup aal2 unchanged; TOTP ignores late responses after unmount. All code/security/perf/UX/QA reviews APPROVED. Verified: lint, typecheck, 2,225 Vitest, build, initial-JS users 179.15/audit 179.28 kB, 205 unique E2E + 2 existing skips (two screenshot-helper failures fixed; focused 3/3), screens 36/36, Newman 285 requests/1,660 assertions. Galleries 206 PNG each. **Next: remaining gallery P3 polish, then T8/T9**; Phase 1 not complete.
- **Latest checkpoint — Codex, seed/demo timeline:** finished Claude's uncommitted seed changes after `26dee02`. Realistic extra-user emails, causal seed history 30.10–02.11 and Auth activation at invite acceptance; E2E/Postman fixtures and 60 screenshot pairs updated. DB engineer, QA, security and independent code review APPROVED. Verified: lint, typecheck, 2,209 Vitest, production build, all initial-JS gates (audit 179.19 kB), full E2E 203 passed + 2 existing mobile skips, screens 36/36, Newman 285 requests / 1,660 assertions. Galleries: 204 PNG each, linked and byte-identical across phase/latest. Existing 16.11 screenshot clock/sign-in dates remain intentional. No reset was needed in this session; QA confirmed the earlier reset is already applied (13 users, no old emails, 12 activation timestamps equal acceptance). **Next: gallery step C** (mobile P2 + optional 2FA escape). Phase 1 remains in progress.
- **T7 slice 4 done — Newman Auth; all 37 operations covered.** 285 req / 1,660 assertions; 7 confirms per run (≤ 4 runs / 15 min). T9 adds: magic-link timing equalisation, enrol rate-limit order. Owner: fully remote team → per-IP confirm limit unchanged.
- **T7 slice 3 done — Newman Users + Priorities.** 233 req / 1,363 assertions, refusal-only mutations (version 2147483647, self-target), `snapshot`/`sameAs` after-checks. Open: `resetUserMfa` expectedVersion (owner, Phase 2), malformed-id 400 vs 404 (T9).
- **T7 slice 2 done — byte-stable screenshots [SHOT-DET-01].** `settleRendering` + `--disable-partial-raster` + fixed sign-in times; no more `git checkout -- screenshots` after E2E — any screenshot diff now means a real UI change. Watch `settings-priorities.spec.ts:271` (one load flake).
- **T7 slice 1 done — Newman runner `pnpm test:api` [ADR-006].** Cases live in `tests/postman/cases/<tag>.json` (+ `tests/postman/tests/*.js`), merged by `scripts/postman-cases.ts`; run `pnpm build` first. Covered Profile, Verticals, Audit (66 req / 381 assertions). Each run uses 4 of the 30/15 min sign-in budget shared with E2E. Not covered: Auth, Users, Priorities. Open: S2 refine codes → `custom`; CI wiring; ADR-006 vs Sec-Fetch-Site rule.
- **T6 slice 15 done — «Свій період» draft follows URL navigation [STORY-AUD-2 edge].** Back/Forward, «Скинути фільтри», entity-history links reset the date draft + error to what a fresh load shows (render-time key compare, no effect); applying keeps typed dates; preset → «Свій період» prefills the preset range. Engineer → code review (should-fix applied: dead select logic removed, reset/prefill/soft-nav E2E). Verified: lint, typecheck, perf (audit 179.18 kB), audit spec 15/15 desktop + mobile. **T6 audit scope complete** except j/k row navigation (wireframe gap) and full virtualization.
- **T6 slice 14 done — «Показати новіші» bounded window [STORY-AUD-4].** `GET /audit` optional `direction=older|newer` + nullable `prevCursor` (mirror keyset, ASC + reverse, one SQL/page; cursor-only callers unchanged); client object pageParams `{cursor,direction}`, `maxPages: 2`, button above the list, measured scroll anchoring (Safari-safe), focus handoff, live region re-announces via keyed inner node; shared `Button` gained `aria-disabled:` styles. BA story → engineer → QA → code review (1 blocker fixed) → fixes. Verified: lint, typecheck, 2194 Vitest, all JS gates (audit **179.15 kB / 180 — ~0.85 kB headroom**, users 178.45, priorities 178.07), full E2E 169 + 2 skips before fixes, audit spec 14/14 desktop + mobile and users/priorities 49/49 after; galleries 128 images. Gap: j/k row navigation from wireframe §3.1 not built.
- **T6 slice 13 done — grouped multi-action audit filter + security view [STORY-AUD-2, D74, Q-158].** Codex built it; Claude's team finished: perf moved TZDate helpers to `server/audit/period.ts` (`server-only`) → `@date-fns/tz` out of the client graph (−1.6 kB); code review APPROVED, follow-ups applied (`selectedAuditActions`, single query-key source via `auditQuery(filters).queryKey`, always-mounted live region, Postman regenerated, `AUDIT_ACTION_COUNT`); QA bug fixed — first checked action scrolls into view in the mobile picker (WCAG 2.4.11). Verified: lint, typecheck, 2172 Vitest, all JS gates (audit **178.43 kB**, users 178.32, priorities 178.04), full E2E 163 + 2 existing skips, audit spec 11/11 desktop + mobile after fixes, screenshots 24/24; galleries 124 images, none missing. Security review `docs/security/review-phase-1-audit-action-filters.md`, perf `docs/perf/report-phase-1-audit-action-filters.md`.
- **T6 slice 12 done — UX polish P1–P5.** Menu is below the whole identity block; mobile cancel precedes confirm (48 px); shared `EmailText` wraps before `@`; global auto-hyphenation removed. Shared `captureScreen` handles document height and overflowing fixed-modal intrinsic height, checks width and restores the viewport in `finally`. Native 390×844 geometry is asserted separately. Engineer → QA → designer (29 fresh PNGs, APPROVED) → independent code review (APPROVED). Verified: 2123 Vitest, lint/TypeScript/build, all JS gates (audit 179.63 kB, users 178.28), 149 browser scenarios + 2 existing skips, public screenshot suite 24/24; both galleries 112 images, none missing. Actor filter is already committed/pushed as `651f949`; preexisting formatting isolated in `b56821d`. Reviews: `docs/ux/review-phase-1-settings-polish.md`, `docs/perf/report-phase-1-settings-polish.md`.
- **T6 slice 11 done — audit «Хто» searchable actor filter [STORY-AUD-2].** `GET /api/v1/audit/actors`, lazy combobox and record sheet, `actorId=system` excludes anonymous failed sign-ins. Activated-only picker, 44 px mobile clear, selected-actor announcement and canonical UUIDs. SEC-AAF-01 fixed: one reload per 30 s, even across unrelated successful chunk loads; unavailable storage rethrows. Pending searches cannot select stale options. Code + security APPROVED; full Vitest 2122 passed plus focused UUID regression, full E2E 155 passed + 2 existing skips; 12 refreshed `06-admin-audit-*` PNGs visually reviewed. Next slice 12: UX polish P1–P5 in `docs/ux/wireframes/settings-admin.md` §8.
- **T6 slice 10 done — «Пріоритети тімлідів» (STORY-ROLE-01-3, D5/D47/D73):** Claude engineer → Codex (after rate limit) → Claude team finished. Security APPROVED, code review fixes applied. Perf: audit 179.69 kB (0.31 kB headroom), priorities 177.57, users 177.70. Verified: lint, typecheck, 2100 vitest, full E2E 151 + 2 skips. Note: `settings-audit` real-rename E2E must run desktop before mobile (shared «Крипто» rename) — don't run both projects with `--no-deps` together.
- **T6 roles follow-ups done (after slice 9):** guarded `useAdoptUserVersion` (version adopted only with its state, never lowered) in roles / email / activation dialogs; `userCardMutationKey(id)` disables all card actions while any runs; change-email response carries `version`; roles dialog sticky mobile footer + `scroll-pb`; shared `RoleChips` (removed = muted, line-through, aria-atomic); sorted audit role lists; STORY-ROLE-01-1 edge case aligned (409 STALE_STATE). Code review fixes applied. Audit 179.99 kB unchanged.
- **T6 slice 9 done — deactivate / reactivate (STORY-ROLE-05-5, ADR-011):** Codex WIP finished by Claude's team; security APPROVED, code review fixes applied (blocker: audit booleans «Так/Ні»). Perf: users 178.13 kB, **audit 179.99 kB (~10 B headroom — T8 must free bytes before ANY audit-page change)**. GoTrue ordering probe passed (throwaway user).
- **Roles slice fc5063b independently re-reviewed by Claude's code-reviewer 2026-11-02: APPROVED** (37/37 role tests at the commit, tsc + eslint clean). Follow-ups (DONE in roles follow-up commit): #1 stale `version` after save — `setQueryData` with returned version in `edit-roles-dialog.tsx` onSuccess + disable «Змінити ролі» while the roles mutation is pending; #2 story STORY-ROLE-01-2 edge case text → «409 STALE_STATE → conflict toast + refetch»; #5 mobile sticky footer in the roles dialog (§1.9); nits: shared `RoleChips` (muted «Буде знято»), `queryKeys.settingsUsersAll()`, duplicate uk key selfAdmin, advisory-lock keys in one module, sorted audit role lists. T9: client handling of 401 `MFA_REQUIRED` (Alert + /mfa/verify) for all settings mutations; role integration fixtures leave committed rows.
- **T6 slice 8 done — roles editing [STORY-ROLE-01-1/01-2, D40/D45]:** resumed Claude's interrupted working tree. Shared `role-matrix.tsx`, lazy `edit-roles-dialog.tsx`, `PUT /api/v1/users/{id}/roles` with `expectedVersion`, add/remove summary and removal confirmation. D45 rejects own/last active ADMIN removal; accepted active holders only, advisory membership lock, pending invite → user → roles order, `NO KEY UPDATE` avoids cross-admin FK deadlocks. Role events + before/after audit are atomic. Drawer/list chips update optimistically with target-only rollback; assignment UUIDs normalize before diff/dedup. D43 open-work reassignment remains explicitly deferred to Phase 2–3. Code + security approved (`docs/security/review-phase-1-user-roles.md`); full Vitest 1998/1998, lint + production build/typecheck + perf:size green (users 178.06 kB, audit 179.94 kB). Browser scenarios 118 passed + 2 existing skips, six session setup cases passed; final-build role checks 12/12 and screenshots 24/24. Eight new `12-admin-user-roles-*` PNGs visually reviewed; phase/latest galleries each contain 76 images. Kept relevant drawer/invite/email screenshot updates, restored unrelated timestamp-only audit images.
- **T6 slice 7 done — «Змінити email» for never-activated users (D69, STORY-ROLE-05-7)**: ⋯ menu in the drawer header, `components/settings/change-email-dialog.tsx` (lazy), `PUT /api/v1/users/{id}/email` with `expectedVersion`. Code + security approved. Perf: users 178.03 kB, **audit 179.91 kB (0.09 kB headroom — free space before touching the audit page)**. Verified: lint, typecheck, 1961 vitest, full E2E 112 + 2 skips. Auth sign-in rate limit is 10 / 15 min per IP — back-to-back E2E runs hit 429, wait for the window.
- **T6 slice 6 done — invitation actions in the drawer** (resend / revoke / re-invite, D70; `components/settings/user-invite-actions.tsx`, `server/services/auth/invite-manage.ts`, POST `/api/v1/users/{id}/invite[/resend|/revoke]`, migration `0008_user_invite_latest_index`). Security approved, code review approved (nits fixed), perf: users 177.79 kB, **audit 179.59 kB (0.41 kB headroom)**.
- **Local demo DB reset 2026-11-02 (owner OK):** `supabase db reset --local` → `db:migrate` (0000–0008) → `db:provision:local` → `db:seed` → `db:seed:auth`. Ledger matches the checkout again; demo shows the invite-based user history.
- Docker Desktop must be started before tests (`pnpm test:db:up`); vitest crashes with `code.charCodeAt` stack noise when the test DB is down.
- **T6 slice 5 done — read-only user drawer** (`components/settings/user-drawer.tsx`, `user-status.tsx`, `components/ui/tabs.tsx`, APIs `GET /api/v1/users/{id}` and `/events`). Timeline reads `subject_type in ('app_user','user')` and `type like 'user.%'`, allowlist re-validation; no migration touches append-only rows. Local demo DB still has old seeded events (`user_role` subject) — only a fresh seed shows the new invite-based history (owner OK needed to reset). Perf users 177.78 kB, audit 179.57 kB.
- **T6 slice 4 done — «Запросити користувача» dialog** (lazy chunk, `components/settings/invite-user-dialog.tsx`): mockup look (`docs/ux/reference/settings/01-invite-user-dialog.webp`), PRD content; owner question **Q-155** (mockup extras: «Посада», «Базова роль», extra permissions, temp password — recommended: no). `app_user_email_uq` race → 409 `INVITE_PENDING`; `GLOBAL_ROLE_CODES` shared in `server/authz/types.ts`. Audit page now 179.47 kB (0.5 kB headroom) — T8 must free space before any audit-page addition.
- **T6 slice 3 done — «Користувачі та ролі» list** (`/settings/users`, `GET /api/v1/users`): search + single-select filters in the URL (API accepts multi), derived status (deactivated > activated > pending invite valid/expired > revoked), roles via shared `sortRoles`/`useRoleLabel`, 2FA from view `app.auth_mfa_totp` (migration `0007`, also `app_user_list_idx` uk-collation keyset), id-only cursor, total only on the first page. Admin now lands on Users. Vertical «Користувачі» count = status «Активний» only (invitees excluded) and links to `/settings/users?status=ACTIVE&vertical=…`. Seed: expired invitee now has its RECRUITER · Гемблінг role (run `pnpm db:seed`). Verified: lint, typecheck, 1874 vitest, E2E 72 + 2 skips, perf users 175.5 kB / audit 179.07 kB. Screenshots `08-admin-users-list-*` (sign-in times rewritten to fixed values in the spec).
- **PERF-04 initial-JS gate GREEN** (`e251de6` + review fixes `5be02ea`): deferred shell menus, in-house rail tooltip, Intl Kyiv dates. Shell 166.2 kB, audit 178.95 (1 kB headroom — watch it), all routes pass `perf:size`. Report: `docs/perf/report-phase-1-deferred-menus.md`. Local demo DB was reset on owner request; statistics-tabs mockups stored in `docs/ux/reference/statistics/` (Phase 4 input).
- **Full E2E on `6ebaa9a` (2026-11-03):** 171 passed + 2 known desktop-only skips (4.8 min), after a fresh `pnpm build`.
- **Claude verified Codex's `a92f0fc` + `1030ba0`** (lint, typecheck, 1711 unit, 149 integration, build) and fixed E2E infra in the following commit: `e2e-sessions` setup signs each demo user in once (`.playwright-auth/`, gitignored); `settings-*` specs run last in `e2e-admin-desktop` → `e2e-admin-mobile` (workers 1). Full E2E 58/58, screenshots unchanged. Each full run uses ~8 sign-ins of the 30 / 15 min per-IP limit — wait for the next window on 429.
- **Latest checkpoint — Codex, small T8 import optimization:** added `@tanstack/react-query` to the existing Next.js import optimization list. The original shell/menu implementation is retained. Performance engineer investigated and implemented; QA added keyboard/focus navigation tests and tablet/mobile screenshots; code reviewer approved. No dependency, permission or data changes.
- **Verified on latest checkpoint:** clean production build (includes lint/TypeScript), 1,860 unit/integration tests; full E2E 52 passed + 6 existing mobile-vertical skips; screenshot suite 24/24. Added 4 navigation PNGs (`07-admin-navigation-open-{tablet|mobile}-{light|dark}.png`); galleries `screenshots/phase-1/index.html` and `screenshots/latest/index.html` contain 32 images each with no missing files. QA visually inspected tablet/mobile in both themes. Independent code review approved.
- **Previous checkpoint `a92f0fc` — T6 slice 2:** Admin aal2-only audit list/detail, URL filters, before/after sheet, vertical history links, OpenAPI/Postman and migration `0006`. Reviewed; 50 E2E passed + 6 existing mobile-vertical skips; screenshot suite 24/24, 28 gallery images per directory. Full T6/Phase 1 remain in progress; Newman runner belongs to T7.
- (Superseded — gate now green) Perf gate was RED: actual initial JavaScript including ancestor layouts: shell 186.72 kB, audit 205.05, verticals 193.31, profile 194.28, settings 189.60 (180 kB cap). Shell was 188.02 before this slice. Latest measurements: `docs/perf/report-phase-1-query-imports.md`; earlier audit analysis: `docs/perf/report-phase-1-settings-audit.md`. Next CLI route numbers omit some parent-layout chunks; do not use them as proof of PERF-04.
- **Audit scope still pending:** j/k row navigation (wireframe §3.1), full virtualization (window ≤100, back/forward both work since STORY-AUD-4). Searchable activated-user/system actor picker is done (`651f949`). Explicit API date ranges are capped at 366 days; absent boundaries remain uncapped with bounded output. Retention jobs remain later work.
- **T6 slice 1 done** `b7520c6`: `/settings` frame + «Вертикалі» (list, create, rename), Admin lands on Налаштування. Verified: lint, typecheck, 1680 unit, 142 integration, build, 37 E2E.
- Notes from slice 1: protected pages under `(app)` return a soft 404 (status 200 + «Сторінку не знайдено») because `(app)/loading.tsx` streams; APIs return real 404. Flaky under full-suite load: `tests/unit/auth/supabase-identity.test.ts` «bounds a hanging JWKS request» (passes alone) → T9.

- Branch `phase-1` pushed to `origin`. T1–T5 done and reviewed; settings wireframes `docs/ux/wireframes/settings-admin.md`; owner decisions D69/D70 (Q-153/154).
- Verified on `bb620e8`: lint, typecheck, 1674 unit, 132 integration, build (103 kB shared JS), 34 E2E (incl. signed-in shell specs on local Supabase).
- Known leftovers:
  - **CI:** signed-in `tests/e2e/shell.spec.ts` needs Supabase Auth; CI has placeholder keys → add `supabase start` + migrate + seed to the CI job (devops, T9) — CI red until then.
  - Local Supabase still runs `max_enrolled_factors = 10` until `supabase stop && supabase start`.
  - Event `subjectType` mixed: profile writes `'user'`, invite/MFA `'app_user'` — unify in T6.
  - Bug (Minor): server 400 field error on profile name form lost (form remounts via `key` on optimistic update) — fix with a test.
  - E2E sign-in helper: same-user sign-ins must not run in parallel; `/auth/confirm` 30/15 min per IP.
  - `@axe-core/playwright` not installed (needs approval as new dev dependency).

## Next steps (in order)

1. **Next:** remaining P3 batches from `docs/ux/review-phase-1-gallery.md`. A/B/C complete; seed timeline verified; G-07/08/09/12 and optional/backup 2FA exits closed. Galleries: 206 PNGs. Users 179.15 / audit 179.28 kB of 180. Then T8 perf gates, T9 security/carry-overs and Phase-1 report. T9 includes settings 404 HTTP 200 (VIS-02) and Newman CI wiring with local Supabase. Seed reset already applied 2026-11-03 (owner OK); older checkouts need `supabase db reset --local` → `db:migrate` → `db:provision:local` → `db:seed` → `db:seed:auth` for the renamed extras; re-seeding alone duplicates old email-derived IDs.
2. **T7** QA: full phase-1 E2E, Newman, screenshots → `screenshots/phase-1/` + `index.html` + `screenshots/latest/`.
3. **T8** perf gates for phase-1 screens.
4. **T9** carry-overs: CI Supabase job, CI SHA pins, `pnpm audit`, Drizzle drift, `format:check`, secret grep, DG-03 storage test, hosted Supabase config drift (A04, B06, C06, D03, H04, I03, R03), SEC-CORE-13/14.
5. Phase-1 report to owner, wait for "go phase 2".

## Environment notes (Windows)

- pnpm via `corepack pnpm …`; Docker Desktop must be running (`supabase start` stack + `docker compose -f docker-compose.test.yml` test DB on PG 17.11).
- Never print `.env` or full `supabase status`. Seed/test tooling refuses non-local / non-demo databases.
- Codex is the owner's fallback when Claude is rate-limited: on return, verify its work (tests), commit a checkpoint, send through code-reviewer. `AGENTS.md`/`.codex` only point to `CLAUDE.md`.

## Archived 2026-12-05 ? before M8-A merge / B integration

# Handoff — current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify current GitHub state before continuing.

## Checkpoint — 2026-12-05 (Codex, M8-A local gates complete)

Owner requested Phase 2 continuation at M8 and explicitly authorized necessary work. Existing autonomous Phase 2/green-CI merge authorization persists; at most two open PRs, merge commits. No Phase 3 or VAC-01-2 B authorization. Preserve persistent data and stopped trees.

- **M7 COMPLETE.** Main `56d482d`, hosted run `47335621232` verified SUCCESS before M8. Do not repeat completed M7 work.
- **M8-A source complete/reviewed**, `D:/orca/recruiting-app/m8-detail`, branch `tolkyu/m8-detail`, draft PR #31. Implementation `c73ecfd`; runtime/captures checkpoint `0bf17fb`; final QA evidence extends it. Full-width detail/pending, xl 1:1.6 grid/gap24, readable content; inspector/actions/permissions/strings unchanged.
- Engineer98 units, independent code5 and security24 cases PASS; static/typecheck/build exit0 and all route JS caps PASS (card167.7 kB gzip). Product source remains frozen at the original artifact `roLnFUaaaaUX_gJJcFyMg`.
- **SERVER BLOCK RESOLVED BY OWNER:** automatic approval rejected local server starts. Owner manually started exact artifact on3100/PID18592; it remains running and must not be stopped by an agent. Do not retry another launch path. No3101 needed by this selected scope.
- Geometry9/9 PASS after one test-only ZWJ fixture repair/canonical schema guard. Original500 retained. Names/keyboard supplement PASS: bounded names <=120 chars, 40 real Tab-focus checks at320/390/720/1024/1440. Initial sr-only-radio hit-test assumption corrected to painted label with2pxfocus outline; no product fix.
- **QA matrix44 whole files/1276 unique cases.** All1276 completed=1182PASS/94declaredconditionalSKIP; zero missing/duplicate/unresolved failed cases. Desktop398/5, mobile363/40, requestdesktop209/26, requestmobile212/23 (PASS/SKIP). Use saved per-case ledger, never repeat passes. The original32/37-file inventories were expanded for default inspector consumers. See [QA](qa-m8-a.md); collection is not execution.
- **13 changed PNGs**, latest pairs match; gallery regenerated. Independent visual PASS covers initial11 and two private-state appendix images. Private CANCELLED image is a visible-DTO fixture, not an actual transition proof. [UX](ux/review-m8-a.md).
- Scoped runtime/performance observations PASS in short readiness windows, with explicit limits; no speedup/general CLS/latency claim. Actual browser zoom and physical-phone checks remain owner-run. [Source review](review-m8-a.md), [performance](perf/review-m8-a.md).
- Hosted draft CI `47503721228` on `0bf17fb` passed static/tests/secrets/quality; browser/performance jobs skipped by draft policy. Final documentation checkpoint needs fresh checks, then ready/full hosted CI before merge. Local slice gates pass within documented limits; no merge/deploy/whole-M8 acceptance yet.
- **M8-B active:** isolated `D:/orca/recruiting-app/m8-positions`, branch `tolkyu/m8-positions`, R1 pushed `1a86530`. R2 layout implementation follows a seven-size temporary prototype PASS (initial axe0, ordinary/forward/reverse focus reachable, single scrollport/fallback). Fresh React build/runtime remains unrun. B root lease `codex-m8-positions-20261205`; no third PR while #28/#31 open. C visual inspection follows [plan](ux/m8-implementation-plan.md). C1-R2-B stays separate/unexposed; verify its live branch. Hydration draft PR #28 `df2512a` retains its failed original maximum-CLS gate. No new changes to those streams.

## Next

1. Do not repeat the completed1276-case local union. Final QA report/per-file ledger is stable. Publish final evidence, wait latest draft checks green, then run full hosted checks before merge. Native PowerShell scripts were disabled; direct CLI/inline atomic lock is supported without policy changes.
2. Resolve unexpected failures with retained originals and at most two repairs per failure. At cohort boundaries serialize auth `/me` and save refreshed private cookies on200; renew only named401 fixtures, normal Admin TOTP before pending aal1. Never reset/reseed/delete rate-limit rows.
3. Review/build/measure B-R2 under shared lock and validate its actual React implementation. Owner manually starts servers because automatic approval rejected launches; never stop owner18592 without explicit handoff. B will require an owner-started fresh artifact before browser acceptance. No M9/Phase3 advance.

## Resources

- Root checkout lease `codex-m8-runtime-20261205` remains active during resumed work. Shared file lock `D:/recruiting-wt/.integration.lock` is atomically created per bounded phase and released afterwards. Never steal it.
- Owner server18592/3100 preserved. Ignored `.next`, `.cache/m8-*`, `.playwright-auth`, `.env` hold local runtime/private evidence. Persistent Supabase55322 preserved; disposable55332 unused; migration0018 reserved.
- An earlier QA worker hit a usage limit; a new bounded QA worker resumed saved results. No source/product escalation or repeated passing suite. At most two active workers/no nesting; usage/cost unknown.
- Original M7 dirty source/~876 PNGs, candidate WIP and unrelated larvacean D137 document untouched.

## Archived 2026-12-05 - before B actual170 and C combined readiness

# Handoff ? current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify current GitHub state before continuing.

## Checkpoint ? 2026-12-05 (Codex, A merged / B combined build ready)

Owner resumed M8 and authorized continued Phase2 work, including retrying the same specialist models. Retain Sol Medium ordinary roles / Sol High security, at most two active workers, no nesting. Existing autonomous green-CI Phase2 merge authorization persists; merge commits, at most two open PRs. No deployment, Phase3 or VAC-01-2 B advance.

- **M8-A MERGED:** PR31, merge `284d5d3`, final head `2dcacd2`; all13 full hosted jobs SUCCESS in run `47529451783`. Post-merge main run `47531369354` is in progress at this checkpoint. A local union1276=1182PASS/94declaredconditionalSKIP, zero missing/duplicate/unresolved failures. Never repeat those passes. Source/code/security,13-image visual review,40keyboard supplement and bounded performance observations PASS within documented limits. [QA](qa-m8-a.md), [UX](ux/review-m8-a.md).
- **M8-B source complete:** `D:/orca/recruiting-app/m8-positions`, branch `tolkyu/m8-positions`; R1 `1a86530`, R2 `8c9cacf`, geometry regression `2df1a6f`. Mobile one-scrollport plus separate flow footer, coarse44px actions and12px catalog cards. Source/code/security/performance reviews PASS;47 focused units/static gates PASS. Confirmed local group-title overflow repaired and independently verified. No behavior/auth/cache changes.
- **A integrated into B:** conflict-free merge `5136687`; four B product/test files byte-identical to `2df1a6f`. Fresh combined production build and size exits0; artifact `hdkvuI4jsm-fYpZuz0us2`. Earlier B-only artifact `WnvZD_uSc2cJEFY_J_DpC` is superseded for acceptance. Logs `.cache/m8b-runtime/combined-{build,size}.log`.
- **Runtime B pending:** exact170-ID runner/config/ledger prepared in ignored `.cache/m8b-qa-run`; no actual B browser execution. Seven serial batches: geometry36+positions17+screens30 per desktop/mobile, plus4admin-related. Temporary seven-size DOM prototype and worst-name fixes passed on A, but are not B React acceptance. [B checkpoint](m8-b-checkpoint.md), [QA](qa-m8-b.md).
- **Manual server switch required:** automatic launch approval rejected both launch forms (`blocked by policy`); do not bypass/retry another launch method. Owner started A on3100/PID18592. Owner has now been told the combined B build is ready and given the same start command from B cwd. At last observation A18592 still listened; do not stop it. Verify exact B public build manifest before root GO. Pending user response is not authorization to infer a completed switch.
- Actual browser zoom / physical phone remain owner checks. Hydration draft PR28 retains original CLS failure; no acceptance claim. M8-C inspected10 images: one confirmed mobile request-footer height44px versus48px policy. Isolated local C repair is active in `D:/orca/recruiting-app/m8-request-actions`, branch `tolkyu/m8-request-actions`, lease `codex-m8c-request-20261205`; B artifact is unchanged. [C review](ux/review-m8-c.md). C1-R2-B remains separate/unexposed.

## Next

1. Monitor A post-merge CI and B draft PR32, head `79b4db8`, draft run `47532031966`; both runs were in progress at this checkpoint. The two open PR slots are occupied by28/32. No C PR until a slot is free.
2. Verify owner-started B artifact, then execute the170-case matrix serially under bounded shared lock. Preserve failures and count at most two repairs per failure; never repeat successful IDs. Renew only named401 fixtures, keep private cookies out of reports. No reset/reseed/rate-limit deletion.
3. Actual B geometry/dialog/focus/denial/navigation, lean captures/independent UX and scoped runtime performance remain required before F10/B acceptance. Then inspect M8-C against its bounded visual plan. No M9 advance.

## Resources

- B checkout lease `codex-m8-positions-20261205`; A lease `codex-m8-runtime-20261205` released after confirming its clean merged checkpoint. Owner A server18592 is untouched. Assigned workers share disjoint files. Release only after clean published checkpoint.
- Shared `D:/recruiting-wt/.integration.lock`: atomic bounded build/browser ownership, never steal. No lock retained after combined build. No parallel heavy work.
- Persistent Supabase55322, original M7 dirty source/~876PNGs, candidate WIP and unrelated larvacean D137 document preserved. Disposable55332 unused. Private `.env`, `.playwright-auth`, `.cache` remain ignored.
- Token/cost totals unknown. No speedup claim, thresholds weakened, repeated full local CI or deployment.

## Archived 2026-12-05 - B merged and C manual runtime pending

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify current GitHub state before continuing.

## Checkpoint - 2026-12-05 (Codex, B local gates complete / C combined build ready)

Owner resumed M8 and authorized continued Phase2 work, including retrying the same specialist models. Retain Sol Medium ordinary roles / Sol High security, at most two active workers, no nesting. Existing autonomous green-CI Phase2 merge authorization persists; merge commits, at most two open PRs. No deployment, Phase3 or VAC-01-2 B advance.

- **M8-A MERGED:** PR31, merge `284d5d3`, final head `2dcacd2`; all13 full hosted jobs SUCCESS in run `47529451783`. Post-merge main run `47531369354` independently verified all13 SUCCESS on2026-12-05 16:34UTC. A local union1276=1182PASS/94declaredconditionalSKIP, zero missing/duplicate/unresolved failures. Never repeat those passes. Source/code/security,13-image visual review,40keyboard supplement and bounded performance observations PASS within documented limits. [QA](qa-m8-a.md), [UX](ux/review-m8-a.md).
- **M8-B source complete:** `D:/orca/recruiting-app/m8-positions`, branch `tolkyu/m8-positions`; R1 `1a86530`, R2 `8c9cacf`, geometry regression `2df1a6f`. Mobile one-scrollport plus separate flow footer, coarse44px actions and12px catalog cards. Source/code/security/performance reviews PASS;47 focused units/static gates PASS. Confirmed local group-title overflow repaired and independently verified. No behavior/auth/cache changes.
- **A integrated into B:** conflict-free merge `5136687`; four B product/test files byte-identical to `2df1a6f`. Fresh combined production build and size exits0; artifact `hdkvuI4jsm-fYpZuz0us2`. Earlier B-only artifact `WnvZD_uSc2cJEFY_J_DpC` is superseded for acceptance. Logs `.cache/m8b-runtime/combined-{build,size}.log`.
- **Actual B170/170 PASS:** desktop83/mobile83/admin-related4, all seven batch exits0, zero skips/failures/missing/unexpected/duplicates or repeated IDs. Root independently reconciled raw cases. Geometry72 includes initial axe, both44px dimensions, single scroll mode/footer separation, ordinary scroll, Tab both directions, dialog lock/return and canonical maximum names. Only named pending-MFA401 fixture renewed; no reset/reseed. [QA](qa-m8-b.md).
- **Six B captures + independent visual PASS:** five initial states and one ordinary-scrolled inactive mobile state showing Activate, all matching latest copies; initial inactive image preserved privately. Gallery regenerated. Mocked-SSR capture418 is retained as a fixture limitation, not a real hydration pass. [UX](ux/review-m8-b.md).
- **Bounded B runtime observations complete:** real SSR and post-hydration300-row GET fixture at390/768/1440 had no page/HTTP errors, no horizontal overflow and correct native scrolling. Original detached-SSR fixture418 causally isolated; original+first visibility-event timeout retained, second harness repair PASS. Two repairs exhausted for diagnostic M8B-PERF-HYDRATION-1. Large synthetic7-to300 desktop cumulative shifts0.605642/0.461592 retained; no controlled baseline, general CLS/capacity/comparative acceptance or speedup claim. Full hosted performance gate remains required; no threshold waived. [Performance](perf/review-m8-b.md).
- **C combined build ready:** `D:/orca/recruiting-app/m8-request-actions`, branch `tolkyu/m8-request-actions`, source `78e99cb`, B integration `8414b5b`, checkpoint `0dc7e22`. Only PROGRESS conflict resolved by retaining both records; four B source/test files and C request form remain byte-identical to their reviewed versions.59units/typecheck/lint/format PASS. Fresh combined artifact `DFu8T3DkqpeEbrYjP4Zcd`, build/config/size exits0 at19:24UTC; request162.12kB gzip/180kB, positions163.71kB. Old standalone C artifact superseded.
- **C runtime pending:** exact64 IDs collected in four17/15 desktop/mobile batches; guarded `.cache/m8c-qa-run` prepared, no C cases executed. Owner asked to switch B to C manually, then verify exact C manifest200 before GO. No owner server stopped or agent launch attempted. Automatic launch approval rejected starts (`blocked by policy`); never bypass/retry another launch method.
- Actual browser zoom / physical phone remain owner checks. Hydration draft PR28 retains original CLS failure; no acceptance claim. C1-R2-B remains separate/unexposed; no M9 or Phase3 advance.

## Next

1. Publish final B evidence, wait latest draft checks green, mark ready and monitor all full hosted gates before authorized merge commit. Previous draft `fd5a817`/run `47532311236` passed static/tests/secrets/quality but skipped runtime jobs. Two open PRs remain28/32; no C PR until a slot is free.
2. Never repeat completed B170 or A1276 local cases. After owner switch, bind C runner to exact combined artifact and run64 serially, plus48px/40px/footer-focus geometry and three lean changed request captures/UX. Source unchanged through documentation merges does not require repeated passing suites.
3. Preserve original failures, exact per-case ledgers and repair counts; renew only named401 fixtures. No reset/reseed/rate-limit deletion. C integration/full hosted gates remain before whole-M8 acceptance; no deployment.

## Resources

- B checkout lease `codex-m8-positions-20261205`, C lease `codex-m8c-request-20261205`; A lease released after clean merged checkpoint. Owner last served B/PID17328; C switch requested. Assigned workers share disjoint files. Release only after clean published checkpoint.
- Shared `D:/recruiting-wt/.integration.lock`: atomic bounded build/browser ownership, never steal. No lock retained after combined build. No parallel heavy work.
- Persistent Supabase55322, original M7 dirty source/~876PNGs, candidate WIP and unrelated larvacean D137 document preserved. Disposable55332 unused. Private `.env`, `.playwright-auth`, `.cache` remain ignored.
- Token/cost totals unknown. No speedup claim, thresholds weakened, repeated full local CI or deployment.

## Archived 2026-12-06 - before C-R1 corrected runtime readiness

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify current GitHub state before continuing.

## Checkpoint - 2026-12-05 (Codex, B merged / C manual runtime pending)

Owner resumed M8 and authorized continued Phase2 work, including retrying the same specialist models. Retain Sol Medium ordinary roles / Sol High security, at most two active workers, no nesting. Existing autonomous green-CI Phase2 merge authorization persists; merge commits, at most two open PRs. No deployment, Phase3 or VAC-01-2 B advance.

- **M8-A MERGED:** PR31, merge `284d5d3`, final head `2dcacd2`; all13 full hosted jobs SUCCESS in run `47529451783`. Post-merge main run `47531369354` independently verified all13 SUCCESS on2026-12-05 16:34UTC. A local union1276=1182PASS/94declaredconditionalSKIP, zero missing/duplicate/unresolved failures. Never repeat those passes. Source/code/security,13-image visual review,40keyboard supplement and bounded performance observations PASS within documented limits. [QA](qa-m8-a.md), [UX](ux/review-m8-a.md).
- **M8-B MERGED:** PR32, final head `76758d6`, merge `e02f251`,19:50:33UTC. Full hosted run `47560412476` independently verified all13 SUCCESS, no skips/failures, current head matched and reviews/comments empty before authorized merge commit. Post-merge main run `47561906460` on `e02f251` is in progress. Mobile one-scrollport/flow footer, coarse44px actions,12px cards; source/code/security/performance reviews and47 units/static/build/size PASS. No handler/auth/cache changes.
- **A integrated into B:** conflict-free merge `5136687`; four B product/test files byte-identical to `2df1a6f`. Fresh combined production build and size exits0; artifact `hdkvuI4jsm-fYpZuz0us2`. Earlier B-only artifact `WnvZD_uSc2cJEFY_J_DpC` is superseded for acceptance. Logs `.cache/m8b-runtime/combined-{build,size}.log`.
- **Actual B170/170 PASS:** desktop83/mobile83/admin-related4, all seven batch exits0, zero skips/failures/missing/unexpected/duplicates or repeated IDs. Root independently reconciled raw cases. Geometry72 includes initial axe, both44px dimensions, single scroll mode/footer separation, ordinary scroll, Tab both directions, dialog lock/return and canonical maximum names. Only named pending-MFA401 fixture renewed; no reset/reseed. [QA](qa-m8-b.md).
- **Six B captures + independent visual PASS:** five initial states and one ordinary-scrolled inactive mobile state showing Activate, all matching latest copies; initial inactive image preserved privately. Gallery regenerated. Mocked-SSR capture418 is retained as a fixture limitation, not a real hydration pass. [UX](ux/review-m8-b.md).
- **Bounded B runtime observations complete:** real SSR and post-hydration300-row GET fixture at390/768/1440 had no page/HTTP errors, no horizontal overflow and correct native scrolling. Original detached-SSR fixture418 causally isolated; original+first visibility-event timeout retained, second harness repair PASS. Two repairs exhausted for diagnostic M8B-PERF-HYDRATION-1. Large synthetic7-to300 desktop cumulative shifts0.605642/0.461592 retained; no controlled baseline, general CLS/capacity/comparative acceptance or speedup claim. Full hosted performance gate remains required; no threshold waived. [Performance](perf/review-m8-b.md).
- **C combined build ready:** `D:/orca/recruiting-app/m8-request-actions`, branch `tolkyu/m8-request-actions`, source `78e99cb`, B integration `8414b5b`, checkpoint `0dc7e22`, merged-main sync `6299df8`. Only PROGRESS conflicts resolved by retaining both records. Complete app/components/lib/server/messages/package/lock/config diff versus built `0dc7e22` is empty after main sync; versus main only the two request classes differ. No rebuild or passing suite repeated for docs/images integration.59units/typecheck/lint/format PASS. Exact artifact `DFu8T3DkqpeEbrYjP4Zcd`, build/config/size exits0; request162.12kB gzip/180kB, positions163.71kB. Old standalone C artifact superseded.
- **C runtime pending:** exact64 IDs collected in four17/15 desktop/mobile batches; `.cache/m8c-qa-run` bound to exact artifact/head, guarded runner plus real-SSR geometry/capture helper prepared, no C cases executed. Root added full header/footer/horizontal bounds and center/edge hit tests before runtime; syntax PASS. Owner asked to switch B to C manually; C manifest still404 at19:52UTC, so no GO. No owner server stopped or agent launch attempted. Automatic launch approval rejected starts (`blocked by policy`); never bypass/retry another launch method.
- Actual browser zoom / physical phone remain owner checks. Hydration draft PR28 retains original CLS failure; no acceptance claim. C1-R2-B remains separate/unexposed; no M9 or Phase3 advance.

## Next

1. Monitor B post-merge main run `47561906460`; PR32 is merged after full13 SUCCESS. Publish C as a draft in the now-free slot beside PR28; keep draft until actual C runtime/visual gates complete. Verify live PR count before creation. Do not confuse earlier draft CI runtime skips with full hosted acceptance.
2. Never repeat completed B170 or A1276 local cases. After owner switch, bind C runner to exact combined artifact and run64 serially, plus48px/40px/footer-focus geometry and three lean changed request captures/UX. Source unchanged through documentation merges does not require repeated passing suites.
3. Preserve original failures, exact per-case ledgers and repair counts; renew only named401 fixtures. No reset/reseed/rate-limit deletion. C integration/full hosted gates remain before whole-M8 acceptance; no deployment.

## Resources

- B checkout lease `codex-m8-positions-20261205`, C lease `codex-m8c-request-20261205`; A lease released after clean merged checkpoint. Owner last served B/PID17328; C switch requested. Release B/C leases after this clean published checkpoint, then reacquire before future writes; never steal another owner's lease.
- Shared `D:/recruiting-wt/.integration.lock`: atomic bounded build/browser ownership, never steal. No lock retained after combined build. No parallel heavy work.
- Persistent Supabase55322, original M7 dirty source/~876PNGs, candidate WIP and unrelated larvacean D137 document preserved. Disposable55332 unused. Private `.env`, `.playwright-auth`, `.cache` remain ignored.
- Token/cost totals unknown. No speedup claim, thresholds weakened, repeated full local CI or deployment.

## Archived before M8-C local acceptance - 2026-12-06

# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify current GitHub state before continuing.

## Checkpoint - 2026-12-06 (Codex, C-R1 built / corrected runtime restart pending)

Owner resumed M8 and authorized continued Phase2 work, including retrying the same specialist models. Retain Sol Medium ordinary roles / Sol High security, at most two active workers, no nesting. Existing autonomous green-CI Phase2 merge authorization persists; merge commits, at most two open PRs. No deployment, Phase3 or VAC-01-2 B advance.

- **M8-A MERGED:** PR31, merge `284d5d3`, final head `2dcacd2`; all13 full hosted jobs SUCCESS in run `47529451783`. Post-merge main run `47531369354` independently verified all13 SUCCESS on2026-12-05 16:34UTC. A local union1276=1182PASS/94declaredconditionalSKIP, zero missing/duplicate/unresolved failures. Never repeat those passes. Source/code/security,13-image visual review,40keyboard supplement and bounded performance observations PASS within documented limits. [QA](qa-m8-a.md), [UX](ux/review-m8-a.md).
- **M8-B MERGED:** PR32, final head `76758d6`, merge `e02f251`. Full hosted run `47560412476` and post-merge main run `47561906460` independently verified all13 SUCCESS. Mobile one-scrollport/flow footer, coarse44px actions,12px cards; source/code/security/performance reviews and47 units/static/build/size PASS. No handler/auth/cache changes.
- **A integrated into B:** conflict-free merge `5136687`; four B product/test files byte-identical to `2df1a6f`. Fresh combined production build and size exits0; artifact `hdkvuI4jsm-fYpZuz0us2`. Earlier B-only artifact `WnvZD_uSc2cJEFY_J_DpC` is superseded for acceptance. Logs `.cache/m8b-runtime/combined-{build,size}.log`.
- **Actual B170/170 PASS:** desktop83/mobile83/admin-related4, all seven batch exits0, zero skips/failures/missing/unexpected/duplicates or repeated IDs. Root independently reconciled raw cases. Geometry72 includes initial axe, both44px dimensions, single scroll mode/footer separation, ordinary scroll, Tab both directions, dialog lock/return and canonical maximum names. Only named pending-MFA401 fixture renewed; no reset/reseed. [QA](qa-m8-b.md).
- **Six B captures + independent visual PASS:** five initial states and one ordinary-scrolled inactive mobile state showing Activate, all matching latest copies; initial inactive image preserved privately. Gallery regenerated. Mocked-SSR capture418 is retained as a fixture limitation, not a real hydration pass. [UX](ux/review-m8-b.md).
- **Bounded B runtime observations complete:** real SSR and post-hydration300-row GET fixture at390/768/1440 had no page/HTTP errors, no horizontal overflow and correct native scrolling. Original detached-SSR fixture418 causally isolated; original+first visibility-event timeout retained, second harness repair PASS. Two repairs exhausted for diagnostic M8B-PERF-HYDRATION-1. Large synthetic7-to300 desktop cumulative shifts0.605642/0.461592 retained; no controlled baseline, general CLS/capacity/comparative acceptance or speedup claim. Full hosted performance gate remains required; no threshold waived. [Performance](perf/review-m8-b.md).
- **C combined build ready:** `D:/orca/recruiting-app/m8-request-actions`, branch `tolkyu/m8-request-actions`, source `78e99cb`, B integration `8414b5b`, checkpoint `0dc7e22`, merged-main sync `6299df8`. Only PROGRESS conflicts resolved by retaining both records. Complete app/components/lib/server/messages/package/lock/config diff versus built `0dc7e22` is empty after main sync; versus main only the two request classes differ. No rebuild or passing suite repeated for docs/images integration.59units/typecheck/lint/format PASS. Exact artifact `DFu8T3DkqpeEbrYjP4Zcd`, build/config/size exits0; request162.12kB gzip/180kB, positions163.71kB. Old standalone C artifact superseded.
- **Old C runtime retained, superseded for acceptance:** owner served `DFu8T3DkqpeEbrYjP4Zcd`. Loaded geometry4/4 and20 focus checks PASS. Matrix stopped at2PASS/2FAIL/60unrun; both failures occurred on writes. Read-only DB probe PASS; one schema-invalid POST with expected Origin3100 returned403 `CSRF_FORBIDDEN`. `.env` defaults APP_URL3000; the shortened launch relied on inherited shell variables. No CSRF/client-Origin spoof or permission bypass. Original logs/stop ledger remain in `.cache/m8c-qa-run`.
- **C-R1 source corrected:** reviewer found44px request-loading placeholders versus48px loaded actions, violating F9/G20 parity2px. Commit `ebafdde` adds optional mobileHeight44|48 with unchanged default44; only REQUEST_BUTTONS selects48.31 existing skeleton units/static gates and18 real-render default/create/edit/legacy scenarios PASS with identical default HTML. Focused code review APPROVED source only. Product repair C-R1 attempt1; native parity remains required. [Review](review-m8-c.md).
- **Corrected runtime built separately:** `D:/orca/recruiting-app/m8-request-runtime`, branch `tolkyu/m8-request-runtime`, source `ebafdde`, artifact `kJ86yfHuK3V-MkUI_Ooa6`. Build/config/size exits0 at2026-12-06 00:17UTC; request162.11kB gzip/180kB, all route caps PASS. Built with APP_ENV=test, APP_URL=http://localhost:3100, AUTH_GOOGLE_ENABLED=false. Old source checkout `.next` and owner server were not rebuilt/stopped. Logs/result in runtime checkout `.cache/m8c-r1-runtime`.
- **Corrected C acceptance pending owner restart:** PR33 stays draft. `.cache/m8c-r1-qa-run` in the source checkout retains the same64 IDs, bound to kJ86/ebafdde, with old history untouched and repair counters carried. The two old passes are explicitly superseded because source and runtime configuration changed. New target manifest still404 at00:26UTC; no R1 live tests or screenshots. Owner received full startup block for the runtime checkout, including all three variables. Automatic launch review rejected starts (`blocked by policy`); never retry/bypass another launch method.
- Actual browser zoom / physical phone remain owner checks. Hydration draft PR28 retains original CLS failure; no acceptance claim. C1-R2-B remains separate/unexposed; no M9 or Phase3 advance.

## Next

1. PR33 source `ebafdde` draft run `47586890607` passed static/secrets/tests/quality; runtime jobs skipped by draft policy. Keep draft until corrected-target local gates finish, then latest draft/full hosted CI before authorized merge commit. PR28/33 occupy two slots; B post-merge13 already complete.
2. Verify new kJ86 manifest200 after owner restart and require schema-invalid Origin probe02 to return400 VALIDATION_FAILED before matrix. Then new-target loaded geometry/focus and actual RequestLoading SSR comparison under the same production CSS must show control/footer parity within2px. The controlled JS-disabled SSR comparison is not a Suspense-transition/CLS claim. Run all64 in four serial batches, one tool call per batch and inspect its exit/result before the next. Old two passes may repeat only because this is a new source/configuration target; never repeat passes within the new target. Never repeat B170/A1276 or completed unit/proof suites without relevant change.
3. After64 PASS and parity, capture only the three approved95-team-lead-vacancy-request-form PNGs plus latest copies; apply the prepared private gallery patch only after files exist, regenerate gallery, obtain independent UX. Preserve original failures; C-R1 source attempt1 and Origin configuration correction attempt1 remain pending runtime. At most two repairs per stable issue, no counter reset, reset/reseed or rate-limit deletion.
4. Renew only named401 fixtures; normal Admin TOTP before pending Admin if needed. C integration/full hosted gates remain before whole-M8 acceptance; no deployment.

## Resources

- Source C lease `codex-m8c-request-20261205`; runtime child lease `codex-m8c-runtime-20261206`. A/B leases released. Release source/runtime leases after clean published checkpoint and reacquire before future writes; never steal another owner's lease. Owner last served old C; corrected runtime restart requested. Keep both worktrees and the shared node_modules target intact.
- Shared `D:/recruiting-wt/.integration.lock`: atomic bounded build/browser ownership, never steal. No lock retained after combined build. No parallel heavy work.
- Persistent Supabase55322, original M7 dirty source/~876PNGs, candidate WIP and unrelated larvacean D137 document preserved. Disposable55332 unused. Private `.env`, `.playwright-auth`, `.cache` remain ignored.
- Token/cost totals unknown. No speedup claim, thresholds weakened, repeated full local CI or deployment.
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

## Checkpoint - 2026-12-22 evening (Phase 3.1 in progress)

- Claude coordinates, merges and now also runs the slices that Codex had (owner request 2026-12-22). Codex is stopped. Only Claude edits this file.
- Merged: PR 90 (S3), 91 (D195 copy), 92 (S1, S2, S4), 93 (S5a, S6, S7), 94 (S5b undo, D197 copy), 95 (S9 board read API), 96 (S13 vacancy Team Lead), 97 (S11 live updates). `main` is `fac8ab1e`. Last migration on `main`: 0036; S12 uses 0037.
- Owner decisions: D196 (items 1-20) and D197 (items 21-23).

| Slice            | Branch                   | Checkout           | State                                                                                         |
| ---------------- | ------------------------ | ------------------ | --------------------------------------------------------------------------------------------- |
| S8 card UI       | `tolkyu/p3-s8-card-ui`   | `c2a-create`       | Review fixes in progress. S10 and S12 wait for its final SHA                                  |
| S10 board UI     | `tolkyu/p3-s10-board-ui` | `p3-s10-board`     | In progress. Merge S8, then measure, test, security, performance and code review              |
| S12 «Мої задачі» | `tolkyu/p3-s12-my-tasks` | `pr55-finish-1213` | Review fixes done. Merge S8, add Team Lead mobile buttons, run E2E, capture Team Lead screens |
| S14              | -                        | -                  | Not started: move to another vacancy in the delete dialog; the ADR needs the event            |
| S15              | -                        | -                  | Not started: full E2E, Newman, gallery, `perf:check`, live Realtime server check              |

- Merge order: S8, then S12 and S10, then S14, S15.
- The owner accepted the screenshots: recapture only screens whose look changes.
- Deploy steps: run `pnpm storage:ensure`; set the Supabase Realtime option "private channels only"; run `pnpm realtime:drift`.
- `mutation-dialogs-host.test.ts` timed out twice in CI and never locally. PR 96 settles the held import at teardown, but the cause is not proven. The inner wait is now 3 s, so a new failure names the step.


## Checkpoint - 2026-12-29 (phase 4.1 in work)

- Claude coordinates; Codex is on pause. Agents: Sonnet, effort medium. Only Claude edits this file.
- Merged: PR 90 to 181. Phase 3 is complete. Phase 4 has the owner's «go»; bonuses (4.1) first, then statistics.
- 4.1 slices are in [ADR-032](adr/032-bonuses-phase-4-1.md) §12. Done here: a1 to a4, d1, d2, Team Lead home. In work on separate branches: b (vacancy amount, reviewed), c1 (requests API), e (bonus parts, migration 0053). Next: c2, f, g, h, i.
- Next free: decision D319, question Q-296, capture 496 (496 to 498 belong to slice b), migration 0054.
- A new migration must have a later journal time than the one before it and a snapshot built on the final previous one: run `node scripts/check-migrations.mjs` after every merge of branches.
- Full redesign: after phase 6, before phase 7. Until then only usability defects.
- Demo clicks and deployment notes: closing entries of 3.6 and 3.7 in [PROGRESS](PROGRESS.md). Design: [ADR-030](adr/030-probation-phase-3-6.md), [ADR-031](adr/031-admin-force-move.md); stories: [phase-3-7](stories/phase-3-7.md).
- Moved to Phase 5: notices to people, settings screen for the reason lists (D298). A force move already stores its addressees (D300).
- `p3-s11-pr` holds the shared `node_modules`: never delete it.
