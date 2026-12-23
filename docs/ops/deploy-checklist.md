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

## 5-minute jobs (ADR-025 §7.5)

**Required release step before candidate email is switched on.** Run once per hosted environment, and again after a change of `APP_URL` or `CRON_SECRET`. Without it, handover finalization, email retries and reminders run once a day.

| Step | Action                                                                                                                                                                                                                                                                                        |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Set `CRON_SECRET` (32 characters or more, different per environment) in the Vercel project and redeploy                                                                                                                                                                                       |
| 2    | In a private shell set `APP_URL` (public https origin, no deployment protection on `/api/cron/*`), the same `CRON_SECRET` and `DATABASE_MIGRATION_URL`                                                                                                                                        |
| 3    | `pnpm cron:schedule`. It enables `pg_cron`, `pg_net`, stores both values in Vault and schedules `recruit-notifications-dispatch` and `recruit-handover-finalize`. It can run again safely. Check that the URL in the success line is this environment's app: that address receives the secret |
| 3a   | Supabase dashboard, API settings: the schema `net` is not in the exposed schemas                                                                                                                                                                                                              |
| 4    | After 5 minutes: `select jobname, status from cron.job_run_details join cron.job using (jobid) order by start_time desc limit 4;`                                                                                                                                                             |
| 5    | `select status_code, count(*) from net._http_response group by 1;` shows 200. 404 means the secrets differ                                                                                                                                                                                    |
| 6    | `select job_name, status, started_at from app.job_run order by started_at desc limit 4;` shows both jobs                                                                                                                                                                                      |

If the extensions are not available on the plan, use the external scheduler of ADR-004 with the same two routes. To stop: `select cron.unschedule('recruit-notifications-dispatch');` and the same for `recruit-handover-finalize`.
