# C1-R2-C0 — pure candidate return-path contract

2026-12-06; source baseline `eab9f30`. MEDIUM complexity / critical auth and PII risk. Sol High architect source review only; no test/runtime acceptance. CAND-04, VIS-01/02, D143, ADR-021 B-6. No owner product decision is required for this helper-only scope.

## Ownership and interface

- Implementation owns only new `lib/candidate-return-path.ts` (≤100 lines) and `tests/unit/candidates/return-path.test.ts` (≤300); total ≤400 lines. No existing caller/parser/auth/middleware/storage/provider/route edit.
- Export `canonicalCandidateReturnPath(value: string): string | null`. `null` means outside this helper's scope, never an authorization result or fallback.
- Input is a relative target string, not an outer login URL or URL object. Remove the literal fragment, then split at the first literal `?`. Recognize only case-sensitive `/candidates` and `/candidates/`; normalize that one trailing slash to `/candidates`.
- Other paths return `null`: external/protocol-relative URLs, card/deep routes, repeated slashes, case/encoded route aliases and unnormalized dot paths. Never extract a local pathname from an external URL or recursively decode a route.
- For a recognized list, use `URLSearchParams` → `parseCandidatePageFilters` → `candidatePageUrlSearch`. Append `?` only for a nonempty serialized result. No storage/globals/network/logging/server imports or copied auth validator.

## Filter and encoding rules

- Retain only stage/vacancy/vertical/owner/source/pool, in existing serializer order. Existing parser owns enums, UUID normalization, exact decoded-key multiplicity and `pool=1`; discard malformed/duplicate filters independently, preserving unrelated valid ones.
- Drop q/cursor/tags/next/selection and unknown parameters. Syntactically valid unknown IDs remain valid syntax, without a lookup or permission claim.
- Query decoding happens once via URLSearchParams: `%73tage` is stage, so literal+encoded duplicates are discarded; `%2573tage` stays unknown. An encoded `#` in a value is data, not a fragment separator. Nested next is discarded, never followed.
- The framework extracts an outer next once; double-encoded next still starting `%2F` remains invalid to server validation. Encoded route aliases remain outside scope; actual framework alias behavior needs separate proof before exposure. Rejected values/raw q must not appear in diagnostic messages or test titles.

## Mandatory later composition, not C0 wiring

Server validation must see the **full original input first**, including length, controls and backslashes. Compute `accepted = safeNextPath(original, '')`; if empty, return the caller's existing fallback unchanged. Otherwise use `canonicalCandidateReturnPath(accepted) ?? accepted`. Never shorten before validation, canonicalize a fallback or replace safeNextPath with this helper.

This preserves the 512-character limit, auth/origin rejection and dot-segment normalization: accepted `/x/../candidates?...` can become a list; `/candidates/../profile` remains profile; dot-to-protocol-relative remains rejected. A client helper must not import server/auth or establish a second validator.

Later middleware reduces only its server-validated original request target before overwriting x-pathname. Page/login reduce accepted targets before encoding/rendering next. Client persistence may reduce an already server-accepted next prop/trusted current candidate location **before** storing; untrusted localStorage reads must reach server validation in original form before reduction. Preserve confirm/MFA gates, final server revalidation and blocked/missing/expired-storage fallbacks. Actual caller ordering/privacy is not established by composition tests alone.

Keep syntactic `pool=1` pre-auth, when verified grants are unavailable. After auth, verified scope uses existing `withoutHiddenPoolFilter` before query construction/serialization for partial readers; API scope remains independent. No helper role flag or client boolean authorizes pool visibility.

## Focused cases and gates

| Area               | Required proof                                                                                                                                                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Canonical list     | Bare/trailing-slash list, fixed order/all six filters, UUID lowercasing, q/cursor/unknown/fragment removal, idempotence                                                                                                                        |
| Parser reuse       | Every duplicate key, encoded-key duplicates, bad enum/UUID/pool independently dropped with other valid filters retained                                                                                                                        |
| Scope/encoding     | Exact root matching; deep/card/external/encoded/dot aliases return null; encoded values and once/double-encoded outer next; no recursive decode                                                                                                |
| Actual composition | Import real safeNextPath in tests: unsafe/overlength/control/backslash/auth inputs still reject even if stripping would shorten them; empty/custom/candidate-looking fallback unchanged; normalized candidate and noncandidate paths preserved |
| Pool boundary      | Syntax preserved pre-auth; real withoutHiddenPoolFilter removes for partial scope and retains when allowed, without claiming a tested boolean is authorization                                                                                 |

High engineer → independent critical code review → separate security and QA; typecheck, focused lint/format, new helper/composition tests and bounded filters/navigation/safe-redirect dependency tests. No repeated full local CI. Composition is tested only in the new test file; existing callers remain untouched and the helper remains unexposed.

Before later caller exposure: real middleware/page/login/confirm/MFA ordering, raw-q persistence/telemetry, scope/session/denial/blocked-storage/Back/BFCache and route-alias behavior; recensus/run all changed shared-screen specs from the [R2 plan](c1-ui-r2-integration-plan.md), then locked production build/size/runtime/performance and screenshots/hosted CI. No acceptance or waiver from this source-only design.
