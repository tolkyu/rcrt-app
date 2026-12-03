# M7-R1 QA — D150, VAC-04, UI-04

STATUS: NEEDS_REVIEW — preparation only; browser gates pending coordinator GO.

- Scope: one header vertical filter on desktop and phone; URL/scope semantics, lazy loading/retry and list consumers.
- Baseline: `e0efb19`, existing concurrent M7 changes preserved. MEDIUM complexity, standard UI risk; no nested workers.
- No build, browser tests, sign-ins or database changes executed during preparation.

## Shared-screen matrix

Run every case in these 28 files, without title-based exclusions:

| Cohort                               | Files under `tests/e2e/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop, then mobile                 | `shell.spec.ts`, `shell-layout.spec.ts`, `shell-hydration.spec.ts`, `shell-navigation.spec.ts`, `ui-foundation.spec.ts`, `vacancies.spec.ts`, `vacancies-screens.spec.ts`, `vacancies-create-basics.spec.ts`, `vacancies-draft-close.spec.ts`, `vacancies-draft-forward.spec.ts`, `vacancies-edit.spec.ts`, `vacancies-edit-access.spec.ts`, `positions.spec.ts`, `positions-screens.spec.ts`, `vacancy-draft-screens.spec.ts`, `vacancy-entry-screens.spec.ts`, `vacancy-form-screens.spec.ts`, `vacancy-toast-screens.spec.ts`, `profile.spec.ts` |
| Request desktop, then request mobile | `vacancies-create-draft-count.spec.ts`, `vacancies-draft-actions.spec.ts`, `vacancies-denial-back.spec.ts`, `vacancy-request.spec.ts`, `vacancy-assignment.spec.ts`, `vacancy-share.spec.ts`, `vacancy-team-screens.spec.ts`, `vacancy-content-preview-layout.spec.ts`, `vacancy-content-edit.spec.ts`                                                                                                                                                                                                                                              |

Each parent-managed heavy-lock phase stays below ten minutes. After validating saved sessions, reuse them with `--no-deps`; refresh expired identities only as authorized. No seeds, resets or rate-limit deletion on persistent port 55322.

## Local capture mode

Set `$env:E2E_SCREENSHOT_ASSERTIONS_ONLY='1'` only in the local test process. Then run `corepack pnpm exec playwright test <explicit-files> --project=<cohort> --no-deps --workers=1 --global-timeout=540000`.

`captureScreen` retains focus handling, settling, horizontal-overflow assertions, viewport resizing and restoration. The mode skips only directory creation, PNG writes/copies and attachments. A truthy `CI` rejects the mode; ordinary captures remain unchanged. First screen execution must prove the tracked PNG tree stays clean. Only the new phone header state is eligible for a separate V-block capture.

## Executed validation

- `corepack pnpm exec eslint tests/e2e/screens.ts --max-warnings=0` — PASS.
- `corepack pnpm exec prettier --check tests/e2e/screens.ts` — PASS.
- `git diff --check` — PASS.

## Pending

- Coordinator source/build readiness and heavy-lock GO.
- Production build and route size evidence.
- Browser collection counts, session validity, full matrix results and first-screen PNG preservation proof.
- New-state screenshot/UX evidence at the M7 V-block boundary.
- Final engineering self-check and scoped code-quality findings after execution.
