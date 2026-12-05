# M8-C — request footer source checkpoint

2026-12-05; base `284d5d3`, isolated `tolkyu/m8-request-actions`. SIMPLE complexity / small visual risk; M8 / VAC-04 / UI-04. Assigned engineer owns the two local request classes and this report under root lease `codex-m8c-request-20261205`; configured Sol Medium, no nested agents. Token/cost totals unavailable.

| Before                                                                              | After / source change                                           | Why                                                       |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------- |
| Owner-started unchanged A request at390px, light/dark: exit and submit each358×44px | Both local mobile classes use `h-12`; desktop remains `md:h-10` | Existing design-system mobile sticky-action target is48px |

- Only product diff: two `h-11` → `h-12` replacements in `components/vacancies/vacancy-request-form.tsx`. Shared frame, handlers, labels, disabled/pending reasons, keyboard shortcuts, submit/leave guard and permissions are unchanged.
- Original rendered mismatch and four private diagnostic images remain in sibling B `.cache/m8c-inspection`; [visual report](ux/review-m8-c.md). Those are pre-fix observations of A, not post-fix or B acceptance.
- Frozen B artifact `hdkvuI4jsm-fYpZuz0us2` and its owner-started-server workflow are untouched. No build, server action, browser, database, commit or push by this engineer.

## Executed checks

- Initial `corepack pnpm` validation wrappers did not execute their tools: pnpm11 attempted dependency reconciliation for the new checkout and aborted with `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`. No purge, install override or `CI=true` was allowed. Existing dependency junction was retained.
- Direct existing dependency CLI entrypoints then ran without installation: `node node_modules/vitest/vitest.mjs run --project unit tests/unit/vacancy-request.test.ts tests/unit/vacancies/use-request-vacancy.test.ts`: **59/59 PASS**, two files. Existing behavior tests reused; no class-mirroring test added.
- `node node_modules/next/dist/bin/next typegen`, `node node_modules/typescript/bin/tsc --noEmit`, focused ESLint, Prettier and `git diff --check`: **all exit0**. No `tsconfig.json` or screenshot changes.
- Root subsequently ran one isolated production build and the existing size-config/size-limit CLIs directly under the shared lock: all exits0 at `78e99cb`, artifact `gQKSYprxcBkbRA2LgDyr_`, finished16:36:24UTC. Request route162.12kB gzip/180kB cap; all route caps PASS. Correct route verified in the generated manifest/config and size log. Private logs `.cache/m8c-runtime/{build,size}.log`; no speedup/runtime claim, no C server started, frozen B unchanged.
- Subsequently integrated B branch `fd5a817` as merge `8414b5b`. Only conflict was the documentation insertion in PROGRESS; both checkpoints retained, formatting/marker/diff checks PASS. All four B source/test files are byte-identical to B; request form is byte-identical to `78e99cb`. No passing unit suite repeated for documentation resolution. The standalone C artifact above is historical; a fresh combined build is required before C runtime. [Exact64-case inventory and guarded runner preparation](qa-m8-c.md).
- **Fresh combined build complete:** at `0dc7e22`, artifact `DFu8T3DkqpeEbrYjP4Zcd`, finished19:24UTC. Build/config/size exits0; request162.12kB and positions163.71kB gzip, both180kB caps; all route caps PASS. Logs `.cache/m8c-runtime/combined-{build,size}.log`, result `combined-result.json`. Root reverified exact route entries and unchanged reviewed B/C product files. This supersedes the standalone C artifact for runtime.
- Exact64-ID runner bound to this combined artifact and source head; private B auth files copied without exposing cookies. Owner manual switch requested because automatic server launch was rejected (`blocked by policy`). Current C manifest still404 at last observation, so no C browser execution or post-fix48px acceptance is claimed. B170 tests and six-image review are complete and are not repeated here.
- B subsequently merged as`e02f251` after all13 full hosted jobs SUCCESS on`76758d6` (run`47560412476`). C synchronized main as`6299df8`, retaining both PROGRESS records; full runtime-input diff versus built`0dc7e22` is empty. No repeated build/units for docs and images integration. Post-merge main CI`47561906460` pending; C runtime still blocked on owner switch, exact manifest404 at19:52UTC.

## Engineering self-check

- **Checked:** actual branch/base, assigned lease, exact two-class diff, preserved concurrent files and original mismatch. No type casts, comments, new imports/dependencies, hooks, duplicate domain rules, motion or shared primitive edits.
- **Checked:** submit/mutation/cache/error/keyboard logic is byte-unchanged; existing59 request cases pass. Editor, idempotency, reconciliation, authorization, PII/audit and database changes are n/a because this patch changes only local heights.
- **Checked:** lazy imports, skeletons, field validation, DTO visibility, URL/query keys and responsive variant detection are unchanged; no new asynchronous failure path or number-bearing UI copy.
- **Checked:** focused static/unit checks and unintended-file review. No concurrent heavy run launched. No successful full suite repeated, no data reset/reseed or rate-limit change.
- **Build/size PASS; pending, not waived:** actual post-fix48px mobile/40px desktop geometry, sticky-footer field/focus reachability and lean changed-request captures/UX review. Shared-screen inventory must include whole `vacancy-request.spec.ts`; `vacancy-content-ui.spec.ts` also references the request route and requires owning-consumer classification before the final union. No E2E executed here.
- **Checked:** root inspected the exact two-class diff and confirmed unchanged desktop/handlers; the small non-risk exception applies without a separate reviewer. **Pending:** integration/publication gates. This source checkpoint does not close C1, M8-C or Phase2 acceptance.

Manual verification after an accepted build: seeded `vasyl.tl@demo` → vacancies → request; check exit/submit48px at390px and40px at1440px, reach the final fields by normal scroll/Tab, then check submit/leave behavior through the complete request regression matrix.
