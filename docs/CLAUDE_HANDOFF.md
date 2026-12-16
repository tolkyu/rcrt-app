# Handoff - current state only

> Earlier checkpoints: [archive](archive/handoff-log.md). Verify GitHub before continuing.

## Checkpoint - 2026-12-16 (owner stop after PR 72)

- Owner: «хай завершують задачі… ти зливай… потім зупинись». All workers finished and hold no work. No open PRs. main = `f7a6f68a`.
- Merged 2026-12-15..16: PR 58 edit form, 60 candidate delete, 61 vacancy history (VAC-04-5), 62 recruiter list perf, 63 propose from pool (CAND-03-3), 64 «Головна» KPI row (UI-01-1), 65 vertical transfer API (CAND-06-1, migration 0033), 66 new-candidate form gaps + semver pin, 67 «Резюме» CV block (CAND-01-3), 68 ADR-023 Tremor, 69 card «Додати до вакансії», 70 form bundle trim, 71 PERF-04 hydration gating, 72 candidate photo UI (CAND-01-4). PR 28 closed (salvaged in 71).
- Owner decisions: D166 cancel reason visible in vacancy history; D167 Admin phone bar; D168 «На співбесідах» counts people; D169 CV filename shown; D170 PDF «scripting off» deferred to Phase 5; D171 confirm photo removal; Tremor Raw for charts (ADR-023).
- Next migration 0034; next decision D172.

## Open items (proposed next work, owner to pick)

| #   | Item                                                                                                                                  | Source                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 1   | Transfer dialog UI + Head HR owner picker                                                                                             | CAND-06-1, ADR-021 N-11 |
| 2   | Owner chooser when OWNER_NOT_ELIGIBLE on add-to-vacancy                                                                               | CAND-03-1/03-3 gaps     |
| 3   | Attachments UI (non-CV files)                                                                                                         | CAND-01-3               |
| 4   | Mobile Chrome does not render inline CV PDF preview                                                                                   | PR 67 gap               |
| 5   | Flaky tests: vacancy-pool.spec:33, vacancy-candidates.spec:100, vacancies-vertical-switcher unit, vacancies-applications-plans timing | PR 71, PR 70            |
| 6   | Vacancy history filters; vacancy.cloned outside D137 allowlist                                                                        | VAC-04-5 gaps           |
| 7   | Hydration gating for table rows and other non-form targets                                                                            | PERF-04                 |
| 8   | Confirm candidate purge scrubs audit `after` free text (transfer/delete/merge reason)                                                 | security note, Phase 5  |
| 9   | SUPABASE_URL in every Vercel env (CSP for files)                                                                                      | release checklist       |
| 10  | Phase 2 close: full screenshot gallery, UX review, owner report                                                                       | CLAUDE.md §6            |
