# ADR-022 — Published vacancy operational fields

- Status: slice A independently reviewed; local integration proofs passed; hosted CI pending.
- Scope: VAC-01-2b–2d; D75/D78/D115/D133/D134/D135/D136/D137.
- Dependencies: [ADR-012](012-vacancies-foundation.md), [ADR-018](018-vacancy-content-editing.md), [D137 security design](../security/review-d137-history-values.md).

## Command and permissions

`PATCH /api/v1/vacancies/{vacancyId}/fields`, operation `updatePublishedVacancyFields`, accepts `expectedVersion` and changed operational keys only. The strict schema reuses draft field validators; published `positionId` is a non-null UUID. Currency, when supplied, is USD/EUR/UAH. Response is a revision receipt `{id, version, updatedAt}`; clients reload canonical fields through existing scoped reads. No detail DTO or UI change belongs to slice A.

Field grants follow [the story matrix](../stories/phase-2.md#field--role-edit-matrix-published-vacancy-allowed-statuses-only). Common fields require a covering GLOBAL/VERTICAL/own-Team-Lead `vacancy.update` grant. Position requires the broad grant; probation requires `vacancy.probation_length.set`. No role-string bypass or new permission. Mixed grants form a union; withheld Admin grants at aal1 confer no rights.

## Ordering and locking

1. Existing route session/activity/CSRF/1 MiB/strict body validation; `vacancy.read` gate (pure Admin aal1 → MFA_REQUIRED). Service repeats input validation and consumes exactly one shared 30/user/minute token.
2. Initial scoped visibility: unknown/deleted/foreign/private → 404.
3. Actor users `FOR SHARE`, then role reload; requested position `FOR SHARE` whenever `positionId` is supplied, including equality with the initial read; vacancy `NO KEY UPDATE`. No user or position lock is first acquired after the vacancy lock. Position errors are deferred.
4. Explicit private-draft exception: after fresh activity/visibility, the author's own DRAFT or never-opened CANCELLED → 409 `VACANCY_FIELDS_LOCKED`, including a Recruiter author. Another author's row remains 404. This resolves the story's own-author clause; coordinator confirmation `msg_dd3c6410f8a3`. No field mutation or history follows.
5. Published: all supplied field grants on locked ownership → 403; OPEN/ON_HOLD check → 409 `VACANCY_FIELDS_LOCKED`; version → 409 `STALE_STATE`; changed position and merged salary validation; canonical no-op.
6. Changed position must be active, readable, same vertical. Foreign/unknown → 400 `invalid_position`; inactive → 409 `POSITION_INACTIVE`. An unchanged inactive position stays accepted. A salary change validates the entire merged tuple, supported new currency and exact decimal minor strings; unrelated edits can repair legacy enum/text without forcing a legacy currency change.
7. No-op returns existing revision/time, with no UPDATE/event/side/audit. A stale no-op remains stale. A real change performs one CAS/version bump and one event, side row and audit in the same transaction. Final fresh scoped read failure aborts the transaction.

Shape/lexical errors can precede scoped visibility, as in existing `defineRoute`; the 404 equality guarantee uses a valid body. Merged business errors follow locked grants/status/version. The shared route factory is unchanged.

Existing writers inspected: draft patch users→position→vacancy; publish users→position→CAS UPDATE; create users→position→INSERT. `assertLockedPositionUsable` extracts the existing position assertion; its old wrapper retains identical behavior. Races must prove position deactivation and that an editor waiting on position holds the actor lock but not the vacancy lock.

## Storage and disclosure

- Main event: exact `vacancy.updated`, vacancy subject/ID/correlation, real vertical, no candidate/application correlation, GENERAL, immutable `{v:1, fields:[canonical logical codes]}` only. No rich text, values, labels, hashes or snapshots.
- Side: strict `{schemaVersion:1, changes:[{field,old,new}]}`, exactly nine allowed logical fields, canonical order/unique, actual differences only. Salary is one strict `{minMinor,maxMinor,currency}` triple. Strict new values and bounded old decoders retain historical text byte-for-byte (no normalization), known legacy enum codes and ISO currency. No arbitrary JSON extension.
- Audit: `{version,...changedLogicalValues}` before/after from that same diff. `details={fields}` only. The generic scalar allowlist gains only exact camelCase field codes. No global SALARY bypass. The writer rejects malformed snapshots; audit detail and raw JSON receive the same action-aware strict projection. Invalid/purged values fail closed to null. Candidate-correlated `vacancy.updated` audit rows cannot disclose values, and candidateId remains internal.
- Existing draft/rich-content contracts remain names-only; content audit retains `{version}` before/after. No timeline reader in slice A. No notification, counter, priority, offer or probation-end update. There are no offer/probation tables in this phase's schema; D136 is a future-offer default, never an existing-probation extension.

Values are **stored in purgeable columns; purge/restore flow pending**. This is not completed deletion support. Live-history erasure is unauthorized; Deleted/ARCH-04 eligibility, strict subject/type selectors, exact-ID manifests, SELECT+RLS permissions, external authoritative erasure journal and fail-closed restore replay remain a separate OPEN dependency.

## Evidence

Validation, mutation matrix and self-check: [implementation contract](../vacancy-published-edit-contract.md). No build/browser/DB command runs until the orchestrator schedules the shared lock. Generated OpenAPI/Postman outputs are coordinator-owned before CI; this slice supplies source cases only.
