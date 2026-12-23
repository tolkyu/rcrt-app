# Deploy checklist (hosted)

Run after every hosted deploy and migration. Secrets stay outside the repo.

| Step | Check                                                                                                                                 | How                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1    | Auth configuration matches the app                                                                                                    | `pnpm auth:drift` (see [phase-1-checks.md](phase-1-checks.md))                                                            |
| 2    | Realtime: private channels only                                                                                                       | Supabase dashboard, Realtime settings: public access off. No API reads this setting, so tick it by hand and note the date |
| 3    | `change_feed_broadcast` trigger and the `change_feed_receive` policy on `realtime.messages` exist, with no other policy on that table | `pnpm realtime:drift`                                                                                                     |
| 4    | Storage buckets are private and have no object policies                                                                               | `pnpm test:storage` against the hosted project when authorized                                                            |

`pnpm realtime:drift` needs `REALTIME_DRIFT_DATABASE_URL`, a direct database URL that may read `pg_catalog`. It runs one `READ ONLY` transaction, prints no rows or credentials and exits 1 with the failed item names. The migration skips the trigger and policy on a database without Realtime, so a green migration alone does not prove them (ADR-007 errata S11).

The script names `change_feed` only to read the trigger from the catalog; it never selects rows, so it sits on the event-table allowlist in `tests/unit/authz/vacancy-author.test.ts`.

## Candidate email variables (ADR-025 §7.2)

| Variable               | Value                                     | If blank or invalid    |
| ---------------------- | ----------------------------------------- | ---------------------- |
| `COMPANY_NAME`         | 1-100 characters; sender name and subject | Candidate email is off |
| `CANDIDATE_EMAIL_FROM` | Bare address on the verified domain       | Candidate email is off |

Neither blocks the boot. Reply-to is set per letter. Login mail uses `EMAIL_FROM` and does not depend on these two.
