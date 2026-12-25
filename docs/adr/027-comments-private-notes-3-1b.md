# ADR-027: Phase 3.1b — Comments, @mentions, private notes

Status: Accepted (2026-12-25). D226–D236 are approved by the owner, D235 with the cut for a Team Lead of a closed application. Stories: `docs/stories/phase-3-1b.md`.

## 1. Context: code state (checked on `tolkyu/p31b-comments`, b90d141d)

| Fact                                                                                                                                     | Effect                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `comment.create` is declared on `candidate`; granted to all non-Finance roles with the same scope as `application.read`; no call site    | Retype to `application`; used as a capability only                    |
| `can()` narrows `OWN` to the owner for write permissions                                                                                 | Writing checks `application.read` (sourcer writes too, D178)          |
| `beyondSubmittedScope` (read scope without `SUBMITTED_TO_ME`) exists and already hides `application.handed_over` from a Team Lead (D225) | The D235 cut reuses it                                                |
| Move back sets `maxStageReached` to the target stage                                                                                     | HR and Team Lead lose comments after a move back with no extra code   |
| `candidateEventReadWhere` shows any event with a readable `application_id`; history row is in the lazy feed (ADR-026 R0)                 | One added condition for `comment.added`; the row costs no eager bytes |
| `server/audit` already lists `comment` as a candidate entity                                                                             | Add `private_note`                                                    |
| Migrations end at `0044_routing`; no open 3.3 branch adds one                                                                            | This ADR takes `0045_comments`                                        |

## 2. Decisions

| #   | Decision                                                                                               | Rejected                                                                        |
| --- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| 1   | A comment belongs to an application only; no `candidate_id` (differs from `docs/erd.md`)               | A second key that merge must keep in step                                       |
| 2   | The body lives in `comment_revision`; the current text is the latest revision                          | Text on `comment` plus a history table: two places to purge                     |
| 3   | Cut viewer: sees comments **created** up to the close, in the text they had at the close, plus his own | Filtering by `created_at` only: a later edit would tell him about the hand-over |
| 4   | Mention eligibility is computed in memory with `can(..., 'application.read', ref)`                     | A SQL copy of the read rule: two sources                                        |
| 5   | Comment text is nowhere except `comment_revision`                                                      | `entity_event_pii`: events would become the text store                          |
| 6   | Private notes have no permission code, no event, no change feed; every query carries `author_id = me`  | A role permission: Admin would get it by default                                |

## 3. Data: migration `0045_comments` (all tables `.enableRLS()`, no UPDATE or DELETE grants beyond the need)

| Table              | Columns                                                                                               | Constraints and indexes                                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `comment`          | `id, application_id, author_id, created_at, version, deleted_at, deleted_by`                          | FKs restrict; `version > 0`; `(deleted_at is null) = (deleted_by is null)`; index `(application_id, created_at desc, id desc)`, not partial |
| `comment_revision` | `comment_id, revision_no, body text null, written_at, purged_at`                                      | PK `(comment_id, revision_no)`; `body is null = purged_at is not null`; `body is null or length(body) between 1 and 2000`                   |
| `comment_mention`  | `comment_id, user_id, added_at`                                                                       | PK `(comment_id, user_id)`; index `(user_id, added_at desc)`                                                                                |
| `private_note`     | `id, candidate_id, author_id, body text null, version, created_at, updated_at, deleted_at, purged_at` | body checks as above; index `(author_id, candidate_id, created_at desc, id desc) where deleted_at is null`; index `(candidate_id)`          |

| Lifecycle             | Comments                                               | Private notes                                                              |
| --------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------- |
| Edit                  | new revision, `version + 1`                            | in place, `version + 1`; old text is not kept                              |
| Delete                | soft; revisions stay until purge; readers get a marker | soft; gone from the author's list                                          |
| Merge                 | follow the application, no change                      | `candidate_id` moves to the winner in the merge transaction; may exceed 50 |
| Vertical transfer     | follow the application scope                           | no change                                                                  |
| Candidate soft delete | hidden by scope                                        | hidden by scope                                                            |
| Purge (Phase 5)       | every revision `body = null`, `purged_at`              | `body = null`, `purged_at`                                                 |

Both body columns are personal data: add them to the purge list of `docs/erd.md` §3.8. The mention rows hold ids only.

## 4. Authorization (`server/authz/comment-scope.ts`, `private-note-scope.ts`)

`full = scopeWhere(ctx, 'application.read', beyondSubmittedScope)`.
`closed = stage in (REJECTED, WITHDRAWN, PROBATION_FAILED)`. `PROBATION_PASSED` is a success, not a close.

| Check              | Rule                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------- |
| Application gate   | `applicationReadWhere(ctx)`; no row → 404                                              |
| Comment visible    | `full or not closed or comment.created_at <= closed_at or author_id = me`              |
| Revision shown     | latest with `full or not closed or written_at <= closed_at or author_id = me`          |
| Deleted comment    | marker with author and creation time, no text                                          |
| Write              | application gate + `comment.create`; a cut viewer may write and sees his own           |
| Edit               | visible + `author_id = me`, else 403                                                   |
| Delete             | visible + author, or `comment.delete_any` [G, V] (new)                                 |
| History row        | for `comment.added`: `full or not closed or occurred_at <= closed_at or actor_id = me` |
| Task, mention list | same cut                                                                               |
| Private note       | `candidateReadWhere(ctx)` + `author_id = me`; anything else 404, Admin included        |

The cut applies only when the Team Lead role is the sole way to read. A Head Recruiter who is also the Team Lead sees all. An undone rejection clears `closed_at`, so he sees all again.

The DTO of a cut viewer must not show later changes: «змінено» derives from the shown revision number; `version` is sent only with `canEdit` or `canDelete`; mentions with `added_at > closed_at` are left out.

| Role            | Read and write comments             | Delete others | Own private notes |
| --------------- | ----------------------------------- | ------------- | ----------------- |
| Admin           | all                                 | yes           | yes               |
| Head Recruiter  | vertical                            | yes           | yes               |
| Recruiter       | owner or sourcer                    | no (403)      | cards he can open |
| Team Lead       | own, from «У тімліда», with the cut | no            | cards he can open |
| Head HR, HR     | vertical, from «Поліграф»           | no            | cards he can open |
| Finance, others | 404                                 | 404           | 404               |

## 5. Write transaction

| Step | Comment create or edit                                                                              |
| ---- | --------------------------------------------------------------------------------------------------- |
| 1    | rate limit (`consumeCandidateWriteLimit`), idempotency claim                                        |
| 2    | `lockAuthors(actor, mentioned ids)`: users `FOR SHARE`, sorted                                      |
| 3    | candidate `FOR NO KEY UPDATE`, application `FOR SHARE` with the read scope, re-check `candidate_id` |
| 4    | **take `now` here**, after the locks, so a comment written after a close is never stamped before it |
| 5    | validate mentions, insert, event, audit, change feed. No `version` or `lastActivityAt` change       |

The order matches every pipeline command (users → candidate → application), so no new cycle appears.

Private note: candidate row `FOR SHARE` with the read scope (conflicts with merge and delete), then `pg_advisory_xact_lock` on author and candidate, count ≤ 50, insert.

## 6. Mentions

| Item       | Rule                                                                                                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Candidates | active, activated users with a role in the application vertical, or Admin; without me. One query for users and roles, then `can()` per user with a context built as `aal2` |
| Extra      | candidate vertical ≠ application vertical → Admin only (mirrors `inCandidateVertical`); closed application → drop users whose context without Team Lead roles cannot read  |
| Response   | at most **10** `{userId, fullName, role}`; optional `q` matches the name; no cursor, no total, no email or phone; order owner, Team Lead, sourcer, then name               |
| Send       | `mentionIds[]` (unique, ≤ 10) checked again with the same function on locked users; any failure → nothing saved                                                            |
| Text       | plain text holds «@Name»; the DTO returns `mentions [{userId, fullName}]` for highlighting                                                                                 |
| Exposure   | a reader, a Team Lead included, can learn the names of the people who read this application, never the rest of the vertical                                                |

## 7. Events, audit, logs, live refresh

| Channel      | Content                                                                                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Events       | `comment.added {commentId, recipientUserIds?}`, `comment.edited {commentId, recipientUserIds?}` (new mentions only), `comment.deleted {commentId}`; strict Zod; `pii` null                   |
| History      | `comment.added` only; new filter `comments` (D232)                                                                                                                                           |
| Audit        | `comment.added/edited/deleted`, `private_note.added/edited/deleted`: actor, time, ids, `candidateId`; no before, after or details                                                            |
| Logs, Sentry | never log bodies or `q`; validation errors carry path and code only; a test posts a marker string and searches logs, events, audit and feed                                                  |
| Change feed  | entity `comment`, `entityId` = application id, vertical topic; invalidates comments, candidate history, `tasksMe`. A cut viewer may receive the opaque ping; his refetch returns nothing new |
| Notes        | no event, no feed; the author's other tabs refresh on focus                                                                                                                                  |

## 8. API (`/api/v1`, Zod `.strict()`, `Idempotency-Key` on POST)

| Method and path                            | Body or query                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------ |
| GET `/applications/{id}/comments`          | `cursor?` → 30 items, `nextCursor`                                             |
| POST `/applications/{id}/comments`         | `{body, mentionIds?}`                                                          |
| GET `/applications/{id}/mentionable`       | `q?` (≤ 100)                                                                   |
| PATCH `/comments/{id}`                     | `{expectedVersion, body, mentionIds?}`                                         |
| DELETE `/comments/{id}`                    | `expectedVersion`                                                              |
| GET, POST `/candidates/{id}/private-notes` | `{body}`; no cursor; all own notes, 50 at most unless a merge joined two lists |
| PATCH, DELETE `/private-notes/{id}`        | `{expectedVersion, body}`                                                      |

| Status | Cases                                                                                        |
| ------ | -------------------------------------------------------------------------------------------- |
| 400    | empty, over 2000, `body.mentionIds` `too_many` or `not_reader`, bad cursor                   |
| 403    | edit of another's comment; delete without the right                                          |
| 404    | application, comment or note outside the scope                                               |
| 409    | `STALE_STATE` (also an already deleted item), `PRIVATE_NOTE_LIMIT`, `IDEMPOTENCY_KEY_REUSED` |
| 429    | write limit; mention list: search limit                                                      |

## 9. Paging, task, card, performance

| Item           | Design                                                                                                                                                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comment page   | keyset `(created_at, id) desc`, 30, signed cursor bound to the application; UI shows newest last. One list query: lateral latest visible revision, mentions aggregated, author and his role                                                       |
| `EXPLAIN`      | list uses `(application_id, created_at, id)` and the revision PK; task uses `(user_id, added_at)`; notes use the partial index; seed with 200 comments on one application                                                                         |
| Task           | arm `MENTION` in `tasks.ts`: live mention of me within 3 Kyiv days (a removal after the close is not shown to a cut viewer), comment not deleted, application readable, cut applied; one row per application; no text. Dates from `task-dates.ts` |
| Card           | `candidate-comments` and `candidate-private-notes` are `lazy()` chunks preloaded like the history feed, fixed-size skeletons; phone tab «Коментарі»; no card SSR query                                                                            |
| Bundle         | limit 185 000 B stays. Eager additions: the tab value and two mount points. Measure in the first UI slice after R11; if short, move another block out, never raise the limit                                                                      |
| Mention picker | own chunk, loaded on the first «@»                                                                                                                                                                                                                |

## 10. Slices and parallel work (≤ ~400 lines)

| Id  | Content                                                                                                 | Depends | Against open 3.3 work                                                                | Extra review |
| --- | ------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------ | ------------ |
| K1  | Migration 0045, seed, erd purge list                                                                    | —       | free now                                                                             | performance  |
| K0  | Contract: events, `comment.delete_any`, retype, audit actions, scope builders with allowed/denied tests | K1      | after R12 lands (`candidate-scope.ts`, `audit-constants.ts`), or keep edits additive | security     |
| K2  | Comment service and API, revisions, cut tests, history condition                                        | K0      | free                                                                                 | security     |
| K3  | Mention list and validation                                                                             | K2      | free                                                                                 | security     |
| N1  | Private notes service, API, merge move                                                                  | K0      | free                                                                                 | security     |
| H1  | History row and filter                                                                                  | K2      | free (`uk.json` only)                                                                | —            |
| V1  | Comments chunk: list and composer                                                                       | K2      | component free; **mount after R11**, before or after R13 by agreement                | performance  |
| V2  | Picker, edit, delete                                                                                    | K3, V1  | free after V1                                                                        | —            |
| V3  | Private notes chunk                                                                                     | N1      | same mount rule as V1; one agent mounts both                                         | —            |
| T1  | Task «Вас згадали»                                                                                      | K3      | **after R9** (`tasks.ts`, home)                                                      | performance  |
| Q1  | E2E, Newman, screenshots, bundle, PROGRESS                                                              | all     | after R11, R13                                                                       | —            |

Parallel: K1 → K0 → (K2, N1) → (K3, H1) → (V1, V3) → V2 → T1 → Q1. OpenAPI and Postman are generated at integration.

## 11. Deviations from the stories

| Story                                                | This ADR                                                                                                                                                               |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| «Closed application shows all comments»              | Not for a cut viewer (D235)                                                                                                                                            |
| D228 «old text is not shown»                         | One exception: a cut viewer sees the text as it was at the close                                                                                                       |
| «Comments of a closed application» for every Lead    | A Team Lead keeps comments of a passed probation                                                                                                                       |
| Mention list: all matching readers                   | At most 10, narrowed by typing                                                                                                                                         |
| Every edit makes a revision (§3)                     | A save with unchanged text and mentions writes nothing. A change of mentions only writes the event, but no revision and no «змінено»                                   |
| A cut viewer sees nothing after the close            | One exception: a comment deleted later shows him the marker «Коментар видалено», without the text, time or person of the deletion                                      |
| Nobody else can count private notes                  | One exception: Admin sees the audit rows of adding, editing and deleting a note (D192), without the text                                                               |
| Slice plan: K1 → K2                                  | A contract slice K0 keeps shared files in one place                                                                                                                    |
| Note list after a merge above 50                     | All notes are listed, as the story asks. New notes are refused until fewer than 50 remain                                                                              |
| DELETE and an unchanged PATCH of a note (§8)         | DELETE answers with the deleted note; an unchanged text writes nothing                                                                                                 |
| Replay of a create whose note was deleted since      | 409 `STALE_STATE`                                                                                                                                                      |
| `comment_mention` is `comment_id, user_id, added_at` | Migration 0047 adds `removed_at`: a dropped mention is soft-removed; `UPDATE (added_at, removed_at)` granted. A cut viewer does not see a removal made after the close |
| Mentions checked again on send (§6)                  | On edit only new mentions are checked; a kept person who lost access stays, gets no access and no new event                                                            |
| Edit with `mentionIds` (§8)                          | Omitted keeps the mentions; sent is the full new set, also when the text is unchanged                                                                                  |
| No free text with names in a query (SEC-ADR-021 B-6) | `q` of the mention list is a GET query as §8 says; the application does not log URLs                                                                                   |

## 12. Risks

| Risk                                                                                          | Mitigation                                                              |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| The cut has four read paths (list, history, task, mention list)                               | One builder; one test per path with a comment and an edit after a close |
| After a move back and a Team Lead change the new Lead reads the former Lead's comments (D227) | Accepted by D227; show to the owner if it matters                       |
| Free text holds contacts or salary that a Team Lead may not see (D20)                         | Composer hint (D236); no technical filter                               |
| Text leaks through error reporting or request logging                                         | Marker-string test; security review                                     |
| Card bundle headroom                                                                          | Lazy chunks, measure before mounting                                    |
| Eligibility loop over vertical staff                                                          | Staff is tens of people; revisit above 500                              |

## 13. Requirements from the K0 security review (2026-12-25)

`commentScopes().application` hides comments of a deleted, merged or purged candidate. The service slices must also:

| #   | Requirement                                                                                                                                                            |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Use the `application`, `comment`, `revision` and `mention` scopes together in lists and counts. Writes check again after the locks, then take `now`                    |
| 2   | Do not authorize with `can('comment.create', application)`: it denies the sourcer. Edit needs a visible comment and its author; delete needs the author or `deleteAny` |
| 3   | For a cut viewer, take «edited» from the shown revision. Send `version` only with `canEdit` or `canDelete`. A deleted comment returns no text and no mentions          |
| 4   | Apply the same cut and candidate check to history, tasks and the mention list. Add `comment.added` to history only together with `scopes.event`                        |
| 5   | Allow at most 10 mentions and check the users again after the lock. Test that comment text and the search text never reach logs, events or audit                       |
