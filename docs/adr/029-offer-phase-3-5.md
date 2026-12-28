# ADR-029: Phase 3.5 — Offer («Офер»)

Status: **Draft, waits for the owner** (2026-12-28). Q-252 – Q-262 are not answered. The design uses the recommended answers; `[Q-nnn]` marks every dependent point, §3 shows the effect of another answer. Stories: `docs/stories/phase-3-5.md`. Patterns: ADR-028.

## 1. Context: code on `main`

| Fact                                                                                                            | Effect                                                   |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Stage `OFFER` is reachable; reject, withdraw, move back and undo work there (D241)                              | Add offer effects only                                   |
| `writePolygraph` does locks, CAS, keyed hash, replay, events, audit, change feed for in-place writes            | Extract the shell; offers use it, no copy                |
| `offer.read`, `offer.salary.read`, `offer.draft`, `offer.send`, `offer.outcome.record` are declared and granted | One new code only (`offer.file.read`)                    |
| `file_object` allows bucket `offer` (PDF ≤ 5 MB, `uploaded_by` may be null); the storage adapter has `upload`   | No file schema change                                    |
| `app_setting.offer_validity_days` = 5; reasons `OFFER_DECLINED_BY_CANDIDATE`, `SALARY_MISMATCH`, `OTHER` exist  | Reused                                                   |
| Routing counts only `PROBATION`, `PROBATION_PASSED` from `vacancy_stage_count`                                  | Add accepted offers (D182)                               |
| 5-minute jobs run from `pg_cron` (`CRON_SCHEDULED_JOBS`), `vercel.json` is a daily backstop                     | The expiry job joins both                                |
| No `offer` tables, routes or screens; no PDF library; `app/fonts` holds WOFF2 subsets only                      | Add `@react-pdf/renderer` (MIT, free) and full TTF fonts |
| Migrations end at `0047`                                                                                        | Offer migration takes the next free number at merge      |

## 2. Decisions

| #   | Decision                                                                                                                 | Rejected                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| 1   | One row per offer version; the stage never changes by an offer action                                                    | Mutable offer with a history table                                   |
| 2   | Every offer write locks the application and raises `application.version`; no second staleness token                      | A version counter on the offer                                       |
| 3   | A past term counts as expired on every read and write; the job only records it                                           | Trust in the job time; lazy writes on reads                          |
| 4   | `valid_until` is the **exclusive** instant 00:00 Kyiv of the day after `valid_through`                                   | 23:59:00 (refuses the last minute)                                   |
| 5   | Salary and terms leave the server through one route only (`GET …/offer`); card, board, lists and history never hold them | Salary in the card payload or RSC HTML                               |
| 6   | The letter is rendered on the server, stored per version and never rendered again                                        | Render on each download (template changes would alter an old letter) |
| 7   | Company name and signature title are template columns, edited by Admin                                                   | Environment variables (a deploy for a text change)                   |
| 8   | The template body is the existing restricted rich-text document; merge fields are text tokens `{{…}}` from a closed list | A custom editor node; HTML templates                                 |

## 3. Open questions: what changes with another answer

| Q     | Design (recommended)                                                    | Other option                              | Schema                                                    | API and code                                                                                                     |
| ----- | ----------------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Q-252 | Head HR and Admin form and mark; signer is the Head HR; Admin picks one | б) HR may mark; в) HR does all            | none (`signer_id`, `prepared_by`, `sent_by` are separate) | б) new code `offer.mark_sent`; в) grant `offer.send` to HR, `signerId` required from HR                          |
| Q-253 | Others see no draft, no PDF, no decline comment                         | б) they see all                           | none                                                      | Grant `offer.file.read` to the other roles; no route change                                                      |
| Q-254 | Sending date chosen at forming; 5 days from `app_setting`               | б) count from the mark; в) days per offer | none (`validity_days`, nullable date group)               | б) no `letterDate` input, dates set by «Надіслано вручну», PDF has no date; в) `validityDays` in the letter body |
| Q-255 | After the term only «Нова версія»                                       | б) late entry with the answer date        | none (`answered_on`)                                      | `answeredOn` in accept and decline; plan allows `EXPIRED → ACCEPTED \| DECLINED`; task stays                     |
| Q-256 | A new version replaces the sent one at once; Head HR, Admin             | б) HR drafts, the old one stays live      | none (separate `DRAFT` and `SENT` unique indexes)         | Supersede moves from «Нова версія» to «Надіслано вручну»; grant rule changes; `currentOffer` returns two rows    |
| Q-257 | «Нова версія» over an accepted one, with a comment                      | б) not possible                           | none                                                      | Plan refuses `ACCEPTED`; `comment` leaves the body                                                               |
| Q-258 | Letter text is not edited per offer                                     | б) edited per offer                       | none (`letter_body`, unused in а)                         | `letterBody` in draft bodies; renderer prefers it; card gets a lazy editor; purge nulls it                       |
| Q-259 | Send and accept only on `OPEN`; all places taken = warning              | б) block when full                        | none                                                      | Code `VACANCY_FULL`; accept takes the vacancy `FOR UPDATE` to serialise the last place                           |
| Q-260 | `MONTH`, `YEAR`; range is monthly; compare one currency only; year ÷ 12 | б) month only                             | none                                                      | Schema refuses `YEAR`; the division goes                                                                         |
| Q-261 | Three reasons; «Інше» needs a comment                                   | б) full rejection list                    | none (FK to `rejection_reason`)                           | Code filter removed                                                                                              |
| Q-262 | Nothing to reassign                                                     | б) responsible person                     | none (`responsible_user_id`, null in а)                   | Set at draft; open-work check, reassignment route and dialog; tasks filter by the person                         |

`letter_body` and `responsible_user_id` exist only for Q-258 б and Q-262 б. If the owner confirms а) before slice A0 merges, drop them.

## 4. Data (RLS enabled; no DELETE grant; column-level UPDATE grants)

### 4.1 `offer`

| Group   | Columns                                                                                                                                                          |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Key     | `id, application_id, version_no smallint, status, created_by, created_at, updated_at`                                                                            |
| Terms   | `salary_amount_minor bigint, salary_currency char(3), gross_net, pay_period, start_date date, probation_days smallint, additional_terms, letter_body jsonb`      |
| Letter  | `letter_file_id, template_id, template_version, signer_id, signer_name, prepared_by, prepared_at`                                                                |
| Term    | `letter_date date, validity_days smallint, valid_through date, valid_until timestamptz`                                                                          |
| Outcome | `sent_by, sent_at, answered_on date, confirmed_start_date date, accepted_at, declined_at, decline_reason_code, decline_comment, outcome_recorded_by, expired_at` |
| End     | `superseded_at, superseded_by, superseded_cause, superseded_comment`                                                                                             |
| Other   | `responsible_user_id` `[Q-262]`, `purged_at`                                                                                                                     |

| Constraint                                                                                                                               | Purpose                         |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `status` in `DRAFT, SENT, ACCEPTED, DECLINED, EXPIRED, SUPERSEDED`; `version_no >= 1`                                                    |                                 |
| `salary_amount_minor > 0`; `salary_amount_minor is not null or purged_at is not null`                                                    | money; purge                    |
| currency in `UAH, USD, EUR` (D158); `gross_net` in `GROSS, NET`; `pay_period` in `MONTH, YEAR` `[Q-260]`                                 |                                 |
| `probation_days` 30–90; `additional_terms` ≤ 2000; comments ≤ 500                                                                        | D190, PROB-02                   |
| Letter group: all null or all set                                                                                                        | formed letter                   |
| Term group: all null or all set; `valid_through >= letter_date`                                                                          | split from the letter `[Q-254]` |
| `SENT, ACCEPTED, DECLINED, EXPIRED` ⇒ `sent_at, sent_by`, letter and term groups                                                         |                                 |
| `ACCEPTED` ⇒ `accepted_at, confirmed_start_date, answered_on`; `DECLINED` ⇒ `declined_at, decline_reason_code`; `EXPIRED` ⇒ `expired_at` |                                 |
| `SUPERSEDED` ⇒ `superseded_at`, `superseded_cause` in `NEW_VERSION, CLOSED, MOVED_BACK`                                                  | two card texts                  |
| Trigger: outside `DRAFT`, terms, letter and term columns never change; only purge may null them                                          | «a sent version never changes»  |

| Index                                               | Serves                                                |
| --------------------------------------------------- | ----------------------------------------------------- |
| UQ `(application_id, version_no)`                   | list, latest version, board lateral                   |
| UQ `(application_id) where status = 'DRAFT'`        | one draft                                             |
| UQ `(application_id) where status = 'SENT'`         | one sent; «draft or sent» is a service rule `[Q-256]` |
| UQ `(application_id) where status = 'ACCEPTED'`     | one acceptance; routing count, task                   |
| `(valid_until, id) where status = 'SENT'`           | expiry job                                            |
| `(letter_file_id) where letter_file_id is not null` | orphan file cleanup                                   |

### 4.2 `offer_template`

| Columns                                                                                              | Rules                                                                               |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `id, name, body jsonb, company_name, signer_title, version, is_active, created_by, updated_by, [ts]` | UQ `lower(name)`; UQ `(is_active) where is_active`; migrations insert no row (D190) |

`version` is the optimistic lock of the template screen. v1 has one active row. Old versions are not kept: each letter keeps its PDF.

### 4.3 Money and dates

| Item        | Rule                                                                                                                    |
| ----------- | ----------------------------------------------------------------------------------------------------------------------- |
| Money       | integer minor units + currency; API carries a digit string (`amountMinor`), as vacancy salary                           |
| Range check | pure `salaryOutsideRange(terms, vacancyRange)` in `bigint`; year: compare `amount` with `bound × 12` `[Q-260]`          |
| Dates       | `start_date`, `letter_date`, `valid_through`, `confirmed_start_date` are Kyiv calendar dates                            |
| Boundary    | `valid_until = kyivInputToIso(valid_through + 1 day, 00:00)`; live iff `now < valid_until`; Kyiv midnight always exists |

## 5. States

`effective(offer, now)` = `EXPIRED` when `status = 'SENT'` and `now >= valid_until`, else `status`. Every guard and view uses it.

| Action          | From (effective)                           | To                                     | Guards                                                                                | Event                               |
| --------------- | ------------------------------------------ | -------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------- |
| create first    | no version                                 | `DRAFT` v1                             | terms valid; vacancy not `CANCELLED`                                                  | `offer.drafted`                     |
| edit            | `DRAFT`                                    | `DRAFT`, letter and term groups nulled | vacancy not `CANCELLED`                                                               | `offer.updated`                     |
| form letter     | `DRAFT`                                    | `DRAFT` with letter                    | `OPEN` `[Q-259]`; template; signer; `letterDate >= today`; `start_date >= letterDate` | `offer.letter_prepared`             |
| mark sent       | `DRAFT` with letter                        | `SENT`                                 | `OPEN`; `today <= valid_through` `[Q-254]`                                            | `offer.sent`                        |
| accept          | `SENT`                                     | `ACCEPTED`                             | `OPEN`; `confirmedStartDate >= letter_date`                                           | `offer.accepted`                    |
| decline         | `SENT`                                     | `DECLINED`                             | any vacancy status                                                                    | `offer.declined`                    |
| expire (system) | `status = 'SENT'`, term past               | `EXPIRED`                              | application live at `OFFER`                                                           | `offer.expired`                     |
| new version     | latest `DECLINED`, `EXPIRED`, `SUPERSEDED` | new `DRAFT` n+1                        | vacancy not `CANCELLED`                                                               | `offer.drafted`                     |
| new version     | `SENT` `[Q-256]`                           | old `SUPERSEDED`, new n+1              | vacancy not `CANCELLED`                                                               | `offer.superseded`, `offer.drafted` |
| new version     | `ACCEPTED` `[Q-257]`                       | old `SUPERSEDED`, new n+1              | comment; `OPEN` (else the acceptance is lost and nothing can be sent)                 | same                                |

- Stage other than `OFFER` → `INVALID_TRANSITION`.
- A write that replaces or closes a `SENT` row with a past term records `EXPIRED` and `offer.expired` first, then supersedes. Statistics keep the fact.
- A new version copies the terms of the latest one. A past `start_date` may be copied; forming refuses it.

```ts
export type OfferStatus =
  'DRAFT' | 'SENT' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'SUPERSEDED';

export function effectiveStatus(offer: OfferFacts, now: Date): OfferStatus;
export function validity(
  letterDate: KyivDate,
  days: number,
): {
  validThrough: KyivDate;
  validUntil: Date;
};
export function offerPlan(
  offers: readonly OfferFacts[],
  command: OfferCommand,
  facts: {
    stage: Stage;
    vacancyStatus: VacancyStatus;
    vacancyDeleted: boolean;
  },
  clock: Clock,
):
  | { ok: true; writes: readonly OfferWrite[] }
  | { ok: false; code: OfferRefusal };
export function offerExit(
  offers: readonly OfferFacts[],
  to: 'REJECTED' | 'WITHDRAWN' | 'POLYGRAPH',
  clock: Clock,
): readonly OfferWrite[];
export function offerActions(
  offers: readonly OfferFacts[],
  facts: OfferViewFacts,
  grants: ReadonlySet<PermissionCode>,
  clock: Clock,
): readonly OfferAction[];
```

## 6. Effects

| Trigger                                   | Offer versions                                                             | Application, candidature                                    | Places, routing, tasks                         |
| ----------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------- |
| Accept                                    | `ACCEPTED`                                                                 | stays `OFFER` until 3.6                                     | counts as a taken place; parallel task appears |
| Decline, expire                           | `DECLINED`, `EXPIRED`                                                      | stays `OFFER`; no close, no routing (D190, ROUTE-05)        | task «Нова версія оферу або відмова»           |
| Reject, withdraw                          | `DRAFT, SENT, DECLINED, EXPIRED` → `SUPERSEDED (CLOSED)`; `ACCEPTED` stays | closed                                                      | place free (the count needs stage `OFFER`)     |
| Move back → «Поліграф»                    | all, `ACCEPTED` included → `SUPERSEDED (MOVED_BACK)`                       | new polygraph attempt (D241); refused on `CANCELLED` (D202) | place free                                     |
| Undo of a rejection                       | none                                                                       | back to `OFFER`                                             | a kept `ACCEPTED` counts again                 |
| New version over accepted                 | `SUPERSEDED (NEW_VERSION)`                                                 | stays                                                       | place free; parallel task goes                 |
| Candidate, application or vacancy deleted | rows kept                                                                  | 404                                                         | gone from tasks and counts                     |
| First day (3.6)                           | unchanged                                                                  | → `PROBATION`                                               | counted by stage counters, not twice           |

| Vacancy status | Draft, edit        | Form, mark sent    | Accept             | Decline, expire | Reject, withdraw | Move back |
| -------------- | ------------------ | ------------------ | ------------------ | --------------- | ---------------- | --------- |
| `OPEN`         | yes                | yes                | yes                | yes             | yes              | yes       |
| `ON_HOLD`      | yes                | `VACANCY_ON_HOLD`  | `VACANCY_ON_HOLD`  | yes             | yes              | yes       |
| `FILLED`       | yes                | `VACANCY_NOT_OPEN` | `VACANCY_NOT_OPEN` | yes             | yes              | yes       |
| `CANCELLED`    | `VACANCY_NOT_OPEN` | `VACANCY_NOT_OPEN` | `VACANCY_NOT_OPEN` | yes             | yes              | refused   |

`[Q-259]` for the two middle columns. A pause does not stop the term.

| Topic                 | Rule                                                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Headcount             | `committedCount` = probation counters + `ACCEPTED` offers of live applications at `OFFER` on the vacancy (D182). `FILLED` by hires is 3.6                    |
| Places warning        | `committedCount >= headcount` → `PLACES_TAKEN` in the letter and accept dialogs; no block `[Q-259]`                                                          |
| Races for a place     | Two accepts, or accept against routing, may both pass: warning only, vacancy stays `FOR SHARE`                                                               |
| Parallel applications | Both accepts allowed (D188). Owners of the candidate's other active applications get a task; nothing closes by itself; Team Lead gets none                   |
| Exit hook             | `applyTransition` calls `offerExit` when the stage leaves `OFFER` to `REJECTED`, `WITHDRAWN` or `POLYGRAPH`, like `cancelOpenAttempt`. Never for `PROBATION` |

## 7. Writes and concurrency

`writeApplicationRecord` = the shell of `writePolygraph`: users `FOR SHARE` sorted (actor, signer) → candidate → vacancy `FOR SHARE` → application `FOR UPDATE` → offer rows → stage row CAS on `expectedVersion`. `Idempotency-Key` on every write; `requestHash` is the keyed HMAC (a salary is guessable); the replay answer is `ApplicationDto`, without salary.

| Race                                                                                 | Result                                                      |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Two first drafts; mark against reject; accept against expiry, decline or new version | one wins, the other 409 `STALE_STATE`                       |
| Double click                                                                         | one write (idempotency)                                     |
| Template saved between render and commit                                             | the letter stays; it stores `template_version`              |
| Expiry job against any write                                                         | the job rechecks status and term under the application lock |

## 8. Authorization

Order: no `application.read` grant → 404; no action grant → 403; application out of read scope → 404. Finance → 404.

| Action                                                    | Code                                   | Allowed                                                         | Denied                                   |
| --------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------- | ---------------------------------------- |
| Template read, edit, preview                              | `settings.reference_data.manage` (2FA) | Admin                                                           | others 403; Finance 404                  |
| See state, versions, dates                                | `offer.read`                           | Admin, Head Recruiter, owner or sourcer, Team Lead, Head HR, HR | Finance, out of scope 404                |
| See terms of a sent version                               | `offer.salary.read`                    | same                                                            | same                                     |
| See draft terms, decline comment, PDF, preview `[Q-253]`  | `offer.file.read` (**new**, `[G, VP]`) | Admin, Head HR, HR                                              | field absent; file URL 404               |
| Create, edit draft; new version after declined or expired | `offer.draft`                          | Admin, Head HR, HR                                              | Recruiter, Head Recruiter, Team Lead 403 |
| New version over `SENT` or `ACCEPTED` `[Q-256, Q-257]`    | `offer.send`                           | Admin, Head HR                                                  | HR 403                                   |
| Change probation length                                   | `probation.length.set`                 | Admin, Head HR                                                  | HR 403 (unchanged value accepted)        |
| Form letter, mark sent, signer list `[Q-252]`             | `offer.send`                           | Admin, Head HR                                                  | HR 403                                   |
| Accept, decline                                           | `offer.outcome.record`                 | Admin, Head HR, HR                                              | others 403                               |
| Ready message `[Q-252]`                                   | `offer.send`                           | Admin, Head HR                                                  | absent                                   |
| Reject, withdraw, move back, undo                         | existing `application.*`               | `authz-matrix.md`                                               | as there                                 |

Every write also needs `application.read` (Head HR, HR: from «Поліграф», own vertical). The sourcer who is not the owner reads and gets no actions.

## 9. Salary protection

`restricted` = SQL predicate of `offer.file.read`. A non-restricted query selects terms only `case when restricted or sent_at is not null`. A draft that was never sent stays hidden even after it is `SUPERSEDED`.

| Channel                         | Content                                                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET …/offer`                   | the only JSON with amounts; `Cache-Control: no-store`; no RSC prefetch; audit `offer.salary_viewed {versionNo[]}` when it returns a salary |
| Card, board, lists, stepper     | state code only                                                                                                                            |
| Events                          | `{offerId, versionNo, recipientUserIds?}`; `drafted`/`updated` add `salaryOutsideRange`, shown in history to restricted readers only       |
| Audit                           | action and field names; **no** `before`/`after`, no values                                                                                 |
| Idempotency store               | route name, keyed hash                                                                                                                     |
| Logs, Sentry, URLs, change feed | ids and error codes only; never bodies or file names                                                                                       |
| Calendar, search, tasks, export | no amount, no offer date; nothing indexed                                                                                                  |
| Ready and cancellation messages | a date only                                                                                                                                |

| Event                                    | Addressees                                             |
| ---------------------------------------- | ------------------------------------------------------ |
| `offer.drafted`                          | Head HR of the vertical                                |
| `offer.updated`, `offer.letter_prepared` | —                                                      |
| `offer.sent`                             | owner, Team Lead                                       |
| `offer.accepted`, `offer.declined`       | owner, Team Lead, Head HR                              |
| `offer.expired`                          | owner, Head HR (actor «Система»)                       |
| `offer.superseded`                       | owner, Team Lead when the version was sent or accepted |

Audit also: `offer.file_url_issued`, `offer_template.changed`. All `offer` rows carry `candidate_id`. A per-role snapshot test of card, board, history, tasks and offer responses asserts the table above.

## 10. API (`/api/v1`, Zod `.strict()`; writes need `Idempotency-Key` and `expectedVersion`)

`terms` = `{amountMinor, currency, grossNet, period, startDate, probationDays, additionalTerms?}`.

| Method and path                           | Body                                          | Response                                                        |
| ----------------------------------------- | --------------------------------------------- | --------------------------------------------------------------- |
| GET `/applications/{id}/offer`            | —                                             | `OfferView`                                                     |
| POST `…/offer/versions`                   | `{terms?, comment?}`; `terms` required for v1 | `ApplicationDto`                                                |
| PATCH `…/offer/draft`                     | `{offerId, terms}`                            | `ApplicationDto`                                                |
| GET `…/offer/signers`                     | —                                             | id, name of active Head HR `[Q-252]`                            |
| GET `…/offer/letter-preview`              | —                                             | `application/pdf`, watermark, not stored; rate limited, audited |
| POST `…/offer/letter`                     | `{offerId, letterDate, signerId?}` `[Q-254]`  | `ApplicationDto`                                                |
| GET `…/offer/versions/{offerId}/file-url` | `?disposition=inline\|attachment`             | `{url}`, 60 s, audited                                          |
| POST `…/offer/sent`                       | `{offerId}`                                   | `ApplicationDto`                                                |
| POST `…/offer/accept`                     | `{offerId, confirmedStartDate}`               | `ApplicationDto`                                                |
| POST `…/offer/decline`                    | `{offerId, reasonCode, comment?}` `[Q-261]`   | `ApplicationDto`                                                |
| GET, PUT `/settings/offer-template`       | `{version, body, companyName, signerTitle}`   | template or `null`                                              |
| GET `/settings/offer-template/preview`    | —                                             | `application/pdf`, field names as values                        |
| GET `/api/cron/offer-expire`              | `CRON_SECRET`                                 | job stats                                                       |

```ts
export interface OfferView {
  readonly applicationVersion: number;
  readonly state: OfferStatus | 'NONE' | 'PREPARING';
  readonly versions: readonly {
    id: string;
    versionNo: number;
    state: OfferStatus;
    supersededCause?: 'NEW_VERSION' | 'CLOSED' | 'MOVED_BACK';
    terms?: OfferTerms;
    letter?: { letterDate: string; validThrough: string; signerName: string };
    sentAt?: string;
    confirmedStartDate?: string;
    decline?: { reasonCode: string; comment?: string };
  }[];
  readonly actions: readonly OfferAction[];
  readonly warnings: readonly ('SALARY_OUTSIDE_RANGE' | 'PLACES_TAKEN')[];
  readonly defaults?: { probationDays: number };
  readonly message?: { validThrough: string };
  readonly cancellation?: { letterDate: string };
}
```

`PREPARING` = a non-restricted reader while the latest version is a draft; the draft is not in `versions`. `message` appears for a live `SENT` or formed draft. `cancellation` appears for an actor who may close a sent version; the client takes it before the write.

| Status | Codes                                                                                                                                                                                            |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 400    | field errors: `required`, `positive`, `date_in_past`, `before_letter_date`, `probation_range`, `not_eligible` (signer), `unknown_reason`, `unknown_field`, `nothing_changed`                     |
| 403    | missing grant; `MFA_REQUIRED`                                                                                                                                                                    |
| 404    | out of scope; file or preview without the read right                                                                                                                                             |
| 409    | `INVALID_TRANSITION`, `STALE_STATE`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `OFFER_EXPIRED`, `OFFER_LETTER_MISSING`, `OFFER_LETTER_OUTDATED`, `OFFER_TEMPLATE_MISSING`, `OFFER_TEMPLATE_CHANGED` |
| 429    | write, URL and preview limits                                                                                                                                                                    |
| 503    | `OFFER_RENDER_FAILED`, storage unavailable; nothing saved                                                                                                                                        |

## 11. Letter PDF

| Item      | Design                                                                                                                                                                                                                                                                                                                                                    |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Library   | `@react-pdf/renderer`, server only, Node runtime, `server/integrations/pdf/`; `serverExternalPackages`; never in a client bundle                                                                                                                                                                                                                          |
| Font      | full static TTF of Noto Sans (OFL) regular, bold, italic, bold italic, committed with the licence; `outputFileTracingIncludes` for the three render routes (fonts and the library files that the build trace misses: hyphenation data, standard fonts); hyphenation callback returns the whole word, a word over 40 characters may break without a hyphen |
| Test      | render with `і ї є ґ ’ ₴ €` and no-break spaces; extract text; no missing glyph                                                                                                                                                                                                                                                                           |
| Fields    | `{{ПІБ кандидата}}`, посада, вертикаль, зарплата, валюта, брутто/нетто, період, дата виходу, випробувальний термін, додаткові умови, дата листа, дійсна до, ПІБ керівника HR, назва компанії                                                                                                                                                              |
| Placement | logo (committed asset, optional) on top; signature block = `signer_title` + `signer_name`; no stamp                                                                                                                                                                                                                                                       |
| Format    | `uk-UA` long dates and grouped money, built from the minor-unit string, no float                                                                                                                                                                                                                                                                          |
| Safety    | the document tree maps to PDF primitives; values are text, never markup; no remote images or links fetched; unknown token refuses the save                                                                                                                                                                                                                |

Forming, in three steps so that no lock is held during the render:

1. Check grants and scope; read terms, template, signer, names. A stale `expectedVersion` skips the render and goes to step 3 (replay or `STALE_STATE`).
2. Render; insert `file_object` `PENDING` (bucket `offer`, `owner_type 'offer'`, `owner_id` = offer, `uploaded_by` = actor) and commit; upload.
3. In the write transaction: plan, mark the file `READY`, set the letter and term groups.

| Failure or change              | Result                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Render, upload or commit fails | nothing on the offer; the `PENDING` file goes with `files-cleanup`                                                  |
| Draft edited or formed again   | old file is unreferenced; `files-cleanup` purges `READY` offer files older than 24 h with no `offer.letter_file_id` |
| Draft superseded               | keeps its file                                                                                                      |
| Download                       | `offer.file.read`; `offer-{versionNo}.pdf`; `noopener noreferrer`                                                   |

| Before the owner supplies   | Works                                                                                                   | Does not                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Letter text, company name   | schema, drafts, renderer, template screen, preview, seed with a clearly marked test template, all tests | forming in production (`OFFER_TEMPLATE_MISSING`) |
| Logo                        | everything; the letter has no logo                                                                      | —                                                |
| Signature title, requisites | everything; typed into the template                                                                     | —                                                |

## 12. Expiry job `offer-expire`

| Item        | Design                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trigger     | `pg_cron` every 5 min (add to `CRON_SCHEDULED_JOBS`); daily `vercel.json` backstop. `cron:schedule` must run again on the hosted database               |
| `job_run`   | `job_name = 'offer-expire'`, `run_key` = 5-minute slot, lease as `handover-finalize`                                                                    |
| Query       | `status = 'SENT' and valid_until <= $now` by the partial index, keyset, batch 500, 45 s budget                                                          |
| Per row     | own transaction: candidate → vacancy → application lock; recheck; `EXPIRED`, `expired_at = now`; version bump; event, audit (actor system), change feed |
| Skip        | answered, superseded, closed, moved, deleted                                                                                                            |
| Idempotency | the status condition; a second run finds nothing                                                                                                        |
| Lateness    | history shows the job time (≤ 5 min after midnight; up to a day if `pg_cron` fails); access is refused from `valid_until` in any case (§2, decision 3)  |
| DST         | the instant is fixed at forming. 30.03.2027 → `valid_until` 30.03 21:00 UTC; 13.02.2027 → 13.02 22:00 UTC. The job has no time-of-day logic             |

## 13. Tasks

| Task                                        | For            | Condition (live application at `OFFER`)                                           |
| ------------------------------------------- | -------------- | --------------------------------------------------------------------------------- |
| «Створіть офер»                             | Head HR        | no version, or latest `SUPERSEDED`; vacancy not `CANCELLED`                       |
| «Надішліть офер»                            | Head HR        | `DRAFT`; vacancy `OPEN`                                                           |
| «Внесіть відповідь на офер»                 | HR and Head HR | `SENT`, `valid_until > now`                                                       |
| «Нова версія оферу або відмова»             | Head HR        | latest `DECLINED` or `EXPIRED`, or `SENT` past the term                           |
| «Офер прийнято: перевірте іншу кандидатуру» | owner          | own active application whose candidate has another one at `OFFER` with `ACCEPTED` |

No Admin tasks, no buttons, no amounts. The parallel task starts from the owner's applications (board owner index), not from all accepted offers, which grow after 3.6. 3.6 widens it to `PROBATION`.

## 14. Purge (Phase 5) and deactivation

| Item       | Design                                                                                                                                                                                    |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Purge      | null `salary_amount_minor, additional_terms, letter_body, decline_comment, superseded_comment`; set `purged_at`; offer files `PURGED` and removed. Status, dates, currency, versions stay |
| ROLE-06    | nothing to reassign `[Q-262]`; `signer_name` is kept on old letters                                                                                                                       |
| No Head HR | only Admin could send, but no name can be printed: see Q-263                                                                                                                              |

## 15. Performance

| Path       | Hot query                                                                                             | Budget measure                               |
| ---------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Card offer | versions by `(application_id, version_no)`; scope in the same statement; ≤ 3 queries in `Promise.all` | loads only at `OFFER` or when versions exist |
| Board chip | lateral latest version by the same index, only for `stage = 'OFFER'` rows                             | no extra round trip                          |
| Tasks      | from `application` at `OFFER` by the board indexes, join by the partial or unique offer index         | no sequential scan                           |
| Routing    | accepted count: `application_vacancy_stage_idx` → accepted unique index                               | one subquery per vacancy of the group        |
| Expiry job | partial index                                                                                         | constant when empty                          |
| Letter     | render and upload, `maxDuration` 30 s                                                                 | target p95 < 3 s; not a page load            |

- `EXPLAIN` on the perf seed (add ≈3,000 offers): card, board, task arms, routing group, job.
- Candidate card room is about 5.5 kB. Card adds only a `next/dynamic` mount and query key (≤ 1 kB). Block, draft, letter, accept, decline and new-version dialogs are separate lazy chunks.
- The card must not import offer Zod schemas statically.
- The rich-text editor loads only on the template screen.

## 16. Slices (≤ 400 changed lines, tests included)

| ID  | Content                                                                     | Files (main)                                                                          | Depends        | Needs                      |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------- | -------------------------- |
| E0  | Extract `writeApplicationRecord` from `writePolygraph`, no behaviour change | `server/services/shared/`                                                             | —              | nothing                    |
| A0  | Migration, schema, grants, trigger, repositories                            | `server/db/schema.ts`, `migrations/`, `server/repositories/offer*.ts`                 | —              | nothing                    |
| D0  | Pure domain: states, plan, exit, validity, range, actions, tests            | `server/domain/offer/`                                                                | —              | nothing (Q rules isolated) |
| K0  | Events, audit, error codes, `offer.file.read`, matrix tests                 | `server/events`, `server/authz/`                                                      | —              | nothing                    |
| P0  | Renderer, fonts, tokens, render test                                        | `server/integrations/pdf/`, `lib/offer-template.ts`, `next.config.ts`, `package.json` | —              | nothing                    |
| A1  | Template service, API, preview                                              | `server/services/offer-template.ts`, routes, OpenAPI, Postman                         | A0, K0, P0     | nothing                    |
| B6  | Exit hook in close and move back                                            | `server/services/application-transition.ts`, `shared/offer-exit.ts`                   | A0, D0, K0     | nothing                    |
| B5  | Expiry job, cron route and schedule                                         | `server/jobs/`, `app/api/cron/`, `scripts/cron-schedule.ts`, `vercel.json`            | A0, D0, K0     | nothing                    |
| B8  | Routing count                                                               | `server/repositories/routing-group.ts`                                                | A0             | nothing                    |
| B8b | Parallel-application task                                                   | `server/repositories/tasks.ts`, `task-scope.ts`, `uk.json`                            | A0             | text                       |
| A2  | Template screen                                                             | `app/(dashboard)/settings/`, `lib/nav.ts`, `uk.json`                                  | A1             | texts                      |
| B1  | Draft, edit, new version after declined or expired                          | `server/services/offer-draft.ts`, routes                                              | E0, A0, D0, K0 | Q-260                      |
| B7  | Offer view, redaction, salary audit, board state                            | `server/services/offer-read.ts`, board, history                                       | B1             | Q-253                      |
| B2  | Signers, preview, form, file URL, cleanup                                   | `server/services/offer-letter.ts`, `files-cleanup`                                    | B1, P0         | Q-252, Q-254, Q-258        |
| B3  | Mark sent, messages                                                         | `server/services/offer-sent.ts`                                                       | B2             | Q-259                      |
| B4a | Accept, decline                                                             | `server/services/offer-outcome.ts`                                                    | B3             | Q-255, Q-261               |
| B4b | New version over sent and accepted                                          | `offer-draft.ts`                                                                      | B4a            | Q-256, Q-257               |
| T1  | Offer tasks                                                                 | `tasks.ts`, `task-scope.ts`                                                           | B8b            | texts                      |
| U1  | Card block, draft dialog, versions                                          | `components/offer/`, card mount                                                       | B7             | texts                      |
| U2  | Letter, message, mark, answer, board chip, history rows                     | same                                                                                  | B4b, U1        | texts                      |
| Q1  | Seed, E2E, Newman, screenshots                                              | `server/db/seed/`, `tests/`                                                           | all            | —                          |

| Wave | In parallel                    | Note                                              |
| ---- | ------------------------------ | ------------------------------------------------- |
| 1    | E0, A0, D0, K0, P0             | start now                                         |
| 2    | A1, B6, B5, B8                 | no answers needed                                 |
| 3    | B1, A2, B8b                    | answers, texts                                    |
| 4    | B7 and B2 → B3 → B4a → B4b; T1 | one merge at a time for `openapi.json`, `uk.json` |
| 5    | U1 → U2                        | card panel                                        |
| 6    | Q1                             |                                                   |

Security review: K0, P0, B2, B6, B7. Performance check: B7, B8, B8b, T1, U1. Audit labels and UI texts wait for approval (stories §5).

## 17. Consequences

- One transition shell serves polygraph and offer writes.
- Each card view of an offer with a salary adds one audit row.
- The function bundle grows by the PDF library and fonts; only two routes load them.
- No email, no signature service, no paid service (D209, D190).

| Risk                                           | Mitigation                                         |
| ---------------------------------------------- | -------------------------------------------------- |
| Salary leaks through a new reader              | one route, one SQL predicate, snapshot tests       |
| PDF library fails on Vercel (fonts not traced) | render test on a preview deployment in P0          |
| `pg_cron` misses a call                        | refusal does not depend on the job; daily backstop |
| Acceptance by mistake                          | new version with comment `[Q-257]`                 |

## 18. Corrections needed elsewhere (not made here)

| Document                    | Correction                                                                                                                                                                  |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stories/phase-3-5.md`      | Template screen also has company name and signature title (new texts)                                                                                                       |
| `stories/phase-3-5.md`      | New version over `ACCEPTED` needs an `OPEN` vacancy (§2.3 says draft is allowed everywhere)                                                                                 |
| `stories/phase-3-5.md`      | Hidden group never sees terms of a never-sent version; the out-of-range history row is for restricted readers only                                                          |
| `stories/phase-3-5.md`      | Slices: add E0, P0, B8b; B5 needs no answer                                                                                                                                 |
| `erd.md` `offer`            | `version` → `version_no`; drop `email_status` (also the §4 denorm row); `template_id` nullable; `valid_until` exclusive midnight, not `sent_at + days`; new columns of §4.1 |
| `erd.md` `offer`            | Split the `DRAFT`/`SENT` unique index (N10, N11); IDX-38b adds `id`; purge row adds the comment columns                                                                     |
| `erd.md` `offer_template`   | `body_doc` → `body`; add `company_name`, `signer_title`; one active row; the «global or per vertical» mark closes                                                           |
| `pipeline-state-machine.md` | T15: no `templateId` input; T16 removed; T16b: no `sentOn` input; T17: start date not before the letter date; T23b, T24 supersede offers                                    |
| `pipeline-state-machine.md` | §9 offer row: add `ACCEPTED → SUPERSEDED`; §6 types: offer actions live in `domain/offer`, not in the pipeline machine; validity setting is global                          |
| `authz-matrix.md` §2.3      | Add `offer.file.read` (G, V≥P for Head HR, HR); `offer.send` also covers new version over sent or accepted                                                                  |
| `architecture.md`           | `domain/offer`, `integrations/pdf`, job `offer-expire`                                                                                                                      |
| `ADR-004`, `ADR-005`        | Job list; server-generated offer file flow and cleanup                                                                                                                      |
| PRD §6.1, OFFER-02          | «HR sends», «editable» letter: after Q-252, Q-258                                                                                                                           |
| `OPEN_QUESTIONS.md`         | Add Q-263                                                                                                                                                                   |

## 19. New question

| ID    | Question                                                         | Options                                                                                       | Recommendation |
| ----- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------- |
| Q-263 | The vertical has no active Head HR. Whose name is on the letter? | а) forming is refused until a Head HR is assigned; б) Admin types a name; в) Admin's own name | а)             |
