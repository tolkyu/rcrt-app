# M8-C — bounded visual inspection

## Corrected C-R1 visual review PASS - 2026-12-06

Independent ux-ui-designer Sol Medium opened all three actual `95-team-lead-vacancy-request-form` PNGs (desktop light, desktop dark, mobile light). Blocking findings0.

| Before                              | After                                                      | Why                            |
| ----------------------------------- | ---------------------------------------------------------- | ------------------------------ |
| Mobile request actions44px          | Both48px; desktop40px retained                             | Existing sticky-action policy  |
| Request loading44px versus live48px | Actual loading/live comparison delta0px at all four widths | Within existing2px parity gate |

Both desktop themes retain coherent alignment, readable Ukrainian text and distinct primary/secondary actions. Mobile labels wrap without horizontal clipping; stacked actions remain separated from BottomNav. No visible error state. Reviewer independently read four geometry passes and20focus observations; no tests repeated or product edits.

Gallery: [phase2](../../screenshots/phase-2/index.html). Static review does not certify physical phone, actual zoom, Suspense transitions or CLS. Earlier findings below are historical.

2026-12-05; M8 / VAC-04 / UI-04. MEDIUM scope, standard visual risk. **One confirmed request-footer mismatch: mobile actions are44px; product policy requires48px.** No observed mismatch in the six current A detail captures. C remains open pending its bounded local repair and validation.

Read-only source/image inspection at combined B `5136687`; vacancy source is unchanged versus main `284d5d3`. Own only this report under root lease `codex-m8-positions-20261205`; no browser, server, build, tests, database or image changes. Skills: `emil-design-eng`, `typescript-best-practices`. Criteria: [M8 plan](m8-implementation-plan.md), [design system](design-system.md:109), established shared UI primitives.

## Inspected images

Each PNG below was opened with `view_image`, not inferred from its filename. Paths are relative to `screenshots/phase-2/`; these are the existing A captures, not fresh combined-B captures. Gallery: [phase 2](../../screenshots/phase-2/index.html).

| Exact filename                                               | Observed result                                                                                                                                                            |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `31-admin-vacancy-detail-desktop-light.png`                  | Team rows, urgency segments and header actions are readable and separated; no visible clipping or competing elevation.                                                     |
| `31-admin-vacancy-detail-desktop-dark.png`                   | Same hierarchy; action borders, selected segment and muted labels remain visually distinct. No numerical contrast claim.                                                   |
| `31-admin-vacancy-detail-mobile-light.png`                   | Share/menu precede full-width status action; urgency labels, recruiter removal controls and assign action stay within the card.                                            |
| `31-admin-vacancy-detail-urgent-on-hold-desktop-light.png`   | Paused explanation and resume action have distinct positions; urgency/team retain the same hierarchy.                                                                      |
| `41-recruiter-vacancy-form-draft-card-desktop-light.png`     | Private notice, publish/edit actions and menu are separated; no empty urgency control or visible collision.                                                                |
| `41-recruiter-vacancy-form-cancelled-card-desktop-light.png` | Private notice and delete action remain readable; full-width reason precedes the team/conditions grid. Fixture-only visible-DTO state, not a persisted cancellation proof. |

| Before / review concern                                 | After / inspected state                                                                  | Why                                                        |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Action groups could collide after the wider detail grid | The six captured states retain separated header actions and readable team/urgency groups | Skip these conforming captured states; no cosmetic rewrite |
| Mobile status action could compete with share/menu      | At390px it occupies its own row below share/menu                                         | Existing hierarchy matches the intended action order       |
| Closed/private variants could leave orphaned controls   | Captured private/cancelled states have explicit notices and coherent remaining actions   | No new layout treatment needed for these visible variants  |

## Source consistency and finding

These are source observations, not independent interaction or rendered-state acceptance:

- Request retains `FormPageLayout`, guarded submit/leave behavior and two-column field group with24px gap: `components/vacancies/vacancy-request-form.tsx:110,227`. No duplicate page frame or new form layout is needed.
- **Request footer finding C1:** local buttons at `vacancy-request-form.tsx:133,149` specify mobile `h-11` (44px), desktop `md:h-10`. `components/ui/form-page-frame.tsx:59` supplies the sticky footer but no48px child minimum. [Design system](design-system.md:116) specifies48px mobile sticky action buttons. The subsequent real rendered diagnostic below confirms this mismatch. Change only the two local mobile classes to `h-12`, retaining `md:h-10`; do not change shared FormPageLayout or its footer.
- Team uses shared Button, semantic text/surface tokens,44px removal/actions and truncation with full name title: `team-panel.tsx:37–52,139–145,188–225`. Native urgency radios use shared segmented tokens and a painted label focus outline: `urgency-control.tsx:50–67`. Skip changes for the captured normal states.
- `status-actions.tsx:100–175` uses established mobile sheet/desktop menu and lazy confirmation dialogs. `status-header-actions.tsx:17`, `draft-actions.tsx:53,78,91`, `draft-header-actions.tsx:25,42` retain44px controls and responsive action grouping. `draft-menu.tsx:64` uses the shared row menu. No source reason for a new action hierarchy.
- `step-up-action.tsx:23–29` keeps wrapping DisabledReason plus44px verification link; shared `disabled-reason.tsx:82–102` supplies the focusable explanation and touch helper. No rendered MFA state inspected here.
- Claim/remove/cancel use shared ConfirmDialog; assign/team-lead/reopen use TeamDialogShell. The shell retains scrolling body and separate footer (`team-dialog-shell.tsx:85–88`); ConfirmDialog supplies wrapping48px mobile confirmation actions (`components/ui/confirm-dialog.tsx:59`). These closed dialogs are not visible in the six reviewed PNGs.
- `lost-claim-card-notice.tsx:16–25` only mounts the existing notice reader on a matching card URL. Its denied/lost-claim state is not represented by these captures.

## Rendered request diagnostic — finding C1 confirmed

QA supplied a read-only diagnostic of the unchanged request source on owner-started A artifact `roLnFUaaaaUX_gJJcFyMg`; this is not B acceptance. Reviewer opened all four private images with `view_image`: `.cache/m8c-inspection/request-footer-A-{390,1440}-{light,dark}.png`. QA geometry and mutation ledger were read from adjacent `results.json`; no write requests are recorded. This reviewer did not execute the browser diagnostic.

| Before / observed                                                                          | After / required local fix                                                 | Why                                                                                      |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| At390px, both light/dark: sticky footer121px high, exit link358×44 and native submit358×44 | Both local mobile actions48px high via `h-12`, retaining desktop `md:h-10` | Meets the existing mobile sticky-action policy without changing shared layout or effects |
| At1440px, both actions40px high; form and footer720px wide                                 | Preserve desktop geometry                                                  | Existing desktop treatment is coherent and fits the shared form rail                     |

Mobile actions are visibly separated and above BottomNav; the first screenshot is at scrollY0, and the form continues behind the sticky footer. No horizontal clipping is visible; the diagnostic records document width390 for viewport390. This does not establish reachability of the remaining form fields. Desktop field groups, labels, helper text and footer alignment appear coherent in both themes. Numerical contrast, focus, scroll reachability, submit/leave behavior and post-fix geometry are not certified by these captures.

## Required next evidence

1. Implement only the two local request `h-11` → `h-12` changes, preserve desktop `md:h-10`, then apply its owning review/shared-screen gates. Verify the built result at mobile/desktop, sticky-footer field reachability and focus; capture the changed request states as the plan requires. Keep this separate from the frozen B artifact awaiting its owner-started runtime.
2. Inspect uncaptured C states only where necessary to decide a mismatch: open action menus/dialogs, MFA helper, and lost-claim notice. Existing A functional QA remains separate evidence; do not repeat its passing suite merely for this report. Reuse relevant current captures when available.
3. Static images cannot establish real Tab/focus return, scroll lock, effects,44/48px hit rectangles, zoom, reduced motion, layout stability or physical-phone behavior. No whole-C, F10, Phase2 or merge acceptance is asserted.

Product edits by this reviewer: none. Confirmed visual-policy finding: C1 request mobile footer height, repair pending. Captured detail actions otherwise conform; no broad file rewrite is requested. Token/cost totals unavailable; no performance claim.
