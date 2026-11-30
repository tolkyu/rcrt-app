# D117 Codex checkpoint ? NEEDS_REVIEW

- Task `task_573379bca027`, local child `D:/orca/recruiting-app/d117-codex`, branch `tolkyu/d117-codex`, inherited HEAD `633827b402e82a7e426b90a9b9a063242149401a`. MEDIUM / critical; performance-engineer responsibility, no helpers. No commit/push/rebase/production operation. PR3 and source checkout untouched.
- Source `D:/recruiting-app`, HEAD `0ea8f1dc990fbc4cb37e66daaa4c8a533d6fc1b6`, captured `2026-11-25T07:50:29.1908593Z`. Scoped binary patch checked before apply; 23 tracked changes plus seven explicitly allowed untracked files copied. SHA-256s checked before/after capture and rechecked unchanged at handback. Patch `.cache/d117-claude.patch`; manifest `.cache/d117-source-manifest.json`. Both retained locally; ignored artifacts are not committed deliverables.
- Approved requirements read from live source: VAC-01, VAC-08, D92/D117/D133, STORY-VAC-01-1/3, Q-184 and ADR-020 (including errata). Source requirement documents contain uncommitted decisions; none copied over the child's documentation. Their hashes below preserve provenance.

## Imported Claude implementation

Create/draft rich-text slots, content handles and dirty tracking; draft initial content load and explicit reload/adoption; description/requirements diff on existing create/PATCH flows; shared height/loading/retry helpers; summary and picker message/code slimming; draft lifecycle/component/helper tests. Snapshot is preserved, including unrelated inherited CI fixes. No new server/authz/dependency/config/budget changes.

## Codex changes relative to snapshot

- `lib/vacancy-edit-submit.ts`, `components/vacancies/use-edit-vacancy.ts`: stale PATCH reconciliation now receives the full expected content baseline plus edits, reads canonical content without populating its cache, and requires matching DRAFT status, version and both documents before accepting the prior save or publishing. Read/parse failure refuses reconciliation. Server version checking remains authoritative for later races.
- `tests/unit/vacancies/vacancy-edit.test.ts`: regression prevents a publish when metadata matches another tab's write but documents differ. Failing-before: expected effect `stale`, received `toast`; old code attempted POST without a content GET. Passing-after: 59/59. Initial test fixture had a text encoding mismatch and passed for the wrong reason; corrected before implementation. Positive hook retry fixture now supplies the actual canonical content version; 15/15.
- Budget attempt 1: extracted the lazy slot retry callback in `vacancy-form-content-slot.tsx`; create regressed from 180058 to 180067 bytes in the build also containing the reconciliation fix. This cannot isolate either change's contribution.
- Budget attempt 2: moved picker `filterOptions` use to the existing lazy submit module (`use-vacancy-pickers.ts`, `lib/vacancy-form-submit.ts` re-export), preserving the same filter implementation. Final create 180052 bytes: 15 bytes below attempt 1, six below baseline, still 52 over budget. No third optimization; coordinator explicitly confirmed stop after escalation `msg_d35357b1199b`.

## Measurement

Deterministic initial JS, per-file gzip level 9, summed unique page and ancestor layout/template chunks, existing `scripts/client-size-config.mjs` + size-limit. One production build per state; no timing/speed claim. Baseline build succeeded, baseline `perf:size` FAILED: create **180058 bytes**, draft **179.98 kB** (rounded log; exact draft baseline was not retained). Intermediate create **180067**; final build succeeded, final `perf:size` FAILED. Final exact bytes independently read from the same build manifest with the same chunk union/gzip algorithm:

| Route                                            | Current bytes |
| ------------------------------------------------ | ------------: |
| `/(app)/vacancies/page`                          |       172,761 |
| `/(app)/vacancies/new/page`                      |       180,052 |
| `/(app)/vacancies/request/page`                  |       161,526 |
| `/(app)/vacancies/positions/page`                |       162,820 |
| `/(app)/vacancies/[vacancyId]/(card)/page`       |       167,535 |
| `/(app)/vacancies/[vacancyId]/content/edit/page` |       168,913 |
| `/(app)/vacancies/[vacancyId]/edit/page`         |       179,979 |

Limiter: static route chunk union near 180000 bytes; the attempted filter move did not remove its entire implementation from the initial graph (shared consumers remain). Actual Tiptap loading/runtime behavior and end-user latency were not measured. All other routes passed the existing size gate. Evidence `.cache/d117-{baseline,current,final}-{build,size}.log`, `.cache/d117-final-route-bytes.json`. Next's build table uses a different measure; it is not substituted for PERF-04. Machine: Windows, Node24.18.0, pnpm11.3.0, 11 logical processors; process/load probe produced no reliable load measurement. Costs/tokens unknown. No benchmark saving claim.

## Validation / repair accounting

- Frozen install required because child lacked node_modules; lockfile unchanged. Ignored `.env` copied only after `git check-ignore`; no values printed.
- `pnpm typecheck` PASS; final production build includes lint/type validation. Focused ESLint and Prettier across all changed TS/TSX plus messages PASS; `git diff --check` PASS.
- `vacancy-edit.test.ts` 59/59; six other focused content/form component suites 58/58; `use-edit-vacancy.test.ts` 15/15 after fixture repair. Four additional helper/editor-shell/skeleton suites 108/108. Submit helper 35/35 rerun after changing its export. Earlier failed hook runs are preserved: first fixture repair incorrectly queued content in the metadata-only queue; second uses the separate content version stub and passes. No assertions weakened.
- Draft lifecycle integration attempted once under our heavy lock: **not verified**, harness aborted with Vite `TypeError: code.charCodeAt is not a function` while formatting a Postgres connection error. No integration tests completed; underlying connectivity is not proven by that masked error. No dependency/harness repair attempted.
- PowerShell/corepack wrapper initially treated build stderr as terminating and failed to launch the first build; rerun with nonterminating native stderr succeeded. Dynamic file-list lint/format initially hit Windows `.cmd` parentheses quoting; direct Node CLI invocation passed. These were command-invocation repairs, not product changes.

## Acceptance / required next gates

Unit evidence covers optional untouched omission, document edits, invalid collect refusal, dirty state, baseline reset, metadata-only/draft document saves, Clear/null, publish-refused adoption and content-aware stale reconciliation. Full acceptance remains OPEN: real Tiptap create/save-draft/reopen/edit/publish persistence, clear/undo and invalid/oversize; failed/retried lazy chunks; identity change/sign-out/no-read purge, stale reload and concurrent writes; author-only/foreign/mixed-MFA denials; Ukrainian errors/labels, keyboard/IME, selection/undo, mobile/footer geometry. Independent security/code review and scheduled QA/UX/shared-screen E2E/screenshots are required; no browser or runtime performance approval claimed. No C1/candidate/D137 work performed.

Engineering self-check: typed discrimination preserved; invalid input blocks dispatch; no authz/schema checks removed; no HTML/storage/logging of content added; retry never replays a PATCH; canonical comparison covers unchanged visible documents; lazy failure UI retained. Browser identity/no-read, chunk retry and geometry checks remain unverified, integration unavailable and hard bundle gate red: do not mark done.

Safe rescope options for coordinator/owner: (1) authorize read-only chunk/module attribution to find duplicated modules before another bounded change; (2) authorize a reviewed coarser lazy boundary for create/draft noncritical groups while preserving skeleton labels/heights/failure behavior; (3) schedule a disposable integration DB diagnostic and independent browser/security review. Do not raise budgets, alter dependencies/stack or remove field behavior to make the check green. No further optimization authorized by this checkpoint.

Locks: own checkout lease `codex-d117-7527d188` and heavy lock marker held through checkpoint; release only these at handback. Source lease `claude-content-resume-0920754c` never touched. Final handback reports release result.

## Source requirement provenance (SHA-256)

| Read-only source path                | Hash                                                               |
| ------------------------------------ | ------------------------------------------------------------------ |
| `docs/PRD.md`                        | `f74cd6efed7c9dffe0fa3b7addf516d3caa2ba26bef6c8b47b39942e1d5dffd8` |
| `docs/stories/phase-2.md`            | `10d0831083f6fa052dff07ce70ad3c2f5e9d1e4569e088aa7a885904796dad3c` |
| `docs/OPEN_QUESTIONS.md`             | `859445b47a0598c361cae840d6d4a1e0aa3107857c673f3c82a5ba0771e35733` |
| `docs/adr/020-vacancy-content-ui.md` | `29155e902fc4289d3fa36444101893519829f8353cc0fa16e9b8e71050393046` |

## Source snapshot manifest (SHA-256)

| Source path                                           | Hash                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------ |
| `app/(app)/vacancies/[vacancyId]/edit/page.tsx`       | `cc0fd9f7d88c316e3813d766de58241e24b65ec1077db50c8a7dd9d27d6384b7` |
| `components/rich-text/rich-text-editor.tsx`           | `7c90cf575596f723ac64ba73a74cd42d4960f6b7e892ee711026f1c0702f3c62` |
| `components/rich-text/rich-text-typography.ts`        | `56b9fd47096d7e98f65d38b58789208f0090280457ad7700841f77f6465eb4e6` |
| `components/ui/form-skeleton.tsx`                     | `5e10fe22cb88e48dd0d1e3c6a79c47ed953f6fb38a057b0f361906befdd498b2` |
| `components/vacancies/form-feedback.tsx`              | `ebf43692ab4d31b80927ac84695eaa6a42376282ff0d7e3d79305f56c930e1c6` |
| `components/vacancies/use-create-vacancy.ts`          | `e9323dfb295f84c2c24580be7c5ef91e41ea88bc0b89a1fc96d835bed9c6b1bc` |
| `components/vacancies/use-edit-vacancy.ts`            | `c9ff7f1e6dd08b23d4b6d0aee2d3e22953ce29217f4d6698d0b00483aa17d83f` |
| `components/vacancies/use-vacancy-pickers.ts`         | `5ef5686f0f0bb2e0d8ce402736ed678f9f6f9b7e852aae284ee8f10c2ae921fc` |
| `components/vacancies/vacancy-create-form.tsx`        | `bbb3f1686615c64559bb236d67ccfcd94576c821fcc7bbe839287307f308ea82` |
| `components/vacancies/vacancy-edit-form.tsx`          | `6eafef5f7fa7592b1b15941d94ec37f5c124909bf3245cc5013ecd4f8b3108b5` |
| `components/vacancies/vacancy-form-error.tsx`         | `9e1a2fd9c2e5df072c06a4ee38cb69875d4456442a983db2a84ba0045e4f1d96` |
| `components/vacancies/vacancy-form-skeleton.ts`       | `d9dac58a43facdded5139a518e7337070791f3e718b1c802bb05fe5f3b83bc14` |
| `lib/i18n/vacancy-form-messages.ts`                   | `2d1e843d683335ccfbdc7ef74ad70b138cc454a51e26e3dc96b007020517b1ff` |
| `lib/vacancy-content-form.ts`                         | `0409d9c30e8cb9cb3c503898c9600ec925093a39967d5fd217c2f82ba205502a` |
| `lib/vacancy-content-submit.ts`                       | `f7be19b98d29c2fc367cc9cdd2011044830ca658e00a9f22c6d2cb1d0fb01485` |
| `lib/vacancy-edit-submit.ts`                          | `6420bf1fc6f45a0c81c5d7b1ae41b1bbeec914a74acc50ae4cb6c7f9297c92a1` |
| `lib/vacancy-form-submit.ts`                          | `4f5a52de712a0676a7d1d29337bcf1ff9a52735c87d37ffd3226d9a144002fcf` |
| `lib/vacancy-form.ts`                                 | `9947b21cda5406b2b8379a17a5187afcef8cc54b18ec6ecb1508ba8612016619` |
| `messages/uk.json`                                    | `42c4248ab696fb50e1d315954cdc2ec183ef9e408fbd44a4a6a59ada9a213390` |
| `tests/integration/vacancies-draft-lifecycle.test.ts` | `9849094b0a98d1359d267c1d6186c1e891fea208e66afe0efc1e1b3ec78e26bc` |
| `tests/unit/vacancies/content-form.test.ts`           | `a2f8bbdb6d4d089f527579cfe644181e1be74ae7a55e7bb6df70df7206bdcffe` |
| `tests/unit/vacancies/use-edit-vacancy.test.ts`       | `6728aee3172c1b794385535e3501beddea57033964b774495a3ac185da62e103` |
| `tests/unit/vacancies/vacancy-form-error.test.ts`     | `9b58ea40963755275fe22d91d6bbc822df29d8aff582027f35e98b6418381ac9` |
| `components/rich-text/rich-text-height.ts`            | `94c8d82c485a4439d7bdaa0d066e2211d2c4f4859bdf11ef2d1eb2bc339621b3` |
| `components/rich-text/rich-text-slot.tsx`             | `32337c31f06ed00a688c5cd423157fd58fabd59f7a363fb14139e9c2834ce6a9` |
| `components/vacancies/vacancy-form-content-slot.tsx`  | `751ad3d678cf79befee70d781a7dd2fc5e8db66bcf6a9137542fb4454725d9c5` |
| `components/vacancies/vacancy-form-content.tsx`       | `a79d1012ec823f338178b8f8331c0e2525648343e302c00e0d85abaadd9dff37` |
| `components/vacancies/vacancy-form-summary.tsx`       | `39dad4d2b58e9c7bed0ea0110c2b26cdc36692a7dc6533d6ebcfb433c2eca5bd` |
| `tests/unit/vacancies/form-content.test.ts`           | `c12697964923ce6b0283f8b5077acb0068e74818f2405ca5d252a743814fa6cd` |
| `tests/unit/vacancies/vacancy-form-summary.test.ts`   | `7d18ffb2986a9ebdf04546381b2c8cf581937605fa2b39015df593ee58598f5d` |

## Security correctness repair ? task_cf176622a82c / NEEDS_REVIEW

Scope is separate from the exhausted performance budget: **no optimization, build, size check, integration, application server or shared heavy lock** in this repair. Existing size results above describe the pre-repair code only and do not validate this tree. Source snapshot/manifest/imported Claude work remain unchanged. Fresh child lease: `codex-d117-security-7527d188`; released at handback. No subagents or publishing.

- **R1 revision pairing:** `loadDraftContent` retains the validated `VacancyContentRead` envelope. Reload adopts documents/metadata only when id, version and DRAFT status agree; mismatches keep the prior baseline, local dirty values and stale warning, with no write. The initial server page independently rejects inconsistent pairs through the existing error/retry boundary. Tests cover both opposite completion orders, initial id/version/status mismatches and matching initial success. Existing hook fixtures now report real matching canonical versions rather than version 1 for every revision.
- **R2 terminal read denial:** direct reads retry session loss once, never retry MFA as session loss, and route terminal read errors through existing `handleVacancyQueryError` without caching raw content. Before the purge/reload callback, the hook permanently latches unavailable, releases the guard, invalidates the content handle, clears its document baseline and uses `flushSync` at the asynchronous denial boundary; the approved minimal `vacancy-edit-form` branch unmounts the editor subtree synchronously. Failed/blocked reload storage cannot redisplay editors. Existing server refresh determines login/not-found/MFA; MFA retains unrelated session cache. Network/parse failures do not cause terminal purge. Real form/component tests use a lifecycle editor stand-in: disposal is observed before blocked storage is accessed; real Tiptap teardown still requires browser review.
- **R3 continuation:** each draft request flow captures a mount generation plus denial watch; unmount invalidates the generation in layout cleanup. Reads and session-read retries, PATCH, subsequent canonical checks and every publish attempt check the continuation; old/unreadable flows return a typed cancelled outcome. Already dispatched successful writes retain the existing permitted cache treatment but cannot initiate a later publish or update a replaced form. Tests cover deferred matching content followed by generation loss, access denial and actual provider replacement representing a new session of the same actor; publish count is zero.

Exact security production ownership: `lib/vacancy-edit-submit.ts`, `components/vacancies/use-edit-vacancy.ts`, `components/vacancies/vacancy-edit-form.tsx` (coordinator-approved teardown extension), `app/(app)/vacancies/[vacancyId]/edit/page.tsx`. Tests: updated `vacancy-edit.test.ts`, `use-edit-vacancy.test.ts`; new `draft-security-boundaries.test.ts`, `draft-initial-pair.test.ts`. Other snapshot files are unchanged by this repair. No authz/service/dependency/config/budget changes.

Evidence:

- `.cache/d117-security-before.log`: original implementation fails all three new R1/R3 cases; R1 adopts version 6 instead of retaining version 3; R3 sends one POST instead of zero.
- `.cache/d117-security-denial-before.log`: isolated restoration of the prior direct-read denial bypass (temporarily disabled only denial handling, restored in `finally`) fails all four terminal variants; unavailable remains null instead of session/notFound. This is a controlled regression probe, not an untouched full-tree baseline.
- `.cache/d117-security-final-units.log`: **4 files, 88/88 PASS** (submit 62, hook 17, terminal/provider boundary 5, initial page 4). Full `tsc --noEmit`, focused ESLint, formatting and diff whitespace checks pass. No full suites/E2E run under this assignment.
- Repairs: canonical-version fixtures required two corrections (first literal-text replacement missed non-ASCII lines; second numeric-version-based edit fixed all three fixtures); component tests needed one missing-ResizeObserver stub; focused lint needed one unused-fixture/type-import cleanup. No unresolved failure retried beyond two repairs; no performance counter reset.

Self-check: no replayed PATCH, invalid buffers still block collection, no raw documents newly cached/logged/stored, no role-name shortcut or MFA-as-session conflation, hooks remain unconditional before the unavailable branch, terminal denial is latched, old async results cannot restore a form or trigger a next mutation, and already dispatched success is not undone. Remaining gates: original independent review `ctx_57e1e61eb90b` must recheck R1/R2/R3, then scheduled real-browser author/foreign/mixed-MFA/session/no-read/clear-undo/chunk/mobile/shared-screen QA. Integration diagnosis and performance rescope remain separate; D117 is not complete and the 52-byte prior budget overage is not declared resolved.

## R2 second bounded repair ? NEEDS_REVIEW (coordinator follow-up)

Reviewer `ctx_0d52b1c1f77a` closed R1/R3 but found metadata-first terminal denial bypassed local disposal: QueryCache processed the metadata error before the hook could unmount editors; the later content callback then saw an invalid denial watch. This is **repair attempt 2 for R2**, not a new performance attempt; no third automatic correctness repair is authorized if final review still blocks.

Changes relative to the preceding security checkpoint are limited to `lib/vacancy-edit-submit.ts`, `components/vacancies/use-edit-vacancy.ts`, the boundary regression file and this evidence:

- Metadata and content use the same uncached canonical-read wrapper, so neither a QueryCache error callback nor coalesced metadata request can process denial before local disposal. Each final terminal read error invokes the synchronous unavailable/editor-disposal callback before existing `handleVacancyQueryError`; session loss gets exactly one retry, MFA none. No raw document cache was introduced.
- The disposal callback checks only active mount generation and its terminal latch, independently of a previously advanced access-denial counter; it declines duplicate/old-generation disposal. Thus previously recorded denial cannot suppress necessary local teardown, and old-session callbacks cannot affect a new mount.
- Metadata cache treatment now occurs through existing `adoptVacancyDetail` only after matching DRAFT id/version envelopes, with cancellation and continuation rechecks before clean UI adoption. Reconciliation writes retain their existing normal completion/cache path. R1 pairing and R3 pre-request guards remain.

`.cache/d117-r2-metadata-before.log`: four metadata-first terminal variants fail before repair (unavailable is null rather than session/notFound). After repair `.cache/d117-r2-final-units.log`: four focused files **92/92 PASS**; then one additional already-recorded-denial regression was added and `.cache/d117-r2-boundary-final.log` passes **10/10** boundary cases, giving **93 distinct focused tests passing** across unchanged helper/hook/page suites plus the final boundary suite. Metadata-first cases hold content until after terminal handling, block reload storage, observe disposal before reload, preserve MFA session cache, and prove no late resurrection/POST; content-first and provider-replacement regressions remain green. Typecheck, focused ESLint, format and diff checks pass. Second repair validation passed on its first implementation attempt; final independent R2 review is still required.

Own lease `codex-d117-r2-final-7527d188` held for this repair and released at handback; no source/shared-service/config/dependency/build/size/integration/publishing operations. Performance budget stays frozen and prior measurements do not apply to this changed code.

## Separate read-only integration diagnosis ? task_96133294781b

- Saved log proves a Postgres error is masked while `connection.js:404` reads `query.origin.stack` (`query.js:44`) and Vite `module-runner.js:366` applies `charCodeAt` to non-string source metadata. The initial-query error path at `connection.js:393` can receive transport/startup/auth/server failures; original driver code and historical cause are unrecoverable from this log alone, and no schema-reset completion is proved.
- Current Docker summaries showed no running/stopped `hris-recruiting-test` project containers; Get-NetTCPConnection and netstat independently showed zero local55332 listeners. Supabase remains a separate healthy database on55322. This supports missing disposable setup **now**, not proof of the historical endpoint or effective URL; no env/session values were read.
- C1 exists and has the identical compose SHA256, fixed project name `hris-recruiting-test` and localhost55332 mapping. A free heavy-lock directory did not establish C1 inactivity. Coordinator must confirm C1 idle before any test DB/service/reset operation.
- Safe coordinator sequence after reservation: an optional plain-Node code-only driver probe (provided in diagnosis message `msg_0f3bec7c62b5`, not executed), then `corepack pnpm test:db:up`, Compose health summary, and separately scheduled focused draft lifecycle integration. The harness checks loopback `recruiting_test` on PostgreSQL17 before resetting only its app/drizzle/auth schemas and migrating/provisioning; no separate migrate/seed or automatic `down -v` is needed. This diagnosis made no files/DB/service/test/lock changes.

## Owner-approved unconfirmed-401 rescope - task_a639d1821bd6 / NEEDS_REVIEW

The owner explicitly approved a distinct acceptance requirement after the previous R2 breaker: mandatory local disposal is separate from session-wide confirmation. Prior R2 repair history remains intact; this rescope used **one implementation attempt, zero subsequent automatic repairs**, with at most two repairs allowed for this new failure. No R1/R3 or performance work was reopened.

Cause: after an earlier resource denial, `isCurrent()` correctly prohibited a confirmation request, but the shared canonical reader forwarded the first session-looking 401 to the global denial handler as if confirmation had occurred. The same-generation hook accepted local disposal; that acceptance was incorrectly also authorizing unrelated session cache purge.

Changes are limited to `lib/vacancy-edit-submit.ts`, `components/vacancies/use-edit-vacancy.ts`, `tests/unit/vacancies/vacancy-edit.test.ts`, `tests/unit/vacancies/draft-security-boundaries.test.ts` and this checkpoint:

- The denial callback now receives an explicit typed scope, `resource` or `session`. Local unavailable state follows that scope rather than inferring confirmation from the HTTP error alone.
- A first session-looking 401 with an invalid continuation still invokes same-generation local disposal with resource scope, but it neither starts a confirmation retry nor reaches session-wide purge handling. No error code/string is rewritten or fabricated.
- An active first401 still gets its single confirmation request; a second session-loss response retains confirmed session purge. MFA remains resource-scoped without retry; 403/404 retain existing resource handling. Replaced generations decline old disposal and leave the new editor/session untouched. Pairing and pre-mutation continuation guards remain unchanged.

Evidence: `.cache/d117-unconfirmed401-before.log` has three failing-before cases (both actual exported canonical readers and the same-generation form boundary); the unrelated session cache was `undefined` instead of its sentinel, while the replaced-generation protection already passed. The reader regressions use a real QueryClient and `watchVacancyAccess`, record prior resource denial during the first response, prove exactly one read and one disposal callback, and preserve unrelated cache. Form regressions hold the paired content response, prove one metadata read, old-editor disposal, preserved unrelated cache, no late resurrection and zero POST; replacement proves the new editor/cache are unaffected.

`.cache/d117-unconfirmed401-final-units.log`: **4 focused files, 97/97 PASS** (submit64, hook17, form-boundary12, initial-pair4). Existing active transient401, confirmed401, MFA, resource denial, matching-pair and no-publish generation regressions remain green. Full `tsc --noEmit`, focused ESLint, formatting and diff whitespace checks PASS; logs `.cache/d117-unconfirmed401-types.log` and `.cache/d117-unconfirmed401-lint.log`. The boundary tests use the documented editor lifecycle stand-in, not real-browser Tiptap proof.

Own lease `codex-d117-unconfirmed401-7527d188` acquired and released at handback. Source Claude checkout/snapshot untouched; no browser, DB, integration, shared services/lock, build, size, optimization, budget, dependency, config or publishing operations. Independent reviewer must recheck this narrow acceptance requirement; real-browser/security gates, integration scheduling and the frozen performance rescope remain open. No full-feature completion claim.

## Conditions structural hypothesis - task_21a1bc322cca / NEEDS_REVIEW, NOT COMPLETE

Owner-approved new structural scope, separate from the original two byte-golf attempts and all security repair history. Design contract read from `D:/orca/recruiting-app/larvacean/.cache/d117-conditions-boundary-reviewed-design.md` (reviewer ctx_2d966a1bfa1f); BA READY_FOR_QA from the root independent report is requirements readiness only. The original two budget attempts remain exhausted. **This hypothesis used its initial implementation and BOTH authorized repairs; repair2 is exhausted and the actual gate remains red. Coordinator acknowledged STOP; no third optimization/build/size or readiness repair performed.**

### Implementation relative to the approved security checkpoint

- `vacancy-conditions-group.tsx` now exports the original composition plus a lazy body retaining the existing option/salary/probation implementation. `vacancy-conditions-slot.tsx` owns only fresh local lazy factory/retry key, LoadBoundary/Suspense and eager translated heading/frame. Body layout cleanup and error paths synchronously invalidate readiness; passive readiness follows child registration effects. No new motion.
- `use-conditions-readiness.ts` owns a parent ref and readiness generation; useForm/defaults/resolver/submit lifecycle/pickers/content handle/dirty/identity remain parent-owned. Explicit `shouldUnregister:false` retains field state. `use-submit-lifecycle.ts`, create/edit hooks and native-disabled footer plumbing guard buttons, keyboard and async validation/import continuations; a changed readiness epoch never replays a previous press. Cancel stays available and generic existing Ukrainian loading/error/retry copy explains unavailable body state.
- **Repair1**, specifically approved by coordinator: static labelled skeleton frames moved to `vacancy-conditions-placeholder.tsx`, composed as RSC ReactNode props in create/edit pages; the client still selects the appropriate static frame using latest probation eligibility. Frames contain labels/noninteractive boxes/hints, no registered controls, duplicate control ids, user content or capability ownership. Latest values/errors/normalizer/role props remain client-side. Heading and skeleton row/column/hint sizes follow the existing conditions geometry.
- **Repair2**, separately approved as LAST: request-time watch combination moved to existing lazy `vacancy-edit-submit.ts` via `createDraftContinuation`; parent captures mount generation and denial-counter baseline before import, keeps terminal latch/flushSync/cleanup/ready guards eager, and the lazy helper rejects any counter drift during import before composing the existing watch. `watchVacancyAccess` runtime import is absent from the eager hook; references to helper interfaces are type-only. Cache treatment, resource/session confirmation and R1/R3 policies were not intentionally changed; regressions passed and independent security review remains mandatory.
- Additional exact files: `vacancy-create-form.tsx`, `vacancy-edit-form.tsx`, `use-create-vacancy.ts`, `use-edit-vacancy.ts`, `create-form-actions.tsx`, `edit-form-actions.tsx`, `submit-buttons.tsx`, new `conditions-slot.test.ts`; existing security hook/form fixtures explicitly represent mounted conditions. Imported Claude snapshot preserved. Coordinator-owned `tests/e2e/vacancy-content-draft-adoption.spec.ts` was never edited, deleted or formatted by this worker.

### Measurements (bytes, unchanged 180000 gate)

| State                                                 | Create | Draft edit | Gate                 |
| ----------------------------------------------------- | -----: | ---------: | -------------------- |
| Fresh post-security baseline                          | 180100 |     181607 | FAIL                 |
| Initial structural implementation, eager client frame | 180264 |     181754 | FAIL                 |
| Repair1 RSC static frames                             | 180006 |     181495 | FAIL                 |
| Repair2 request-time helper boundary                  | 179995 |     180942 | **FAIL: draft +942** |

One successful production build and one actual perf:size run per state; no speed/latency claim. Existing algorithm sums unique initial page and ancestor layout/template JS chunks compressed independently with gzip level9. Current create has only five bytes of headroom; do not round it into a comfortable margin. Relative to the correct post-security baseline, final create is 105 bytes smaller and draft665 smaller; the first implementation actually regressed both. Old180052 is not this baseline. All final route values:

| Route                                            | Initial gzipped bytes |
| ------------------------------------------------ | --------------------: |
| `/_not-found/page`                               |                104681 |
| `/(app)/profile/page`                            |                157222 |
| `/(app)/page`                                    |                149102 |
| `/(auth)/invite/page`                            |                161495 |
| `/(auth)/mfa/setup/page`                         |                140174 |
| `/(auth)/mfa/verify/page`                        |                139771 |
| `/(auth)/auth/confirm/page`                      |                154950 |
| `/(auth)/session-expired/page`                   |                152640 |
| `/(auth)/login/page`                             |                141875 |
| `/(app)/settings/audit/page`                     |                162858 |
| `/(app)/settings/priorities/page`                |                162799 |
| `/(app)/settings/page`                           |                151284 |
| `/(app)/settings/verticals/page`                 |                156135 |
| `/(app)/settings/users/page`                     |                162187 |
| `/(app)/vacancies/page`                          |                172800 |
| `/(app)/vacancies/new/page`                      |                179995 |
| `/(app)/vacancies/positions/page`                |                162859 |
| `/(app)/vacancies/request/page`                  |                161578 |
| `/(app)/vacancies/[vacancyId]/(card)/page`       |                167726 |
| `/(app)/vacancies/[vacancyId]/content/edit/page` |                169118 |
| `/(app)/vacancies/[vacancyId]/edit/page`         |                180942 |

Evidence `.cache/d117-conditions-{baseline,current,repair1,repair2}-{build,size}.log` and corresponding `-bytes.json`; the actual final perf:size exit is nonzero, not substituted by Next's build table. Bundles are deterministic single samples; no runtime profiling/phone performance claim. Measured limiter is the initial chunk union and duplicated/shared eager dependencies; the approved boundaries did not remove enough draft code. Further scope needs coordinator/owner decision, not another adjustment under this task.

### Validation, blockers and next action

- `.cache/d117-conditions-repair2-units.log`: **9 focused files, 208/208 PASS**; all R1/R2/R3/unconfirmed401 cases retained, plus conditions delay/button/Ctrl+Meta, local render failure/retry with actual RHF values/dirty/touched/errors, nonempty draft defaults/reset, retained basics/content node, latest role and no late validation replay. New watch-baseline regression proves no read when denial occurs during lazy-module await. The rich-text check uses the documented lifecycle/textarea stand-in; real selection/Undo claims need browser evidence. Mocked render failure exercises boundary/retry, not a real deployed network chunk failure.
- Latest full `tsc --noEmit`, focused ESLint, formatting and diff whitespace checks PASS (`.cache/d117-conditions-repair2-types.log`, `-lint.log`). One mechanical props-extraction syntax error was corrected before the first structural build; no assertions weakened. Server-frame repair tests wait for real textbox controls rather than matching labelled skeleton groups.
- **Additional required readiness blocker, found in final audit:** `use-create-vacancy.ts:85` checks readiness before its initial dispatch, but `:92` calls `submitCreate(client, attempts, body)` without passing that continuation. `lib/vacancy-form-submit.ts:85-103` has an internal reused-idempotency-key retry loop and can POST again at line93 after `attempts.reset()` without rechecking the conditions gate. Thus EVERY async dispatch acceptance is **not met** if readiness/identity changes during an outstanding create that returns IDEMPOTENCY_KEY_REUSED. Existing `tests/unit/vacancy-form-submit.test.ts:364` checks one reused-key retry but does not combine it with readiness loss; no failing-before regression was run for this newly identified gap. No fix or extra test run was made after the STOP/cap. Coordinator will independently review this separate correctness acceptance issue; it is not permission for a third budget repair.
- Coordinator reported real desktop/mobile diagnostic smoke PASS on the initial structural build and again RSC-frame repair1, with actual Clear/Undo/null and four writes per project. Evidence `.cache/d117-root-browser-smoke.md` is explicitly **older-build** evidence; it was not repeated on final repair2 by this worker and does not establish current-tree or full-feature acceptance. No browser/shared DB/integration/service operations were done here.
- Remaining gates: draft budget, create retry readiness, independent code/security/UX review, real final-tree browser chunk/error/identity/IME/mobile320/zoom200 and all changed-screen E2E, plus any coordinator-scheduled integration. Do not mark D117/this structural task done or publish this tree.

Own heavy lock was acquired atomically for each build and released only after own-marker checks; final lock is released. Own edit lease `codex-d117-conditions-7527d188` held through this checkpoint and released at handback. No source checkout writes, stack/dependency/config/authz/service/CI/budget edits, subagents, commits/push/merge/rebase. Final next action is coordinator/owner rescope after reviewing these preserved diffs/logs, not an automatic third repair.

## C2 edit cancellation correctness - task_2422d154d4d6 / NEEDS_REVIEW

This is separate mandatory correctness work after structural budget STOP, not another budget repair. Coordinator owns the shared child lease `codex-d117-correctness-c1-c2`; worker neither acquired nor released another lease. Root exclusively owns C1/create paths and new create-continuation tests; this worker changed **only** `components/vacancies/use-edit-vacancy.ts`, `tests/unit/vacancies/use-edit-vacancy.test.ts` and this checkpoint. Root C1/create files and root E2E were untouched.

Cause: `submitEdit` correctly returned cancelled after a conditions readiness epoch changed while PATCH/canonical read was pending, but the hook returned before clearing its same-owner busy ref/pending mode. A retry could restore conditions while all further explicit presses remained silently locked.

Fix: the edit hook now composes a preserved owner/mount/denial continuation separately from the readiness-bound request continuation. Each send receives a unique local submission token. Cancelled/invalidated completion clears the pending mode and releases the submission lock only when the owner/access continuation is still current and the token still identifies that exact send. Terminal denial, unmount, replacement owner or newer submission cannot be unlocked by the old completion. The request continuation is still owner AND readiness; no guard was weakened, no PATCH replay or automatic submission added, and no saved-result/cache/adoption code was changed. Dirty local buffers remain unadopted after cancellation; a subsequent deliberate press is accepted once ready.

Evidence:

- `.cache/d117-c2-before.log`: four failing-before regressions (PATCH error vs pending canonical read, each with body-failure vs role/readiness-epoch recovery) report `expected 'PUBLISH' to be null`. The replacement-owner regression already passed and is retained as a nonregression.
- After fix `.cache/d117-c2-after.log`: hook23/23 PASS. `.cache/d117-c2-final-units.log`: five focused files **107/107 PASS** (hook23, submit64, security boundary12, initial pairing4, conditions4). Cases prove dirty metadata remains, no automatic POST/write after recovery, an explicit next Save PATCH is accepted, and an old owner completion does not clear a replacement owner's pending/lock or permit a competing publish.
- Full `tsc --noEmit`, scoped ESLint, formatting and `git diff --check` PASS (`.cache/d117-c2-types.log`, `-lint.log`). One test-only ref exposure was changed to a deferred getter to satisfy React's refs lint; no assertion weakened. First functional implementation attempt passed, zero further functional repairs for C2 (new failure cap two).

No build/size/perf, browser, shared stack/DB/env access, new lease, subagents, dependency/config edits or publishing. Measurements remain the prior red-budget state, not this changed source. This worker does not claim C1 acceptance or full D117 completion; independent C2 review and coordinator integration of C1 remain, along with the frozen budget and other open feature gates. Coordinator retains ownership of its shared edit lease and releases it after both disjoint tasks settle.

## Coordinator C1 create continuation correctness repair

Root changed only create hook/submit loop and create regression tests under shared lease codex-d117-correctness-c1-c2; no optimization/build/size. Five new actual submitCreate regressions failed before implementation; after fix root four focused suites passed70/70 including three real React-hook cases for conditions loss, owner replacement and session denial during first POST.
submitCreate accepts an attempt predicate, checks predicate+captured session watch before each POST/key reset and suppresses late cancelled UI through typed cancelled result. Already-dispatched successful writes retain existing session-permitted cache adoption before returning cancelled if continuation invalidates. Hook captures a layout-invalidated owner generation, combines it with conditions epoch and guards old-owner UI; same-owner cancelled sends unlock without false failure toast or automatic replay.
Preserved positive active reused-key retry and central denial tests. Root command: pnpm exec vitest run --project unit tests/unit/vacancies/create-continuation.test.ts tests/unit/vacancy-form-submit.test.ts tests/unit/vacancies/conditions-slot.test.ts tests/unit/vacancies/denial-central.test.ts. Formatter/scoped lint passed. Combined TypeScript check pending completion at checkpoint; independent review required for C1 and agent C2. New correctness attempt1,0automatic functional repairs; prior budget cap untouched.
Previous route bytes describe pre-C1/C2 build only; no current-size claim after these source changes. Root E2E spec remains unmodified by correctness repairs.
Combined post-C1/C2 full tsc --noEmit --incremental false --pretty false PASS; git diff --check PASS.

## Owner-approved candidate A: server initial mapper experiment

Superseding status: independent candidate A correctness review APPROVED (ctx_eba012d1eeca). The historical failed180000 gate below is retained as experiment evidence. The subsequent owner-approved scoped budget decision below replaces that size acceptance rule; runtime/browser/UX acceptance is still open.

STATUS NEEDS_REVIEW / performance acceptance FAILED. Coordinator implemented only the approved four-file boundary: the authenticated, exact DRAFT id/version-paired edit page computes typed initial form values using its actual vacancyFormGrants result; the client form uses those values only for initial RHF defaults; subsequent buildPatch/reset/adopt use the same mapper exported by the already-loaded edit-submit module. A layout-updated ref supplies the latest committed probation visibility on delayed adoption. Parent form/editor identity, dirty buffers, disposal, continuation and cancellation state remain owned by their existing hooks. Initial values duplicate some already-authorized metadata in the RSC payload; this experiment measures initial JavaScript only, not total transfer or runtime speed.

One fresh post-C1/C2 baseline build and one candidate build completed under the coordinator-owned shared lock, with identical APP_ENV=test and telemetry-off settings. Both actual perf:size commands failed; the unchanged per-file level-9 gzip algorithm covers all21 routes. Exact byte evidence:

| Route      | Current baseline | Candidate | Change |  Limit |
| ---------- | ---------------: | --------: | -----: | -----: |
| Create     |           180065 |    180070 |     +5 | 180000 |
| Draft edit |           180999 |    180530 |   -469 | 180000 |

The remaining19 routes pass. Historical179995/180942 values are superseded for this current source. Logs and all-route JSON: `.cache/d117-mapper-{baseline,candidate}-{build,size}.log`, `.cache/d117-mapper-{baseline,candidate}-bytes.json`. The official size-limit gate agrees with the independent same-algorithm numeric extraction; Next's route table is not used as the gate. No third build, further tuning, threshold change or automatic transition to whole-form deferral is authorized or performed.

Focused validation: seven files155/155 PASS (`.cache/d117-mapper-units.log`), full tsc --noEmit --incremental false PASS, focused ESLint and formatting PASS, git diff --check PASS. New cases cover server provenance, denied author/no content read, matching/mismatched revision envelopes, null/zero/fractional salary and hidden probation, plus both delayed-reload role-change directions using the real hook and canonical schema. Two new-test setup corrections were required: an undefined fixture ID, then missing required content envelope fields; final tests pass without weakening schemas or assertions. A Windows corepack.cmd path-quoting invocation failed before formatter/linter execution; direct node entrypoints then passed.

Independent code/security review remains requested. Final browser/shared-screen/UX gates remain OPEN; older smoke runs are not evidence for this candidate. Dependent browser acceptance and additional optimization stop on the red budget. All existing uncommitted snapshot, security repairs and coordinator E2E are preserved; no commit/push/merge performed. Task complexity MEDIUM, critical risk because this boundary carries authorized form data and role-sensitive salary/probation mapping. Token/cost metrics unavailable. Next decision requires a separately reviewed scope for the remaining530 draft bytes and70 create bytes, after review; no feature completion claimed.

## Owner-approved route budget decision, 2026-11-25

Owner clarified that a fast service is the primary goal and explicitly permits a reasonable JS-budget increase. Independent business analyst ctx_7aeff1fe231d and performance engineer ctx_e6826ed731b5 both recommend185000 gzip bytes only for exact manifest keys `/(app)/vacancies/new/page` and `/(app)/vacancies/[vacancyId]/edit/page`; dashboard and every other/future route retain180000. This is a2.78% policy allowance, not a measured speed improvement. Current headroom is4930 create and4470 draft bytes. Larger190000/200000 allowances have no current justification.

Updated `scripts/client-size-config.mjs` only in route-specific limit selection; page/ancestor chunk union, gzip method, bracket escaping, singleton glob validation and nonzero failure behavior remain intact. Reconciled PERF-04 in docs/PRD.md, CLAUDE heavy-UI rule, performance-engineer role and engineering-self-check; PERF-02/03 and lazy-heavy-code policy unchanged. Changes are only in the isolated child, not Claude's source checkout.

Reused the unchanged verified candidate production build, no rebuild/byte tuning. Actual `corepack pnpm perf:size` PASS for21/21 routes (`.cache/d117-budget-size.log`); create180070/185000, draft180530/185000. `.cache/d117-budget-verify.mjs` executes the actual generator with9 synthetic route keys, including dashboard/content-edit/card/request/future/near-misses, and checks ancestor union/deduplication, gzip flag and exact selection; then checks21 actual generated entries contain exactly2 overrides: PASS (`.cache/d117-budget-verify.log`). Focused script lint/format, syntax and diff checks are recorded separately. Own heavy lock released after validation.

The size acceptance blocker is closed under the owner-approved policy, not hidden or optimized away. Current existing foundation/Lighthouse runtime gates cover profile/settings, not vacancy create/draft; they do not establish fast forms. Their lab event-time proxy/TBT are not field INP. Still required: current-tree real-editor/browser/shared-screen/UX acceptance, direct cold form and actual both-editor readiness measurements, typing/Clear/Undo response, warm navigation and save feedback/canonical persistence with desktop/mobile4G conditions recorded. Preserve existing LCP/CLS and server-P95 budgets; report missing readiness targets as unbudgeted measurements, not fabricated PASS or field75th-percentile claims. No application feature completion, commit/push/merge or runtime latency result claimed here. Standard bounded configuration change, coordinator-reviewed under D129; no additional byte optimization planned.

## Real editor chunk-readiness defect and coordinator repair

QA's genuine runtime-chunk abort left both editors visibly failed, yet changing location and pressing Save emitted one draft PATCH. Evidence `.cache/d117-qa-boundaries-desktop-repair1.log`; the zero-write assertion is retained. Root owns only the product readiness boundary and focused units; QA owns browser regressions and adapted conditions keyboard/geometry tests.

Root implementation: mandatory FormContentHandle.captureReadiness snapshots availability generation; shared contentAttempt also checks the exact currently mounted handle. The lazy form-content records each real editor readiness callback, blocks collect while unavailable, and invalidates prior attempts on readiness/document/Clear/Undo changes. A real document-change callback proves that runtime is loaded; invalid parsed documents still fail collect with existing error/focus, while valid edits can repair initially invalid loaded content. Explicit Clear may bypass invalid-document readiness as before, without allowing a failed chunk's existing Clear block to be bypassed. Create and draft submit predicates combine captured editor, conditions and owner/access continuations before requests and retries; missing outer content chunk no longer means empty optional docs. Same-owner cancellation unlock and old-owner/cache/session/revision safeguards remain unchanged. No delayed auto-resume or threshold change.

Evidence: original three component regressions failed before; one additional initially-invalid loaded-editor recovery test failed before and was corrected in the first bounded functional repair. Final seven unit files163/163 PASS, including actual create reused-key cancellation after editor retry/unmount, absent create handle zero requests and absent draft handle requiring a fresh explicit press; real component tests use an editor callback stand-in, so browser proof remains mandatory. Focused ESLint/format and initial fulltsc PASS; final Next production build also type/lint checks and completes successfully. Build1 preceded the recovery correction; `.cache/d117-editor-readiness-build-final.log` is the current build. Official perf:size PASS21/21: create180569/185000, draft181035/185000, others≤180000 (`.cache/d117-editor-readiness-size.log`, all-route `-bytes.json`). The reused legacy numeric helper's diagnostic overBudget label still compares180000 globally and is not the route-specific official gate; actual generated config/size-limit define acceptance.

Independent critical source review requested for root fix and new perf harness. QA will FIRST repeat the genuine chunk failure and two adapted conditions cases on desktop/mobile, then smoke and remaining cohorts; prior successful smoke and create53PASS/2FAIL/22unrun are explicitly pre-fix-build evidence. Four old coordinator test fixtures remained because original cleanup used demoId(email), contrary to actual seed demoId(user:email); QA corrected its cleanup, audited and soft-deleted exactly four verified prior IDs transactionally with private manifest. Correct-author audit now activeD117=0,newQA=0; old zero-count claims are invalidated, not carried forward. No production/real-user data or rate-limit rows changed.

Pre-fix perf harness20coldvisits/120trusted paint actions passed existing LCP/CLS/lab response guards, but mobile editor-ready medians were3683ms create/3586ms draft, unbudgeted and not hidden by fast LCP. Final harness conditions/default reporter/partial-output/cleanup changes await review and runtime repeat on this rebuilt product. No fieldINP/speedup/saveP95/phone or overall feature approval. Coordinator edit lease retained for shared explicitly owned agent work; root build lock released before notifying QA. No commit/push/merge.

### Superseding final review, browser recovery and perf evidence

Independent critical review ctx_526b619cfb9e APPROVED both root editor-readiness correctness and final perf harness source, with no actionable source blocker. QA reports final-build genuine chunk refusal PASS desktop1/mobile1 and then extended the same retained regression: retrying one field still permits zero writes; after both real editor retries, a NEW explicitSave sends exactly one PATCH with expectedVersion and canonical location/description preserved. Extended recovery desktop1/mobile1 PASS, no original zero-write assertion removed. Correct-author fixture audit remains0.

Root verified saved final perf evidence after worker session-limit recovery (no duplicated run): `.cache/d117-perf-final-run.log` reports4passed, `.cache/d117-perf-forms.json` has4groups×5coldvisits, each0failures,120trusted typing/Clear/Undo paint actions, `.cache/d117-perf-cleanup.json` liveFixtures0. Before/after complete application-source hash maps compare equal. Final source includes explicit conditions-control checks, default private reporter/traceoff and partial metrics. No running browser/heavy lock remained when inspected at2026-11-26 01:02 local. Final metrics are candidate-only lab evidence, not a matched speedup, fieldINP or physical-phone certification:

| Profile/route   | LCP median (range) ms | Editor-ready median (range) ms | Max observed painted response ms |
| --------------- | --------------------: | -----------------------------: | -------------------------------: |
| Desktop create  |         120 (100–180) |                  759 (540–874) |                             31.4 |
| Desktop draft   |         120 (112–156) |                 782 (547–1068) |                             31.9 |
| Mobile4G create |         800 (736–804) |               3595 (3593–3667) |                             48.1 |
| Mobile4G draft  |      2072 (2036–2124) |               3596 (3584–3637) |                             39.9 |

Existing LCP/CLS/lab response guards pass. MaxCLS below0.000570desktop and0.01811mobile; mobile profile4×CPU/150ms latency/1.6Mbit down/750kbit up. Editor-ready is separately unbudgeted and materially later than LCP; do not describe this as instant mobile editor readiness or field user-speed proof. Warm vacancy-route transitions and save serverP95 are not established by these20visits.

QA remaining cohorts are not complete: original final-build smoke1+1, adapted conditions3+3 and newboundaries4+4 passed; subsequent desktop functional194-case cohort stopped15PASS/2FAIL/177unrun at two create-basics tests clicking before real editors were ready. Their bounded setup adaptations await both actual editors and conditions controls while preserving original field-error/focus/network assertions; targeted reruns and remaining functional/capture cohorts continue after finalperf slot. Older pre-fix create53PASS/2FAIL/22unrun remains historical only. No overallD117/UX/shared-screen/hostedCI completion asserted.

## Current native-availability UX checkpoint, 2026-11-26

Supersedes earlier availability/performance pending statuses for this exact source. UX confirmed a P1: footer reflected only conditions and silently rejected presses while editors were unavailable. Explicit loading/failed/available now propagates through outer lazy group and both actual editor runtimes to parent native-disabled actions with meaningful Ukrainian reason/aria-describedby/polite status; Cancel, conditions precedence and buffers remain. Independent review found module commit was too early; bounded correction waits for exact live Editor create plus initialized connected EditorContent, reports normal valid readiness before availability, and keeps initialized-invalid availability separate from document validation. Final focused critical rereview ctx_da7ec57abd21 APPROVED; no hooks/submit/access/disposal/revision guards changed. Fourteen disjoint focused files252/252, types/lint/format/diff PASS. Actual Tiptap lifecycle internal flag is a pinned vendor dependency requiring upgrade validation.

Root fresh build `.cache/d117-availability-final-build.log` exit0 and official size gate21/21 PASS: create180727/185000bytes, draft181195/185000bytes; only those two routes have raised caps,9synthetic/21actual selector checks PASS. BUILD_ID SHA2569F5F5121454FABE97D580EBC1D98D25431CB71D05140E178330239DC78DC8563. Root real draft-concurrency case desktop1/mobile1 PASS (actual409STALE_STATE; real metadataN+1/contentN+2 mismatch retains local state; coherent reload adopts both documents and clears old descriptionUndo; canonical readback verified). Exact title/id/correctauthor cleanup audit0. Details `.cache/d117-root-concurrency-report.md`.

QA current initial12/12 PASS acrossdesktop/mobile: actual held runtime-loading, failed and partial-retry states native-disable actions with exact specific reason, preserve keyboard0writes/buffer/noautoreplay and NEWexplicitSave exactly1PATCH/canonical. Full functional desktop discovered197 then stopped74PASS/2FAIL/121unrun. Root fixed those two test defects only: draft-limit keyboard scenario waits native editor-loading lock to clear before testing a different aria-disabled limit; TeamLead Clear scopes to that FormField because both combobox and richtext actions are named «Очистити». All original focus/AX/Enter/Space/0write/payload assertions retained. Root targeted2desktop+2mobile PASS on unchanged build. Thus functional completed desktop76/mobile2, remaining121/195 selected by pinned test-list inversion without duplicate passed work. These cohorts are still in progress, not green by extrapolation.

CurrentUX perf worker completed exactly one justified repeat after changed production UI:4groups20coldvisits120trusted paint actions,0failures/missingLCP/editorReady/firstTypedPaint/event samples,exit0,retries0,exactcleanup0,source and BUILD_ID unchanged. `.cache/d117-perf-currentUX-report.md` and matching metrics/accounting/run/hash snapshots. Median LCP/editor-ready ms: desktopcreate104/747,draft108/754; mobile4Gcreate744/3516,draft2008/3479. Maxpaint31.5msdesktop/42.2msmobile,CLS<0.0033desktop/<0.0182mobile. Existing thresholds pass; editor-ready~3.5s mobile remains separate unbudgeted latency, not fieldINP/instantness/old-versus-current speedup/saveP95/phone proof.

New-state QA captures desktop5PASS/mobile3PASS2D125darkskips, a11yscansPASS, correctedfixtureaudit0, source/buildstable; manifest `.cache/d117-qa-new-state-final-manifest.json` has18paths=9phase2PNG+9latestcopies against1958baseline/zero preexistingdirty. UX personally viewed all9phase2images and approved ready90/91 andpartialretry94; after body-end framing correction1desktop+1mobile PASS, UXctx_7874499f568d viewed updated92loading/93failed/94partial and CLOSED92/93framing gate with scoped visualAPPROVED, no new actionable UX blocker. Actual320px/200percent, Undo-image, physicalphone/keyboard, full functional/shared-published-editor/capture cohorts and hostedCI remain separate pending evidence. No overallD117 acceptance, commit/push/merge/deploy. Source frozen; QA owns runtime lock when needed, coordinator retains shared edit lease.
