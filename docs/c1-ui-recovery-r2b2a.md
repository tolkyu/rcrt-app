# C1-R2-B2a — error and pager recovery

STATUS: DONE within the unexposed renderer scope. 2026-12-06. MEDIUM complexity / standard UI risk. Independent review and conflict-free root integration are recorded below.

- Checkout: `D:/orca/recruiting-app/c1-feedback-controls`.
- Branch: `tolkyu/c1-feedback-controls`; exact clean starting HEAD/base: `44f7ccc921427566f7ffba8dff23c5f81b416a0d`.
- Own lease: `codex-c1-r2-b2a-07bc29a5-20261206`; release after clean pushed checkpoint.
- Files: `components/candidates/candidates-error.tsx` (43 lines), `components/candidates/candidates-pager.tsx` (37 lines), `tests/unit/candidates/feedback-controls.test.ts`, this evidence. Production: **80 lines**, below 400.
- Requirements: CAND-04, VIS-01/02, UI-06; presentation only. Original `D:/recruiting-wt/c1-ui` source remains untouched. No shared handoff/progress, skeleton, list, route or provider changes.

## Behavior and boundaries

Typed `ApiError` status 429 gets the existing Ukrainian advice, decorative Clock and explicit retry. Other values use the real shared SectionError without forwarding the error. Neither branch renders arbitrary error data. Parent owns terminal denial/access gates and pending state; this widget does not establish authorization or reopen access.

Pager renders the supplied loaded count using existing ICU copy, including zero, or the existing updating status. Load more exists only with `hasNext`; refreshing/loading disable it and loading uses existing copy. Both components invoke current props directly: no network, timer, async lock, selection, cursor persistence, count estimation or effects. Only the new test imports them.

## Source design review

| Before                                                   | After                                      | Why                                                                 |
| -------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------- |
| Recovery source omits the zero count                     | Existing ICU copy renders zero             | Supplied loaded count remains explicit; no inferred totals          |
| Recovery 429 retry lacks SectionError's explicit minimum | Same `min-h-11` token on the shared Button | Preserve shared error action target policy; no jsdom geometry claim |
| Two explanatory recovery comments                        | No production comments                     | Behavior is clear from code; no redundant narration                 |

Animate decision: no added motion for frequent list controls. Review-animations: approve scoped source, no new animation/CSS; shared Button motion unchanged. Break-ui guidance applied to zero/one/few/many/21 count, unknown/null errors, hostile server details, simultaneous pending states and withdrawn controls. No dev toggle or visual stress-test route was added; native wrapping, 320px, zoom, physical targets and assistive technology remain unverified.

## Executed validation

All commands ran in this checkout; direct installed binaries avoid package-manager module mutations.

| Command                                                                                                                                                                                                       | Result                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `corepack pnpm install --frozen-lockfile --ignore-scripts`                                                                                                                                                    | PASS; local dependencies only, no lock/config change or setup hooks |
| `.\node_modules\.bin\next.cmd typegen`                                                                                                                                                                        | PASS                                                                |
| `.\node_modules\.bin\tsc.cmd --noEmit`                                                                                                                                                                        | PASS                                                                |
| `.\node_modules\.bin\eslint.cmd components/candidates/candidates-error.tsx components/candidates/candidates-pager.tsx tests/unit/candidates/feedback-controls.test.ts --max-warnings=0`                       | PASS                                                                |
| `.\node_modules\.bin\vitest.cmd run --project unit tests/unit/candidates/feedback-controls.test.ts`                                                                                                           | PASS: 1 file, 22 mounted cases                                      |
| `.\node_modules\.bin\prettier.cmd --check components/candidates/candidates-error.tsx components/candidates/candidates-pager.tsx tests/unit/candidates/feedback-controls.test.ts docs/c1-ui-recovery-r2b2a.md` | PASS                                                                |
| `git diff --cached --check`                                                                                                                                                                                   | PASS                                                                |
| `rg -n 'CandidatesError\|CandidatesPager\|candidates-error\|candidates-pager' app components tests/unit/candidates/feedback-controls.test.ts`                                                                 | Definitions and test imports only; no exposure                      |

Tests use real NextIntlClientProvider, Button and SectionError, without component mocks. They cover typed versus untyped 429, generic 400/401/403/404/409/500/network/null errors, raw detail suppression, retry availability/pending/re-enable, current callbacks, unmount withdrawal, ICU cases, all refreshing/loading combinations, pager withdrawal and keyboard semantics. No CSS class snapshots or native geometry assertions.

Failures/corrections: initial read attempted nonexistent `components/shared/section-error.tsx`; corrected to the recovery source's actual `components/states/section-error.tsx`. No product or validation failures; zero automatic repair attempts. Formatting was applied before first validation. No accepted B0/B1a suites or full local CI repeated.

## Filled engineering self-check

Numbers below follow the 77 checklist items in `docs/engineering-self-check.md` at the exact base. Every item is classified; n/a is scoped to these unexposed presentation components.

| Items      | Result / evidence                                                                                                                                                           |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–8, 10–13 | n/a: no requests, writes, editor, forms, promises, caches, patches or reconciliation; pending is parent-owned and no internal async lock is authorized                      |
| 9          | checked for applicable retry callback identity via mounted rerender; toast/request portion n/a                                                                              |
| 14–15      | checked: no casts, scope construction, PII rendering, URLs, logs or telemetry                                                                                               |
| 16–20      | n/a: no lazy code, navigation, chunk loader or server action                                                                                                                |
| 21         | n/a: no audit events                                                                                                                                                        |
| 22         | checked: all renderer branches tested; server validation/idempotency behavior n/a                                                                                           |
| 23–25      | n/a: no helpers, rich-text or E2E data                                                                                                                                      |
| 26         | checked: deterministic props and locale; no clock/order/seed dependency                                                                                                     |
| 27         | n/a/deferred by dispatch: build and bundle gates prohibited; no route imports added                                                                                         |
| 28         | n/a: no form submission flow                                                                                                                                                |
| 29–31      | checked: 80 production lines; shared error/Button/types/messages; ICU supplied count                                                                                        |
| 32–48      | n/a: no skeleton, role DTO, eligibility rule, query key, test switch, refusals, validation, server mirror, E2E/API count, copied constants, optimistic flow or lazy feature |
| 49         | checked for typegen/typecheck/lint/22 scoped unit cases; integration/E2E deferred by dispatch                                                                               |
| 50–51      | checked: no production comments; only four authorized files, no tsconfig/screenshots changes or temporary source folders                                                    |
| 52         | n/a: no heavy run or shared lock taken                                                                                                                                      |
| 53         | n/a: no security finding identified; independent root review remains required                                                                                               |
| 54         | n/a: unexposed recovery, existing labels and no UX contract change                                                                                                          |
| 55–56      | checked: subtract/deslop/no-comments source review before checks; removed two redundant recovery comments, zero HOLD/MUST KILL findings; no later source repair             |
| 57         | n/a: no validators/fragments                                                                                                                                                |
| 58         | checked: typed existing ApiError, unknown error boundary, ComponentProps-derived test props; no casts/any/suppressions                                                      |
| 59         | n/a: recovery of absent modules rather than a reported existing bug; mounted behavior tests added before first validation                                                   |
| 60         | n/a: no cloned children                                                                                                                                                     |
| 61         | checked for handoff: NEEDS_REVIEW; independent review belongs to root; no worker delegation or completion claim                                                             |
| 62         | checked: only new mounted suite, run once; no passing accepted suite repeated                                                                                               |
| 63–71      | n/a: no shared extraction, key-scoped state, DTO field, predicate, spec deviation, delete, guarded table import, dates or deferred actions                                  |
| 72         | checked: focused Prettier on all four files                                                                                                                                 |
| 73–77      | n/a: no DB, shared-screen exposure, useMobile, server load or route import; runtime/browser/bundle gates deferred                                                           |

## Independent review and root integration

- Independent Sol Medium code-reviewer/source UI-QA review of exact `f6425f84c510fcac9c08eb3606c93fefee9d2187`: **APPROVED**, no blocking, should-fix or optional findings. The reviewer inspected all four files, real shared primitives, all 22 mounted cases and the production-consumer census; no passing suite was repeated.
- Root checked the clean pushed commit and final SHA256 against that review, then fast-forwarded recovery without conflicts. Product/test files are unchanged; no conflict-resolution test or repeated full suite was needed under D129. Existing candidate provider/authz/filter contracts are unchanged on current main `028e067`.
- Verified hashes: error `C19D209E6BECFE7E43A2153DC30ED2A143966E7498C43B8EBF4C9FCD0E4439FA`; pager `EA9F5F60F9BFB262D5D6E1EE9A669041A1155C1F2AD608E290380C68E7632C23`; test `022212F19DDE5EEEF37FC22C9F79FF04755E2D3B449322AF468CA31A61CE8B5B`.
- This completes the widget/source contract only. Browser/native geometry, parent denial/authorization behavior and whole-candidate-screen acceptance remain later consumer gates. The separate bootstrap sampler/performance review is not acceptance of this future screen.

## Remaining gates and baseline

No PR, main merge, deployment or whole-C1 acceptance. Build, route bundle size, browser/Playwright, screenshots, runtime performance/hydration, server authorization, actual assistive technology, phone and zoom gates are explicitly skipped/deferred by this dispatch. No API/DB/auth setup, environment copying, server changes or other worktree/module edits.

Single dispatched senior-fullstack worker, then separate independent review; no nested delegation. Orca receipts identify Sol Medium for both assignments. Token usage/cost and aggregate tool-call/elapsed metrics remain unknown, with no savings claim. Start was clean at the exact assigned base. Source commit is recorded above; this document's final revision follows root integration. Next: later consumer wiring and its explicit runtime/access gates.
