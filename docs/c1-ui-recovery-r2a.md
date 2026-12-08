# C1-UI-R2-A — candidate access lifecycle

**Scoped PASS**, 2026-12-04. MEDIUM complexity / critical PII and isolation risk. Baseline `746b49c`; [plan](architecture/c1-ui-r2-integration-plan.md). Headless controller only: no route, candidate renderer or main acceptance.

## Implementation

- `components/candidates/use-candidates-access.ts`: 291 production lines. Candidate-local checking/readable/unavailable gate, terminal latch and captured generation guards. The gate closes before cancellation; query objects retained by observers are stripped, inactive entries removed, and terminal added/updated entries cannot restore candidate data.
- Effective server-provided grants are compared conservatively, including permission, scope, stage and sorted vertical IDs. The existing verified actor/session provider key remains the identity boundary; no new client authorization authority.
- Normal cleanup removes candidate queries and invalidates old guards. Candidate denial leaves unrelated caches intact; final session loss reuses the existing central all-cache purge/reload. Injected refresh runs once while current. Local-reset and refresh failures are recorded without logging their contents.
- `tests/unit/candidates/access.test.ts`: 26 mounted cases using real layout/provider/QueryClient/query factories/API client/schemas with controlled external session/service/fetch fixtures. No server, schema, navigation, global provider/query-client, translation or original-WIP edits.

## Validation and repairs

- Targeted seven-file run: **107/107 PASS** after callback repair. The final state-priority/type correction reran the affected access file: **26/26 PASS**; the other 81 unchanged earlier passes are retained, not a second final-head full run.
- Final `corepack pnpm typecheck`, focused ESLint and Prettier on both files PASS. Root verified exact producer hashes and consumer census; no production consumer exists.
- Initial access run: 8 PASS / 12 FAIL from inactive cache-entry recreation. One added-event repair; subsequent 20/20 and extended 24/24 PASS. The new-key hydration concern received independent final proof, without an independent pre-fix failing capture.
- Throwing local-reset regression failed before one bounded catch/`clearFailed` repair. Independent security also reproduced candidate data remaining after final401 when that callback interrupted the central handler. Both failure histories remain in [security evidence](security/review-c1-ui-r2a.md).
- Final typecheck caught TS2367 after a local state-priority adjustment; one redundant narrowed condition was removed, then typecheck and the affected 26 cases passed. No failure received a third repair or weakened assertion.
- [Independent critical code review](review-c1-ui-r2a.md) APPROVED; distinct mounted nonterminal 400/429/500 recovery proof **3/3 PASS**. [Security](security/review-c1-ui-r2a.md) scoped PASS; final new-key hydration and throwing-reset/global401 proofs **2/2 PASS**. [Independent QA](qa-c1-ui-r2a.md) scoped PASS; **3/3** distinct mounted proofs cover lifetime refresh, late refresh rejection and one refresh after sibling denials. Frozen source hashes remain unchanged; no QA repair.
- No build, browser, application API/DB, screenshots, bundle measurement or hosted C1 CI. These remain exposure/delivery gates. Current main is unaffected by this recovery branch.

## Consumer contract and remaining gates

- Supply current verified grants and required read keys; honor `enabled`, detach reads on unavailable, and show personal data only while readable and the query succeeds. Reset local state and guard deferred actions. If `clearFailed` is true, unavailable UI must hide local search text/buffers; erasure was not proved.
- One controller owns the candidate surface. This is not push revocation, unseen scope-change detection or a guarantee for arbitrary direct cache calls/multiple independent controllers.
- Generation detects changed read keys. Different raw searches with equal/colliding hash keys are not detected: R2-B must explicitly dispose/reset by actual query changes, test forced collisions, gate READY input, and connect filters/pagination/real rows without stale cursor/data.
- R1 hash/closure/validated-filter limits remain. R2-C canonical return paths, R2-D server hydration, renderer/tags recovery, real browser identity/denial/Back/BFCache, design/performance/route budgets and final hosted CI remain open. The shared key-factory additions also require final bundle accounting before C1 delivery.
- Root lease `codex-c1-r2-20261204`; source/test and review ownership disjoint. No persistent data changes or deployment. Usage/cost unknown; no speed or savings claim.
