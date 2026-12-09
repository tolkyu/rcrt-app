# C1-UI-R2-A — independent QA

STATUS: DONE — **scoped PASS**. 2026-12-04; baseline `746b49c`, `tolkyu/c1-ui-recovery`. Assigned `qa-engineer` responsibility at critical High; MEDIUM complexity / critical PII and isolation risk. Requirements: CAND-04, VIS-01/02, D20/D52/D143; acceptance is limited to R2-A in [the integration plan](architecture/c1-ui-r2-integration-plan.md).

Owned output: this report and ignored `.cache/c1-r2a-qa-proof.test.ts` / `.cache/c1-r2a-qa.vitest.ts`. Shared root lease `codex-c1-r2-20261204`; no nested agent, lease operation, source edit, commit or push. Other workers' edits preserved.

## Frozen baseline and retained evidence

| File                                                         | SHA256                                                             |
| ------------------------------------------------------------ | ------------------------------------------------------------------ |
| `components/candidates/use-candidates-access.ts` (291 lines) | `F6BAB2619A8175F6E6476EBBDB190C1A483FB15D4DB26DEC38E1AE91DF73037A` |
| `tests/unit/candidates/access.test.ts` (26 cases)            | `B0F3B3385616A25A3422F521FD05DA1EB324A73B60DA9DC82783E87C2D4A6DBF` |

Hashes verified before and after QA. Read all26 existing cases before choosing new probes. Producer evidence in `.cache/c1-r2a-implementation.md`:107 targeted passes/7files after callback repair; final priority correction26/26 access passes plus typecheck, focused lint and format PASS. Other81 results are retained unchanged evidence, not a repeated final-head107 run. This QA did not repeat those suites.

Repair attribution remains with the producer: initial added-event recreation failure8PASS/12FAIL → one cache-added repair →20/20PASS; expanded24/24PASS; throwing-clear regression1FAIL/24filtered → one callback failure repair → targeted107/107PASS; final TS2367 → one impossible-comparison correction →26/26PASS and static gates. No QA product repair or erased failure evidence.

## New actual-code proofs

Command: `corepack pnpm exec vitest run --config .cache/c1-r2a-qa.vitest.ts` — **3/3 PASS,1file, exit0**;1.96s reported. First run passed; zero QA repair attempts.

The proof mounts real `AppLayout`, `AppProviders`, QueryClient, query observers, query factories, API client and this hook. External session/service/Next shell fixtures and fetch are controlled. It injects exact error transitions into real cached queries to exercise cache dispatch, React cleanup and native microtasks; it does not simulate a second controller or global auth handler. Synthetic successful empty pages/options establish an initially readable cache.

| Negative path                                                         | Observed assertions                                                                                                                                                                      |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 403 then synchronous unmount before deferred refresh                  | Gate false synchronously; captured token stale; local reset once; queued refresh never called after draining microtasks; candidate cache empty; unrelated cache preserved.               |
| 404 starts pending refresh; unmount; new provider; reject old refresh | Old token stale/cache empty; rejection handled without an unhandled error; new client differs, stays readable and retains its own local text/current token; reset and refresh each once. |
| Same-turn options403 and list404, then same-session layout rerender   | First terminal403 retained; token stale; local text empty; visible=false; reset and refresh each once; no candidate cache resurrection; unrelated cache preserved.                       |

No sleeps, real DB/browser/build, shared-resource lock or data changes. Existing producer held-response proofs are retained. Security owns new-key hydration and throwing-clear/final401 global purge proofs; code review owns400/429/500 recovery proofs. These were not duplicated by this QA.

## State/data protocol and limits

- Caller must supply verified server-provided effective grants and all actual required candidate `readKeys`. Every effective grant field is compared: permission, scope, stage and sorted vertical IDs; all effective dependencies matter, including candidate contacts/application/vacancy reads. Grant/read ordering is normalized; unseen server revocation is not detected.
- Identity isolation comes from real `AppLayout`'s verified `userId:sessionId` provider key. Equivalent same-session grants/MFA refresh preserve the provider. The controller accepts neither an actor string nor an authorization decision from a URL/client role.
- Consumer must pass `enabled: access.enabled`, detach reads when unavailable, display rows/options only when readable and their own queries succeeded, clear its actual local buffers and guard deferred actions with captured validity. `clearFailed` means its callback did not erase its buffer: unavailable UI must hide local PII even then.
- One controller owner per candidate provider scope is required: cleanup purges the candidate prefix. Multiple independent simultaneous owners are outside this contract.
- Epochs detect changed read keys. Different raw q with equal hash/readKeys is **not detected** here; raw-q disposal/collision and debounce/filter/pagination integration are R2-B gates. No memory-zeroization claim.
- Terminal success/hydration cannot reopen this lifetime. Candidate-local MFA/403/404 preserves unrelated data; final session401 uses the existing central all-cache handler. New QA probes use local403/404 only and make no additional global401 claim.
- No production candidate renderer exists. These mounted probes establish no Next runtime, server authorization, route/nav, actual screen, browser/BFCache/MFA return, layout, bundle/runtime performance or overall C1/Phase2 acceptance. Real renderer and R2-B/C/D/browser gates remain open.

## Code quality (thermo-nuclear)

No blocking finding in the frozen slice. The candidate-local class keeps lifecycle/cache state in one291-line module; the hook is a small React adapter. Canonical query keys, shared `ApiError`/session-loss detection, serialized grant type and existing provider/global handler are reused. No server authz duplication, raw-q serialization, casts, `any`, placeholder, logging, global refactor or clear structural simplification was identified. The651-line mounted test file exceeds the production-module guideline only as a cohesive test harness and26 cases; no production component crosses400 lines.

Applied `typescript-best-practices`, `thermo-nuclear-code-quality-review`, `deslop` and `no-comments` as read-only review. Comments retained for input contract and non-obvious cancel-without-revert behavior;0 deletions, no HOLD/MUST KILL. No implementation was authorized by this QA assignment.

## Filled engineering self-check

- **checked:** ownership/lease, baseline/dirty paths and hashes; only report plus distinct ignored proof written; no other worker edits reverted; no tsconfig, screenshots, dependency or generated route change.
- **checked:** positive readable baseline, exact403/404 transitions, stale callbacks, one-reset/one-refresh behavior, local clearing, detached cache cleanup, pending rejection handling and new lifetime isolation. Other failure branches retain attributed producer/security/code evidence above.
- **checked:** shared key factory, verified layout identity, server-supplied grant contract, candidate-only purge versus central session handler. No PII query-string/log/storage/history changes; POST search remains a read.
- **checked:** deterministic controlled fixtures, real framework objects, native microtask draining, no time-of-day/order dependency, no sleeps, no shared seed or E2E fixture. New proof passed without repair or weakened assertions.
- **checked:** minimal comments/types and bounded source; no unchecked branded scope cast, suppression, duplicate domain validator or new guarded DB reader. Report/ignored-proof formatting and tracked whitespace checked; frozen source static gates retained, not rerun.
- **n/a — mutation/submit:** no write, idempotency/retry adoption, form/editor shortcut, optimistic state, reconciliation, audit action/label, CAS, assignment picker, delete/restore, date semantics or DB row ordering changed.
- **n/a — lazy/render/UI:** no new chunk, loader/schema import, viewer field, toast, menu/dialog, UX label, skeleton, viewport/motion or shared screen edit; no screenshot/UX/E2E claim.
- **n/a — build/performance/integration:** no route import/consumer added; assignment prohibits DB/browser/build/heavy runs. Route size and runtime budgets cannot be accepted from this hook. Root owns final CI/integration and later full-screen gates.
- **n/a — repair/refactor:** no production bug fix or shared helper extraction by QA, no TDD repair claim; producer repair evidence retained above. Zero QA subagents. No deferred security finding or spec deviation introduced.

Next: root combines scoped code/security/QA findings and retains real-consumer gates before exposure. Tool/model: Codex critical High assignment; exact runtime model/token/cost/tool aggregates unavailable, no efficiency claim.
