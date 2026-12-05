# M8-A — visual review

2026-12-05; VAC-04 / M8-A / F12. **PASS for the 11 captured states below; no observed visual blocker.** This is scoped screenshot acceptance, not M8/Phase 2 or merge acceptance.

Read-only image review of the coordinator's frozen port-3100 artifact (`c73ecfd` source checkpoint). Exact inventory: `.cache/m8-runtime/capture-files.txt`; gallery: [phase-2](../../screenshots/phase-2/index.html). Each PNG was opened with `view_image`, not inferred from source. Only this document is owned by this reviewer, under root lease `codex-m8-runtime-20261205`; no browser, build, database, product, test or image changes.

Skills: `emil-design-eng`, `review-animations`, `break-ui`; criteria: [M8 plan](m8-implementation-plan.md) and [design system](design-system.md), typography, surfaces, spacing and motion. Historical “before” below comes from the plan, not a newly inspected baseline PNG.

| Before                                      | After                                                                                                                             | Why                                                                     |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Detail capped at 768 px per plan            | Captured desktop card fills the main area; urgency/team left, conditions right, content below                                     | Clear grouping and useful desktop width; no collision between columns   |
| Stacked desktop overview per plan           | Aligned section headings and separated label/value rows; quiet borders and consistent card inset                                  | Easy scanning; salary, dates and status remain readable                 |
| Same content must fit narrow widths         | 390 px capture stacks urgency → team → conditions → content; salary wraps between amounts and edit label wraps inside its button  | Keeps information and actions inside the card without visible clipping  |
| Permission/state differences can leave gaps | HR view has team/conditions/content without edit controls or an empty urgency section; closed/no-team states retain clear context | Layout stays coherent when actions or people are absent                 |
| Content can be unavailable                  | Local error has a readable explanation and retry action; loading placeholders remain within the content section                   | Existing metadata remains available while the content state is explicit |

## Images inspected

All paths below are in `screenshots/phase-2/`. Desktop captures are 1440 px wide; the mobile capture is 390 px wide. These are full-page images, so image height is not viewport height.

| Exact filename                                                      | Visual result                                                                                                       |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `31-admin-vacancy-detail-desktop-light.png`                         | PASS — open/urgent; full-width header, balanced grid, readable conditions and empty-content labels                  |
| `31-admin-vacancy-detail-desktop-dark.png`                          | PASS — same hierarchy; surface steps, borders, urgency/status labels remain visually distinct                       |
| `31-admin-vacancy-detail-mobile-light.png`                          | PASS — stacked sections; visible card margins, complete amount/date values, content and bottom navigation separated |
| `31-admin-vacancy-detail-urgent-cancelled-desktop-light.png`        | PASS — muted closed-state badges, full-width cancellation explanation; no empty urgency area                        |
| `31-admin-vacancy-detail-urgent-filled-desktop-light.png`           | PASS — closure explanation and reopen action are distinct; team/conditions align                                    |
| `31-admin-vacancy-detail-urgent-on-hold-desktop-light.png`          | PASS — paused explanation and resume action readable; urgency and team remain grouped                               |
| `31-recruiter-vacancy-detail-no-team-lead-desktop-light.png`        | PASS — explicit missing-lead message; remaining recruiter row and conditions retain alignment                       |
| `51-head-recruiter-vacancy-content-card-editable-desktop-light.png` | PASS — edit action and short description readable; requirements-empty label remains clear                           |
| `51-hr-vacancy-content-card-readonly-desktop-light.png`             | PASS — short description visible; edit/status/urgency controls absent without orphaned headings                     |
| `51-head-recruiter-vacancy-content-card-error-desktop-light.png`    | PASS — error/retry local to content; no overlap or missing surrounding metadata                                     |
| `51-head-recruiter-vacancy-content-card-loading-desktop-light.png`  | PASS — two label/body placeholder groups below the same content heading, contained within the card                  |

## Findings and limits

- **Actual visual findings: none in these 11 states.** No numerical contrast ratio was measured; this review does not certify WCAG contrast.
- Static screenshots cannot prove retry/edit/status effects, tab order, focus visibility/return, scroll lock, touch target dimensions, actual browser zoom, reduced motion, skeleton-to-content CLS or physical-phone behavior. Motion verdict: no new motion is reported for this CSS-only slice; dynamic behavior was not independently exercised here.
- `break-ui` is applied only to visible missing/empty/read-only/closed/error/loading states. No worst-case toggle or fixtures were created in this filesystem-only assignment. Long participant names, maximum titles/locations/tokens, long formatted descriptions, 320/768/1024/1920 widths and real 200% zoom are not visually covered by these PNGs. The editable/read-only content captures show one short paragraph, not a rich-text stress case.
- Coordinator-reported nine geometry cases and the broad shared-screen QA matrix are separate evidence; this reviewer did not execute them. Preview geometry, pending whole-card layout, participant-name/focus checks and remaining M8-B/C gates must be resolved through their owning checks.
- **Owner rule retained:** fix every actual UI finding before merge; no cosmetic finding is waived or deferred by this PASS. Any later runtime finding reopens its affected acceptance. Hosted CI and full task completion remain the coordinator's decision.

## Appendix — two private-state captures

2026-12-05; SIMPLE / small documentation-only review under the same root lease. Both additional 1440 px light-mode PNGs were opened with `view_image`. Application source remains frozen at `c73ecfd`; the preceding 11-image verdict is retained without re-review.

| Exact filename in `screenshots/phase-2/`                     | Observed visual result                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `41-recruiter-vacancy-form-draft-card-desktop-light.png`     | PASS — full-width card; readable private-draft notice and urgent badge; publish/edit controls separated from the overview; team left and wider conditions right, consistent with the xl 1:1.6 design. Missing team lead is explicit; no vacancy-content section is visible. |
| `41-recruiter-vacancy-form-cancelled-card-desktop-light.png` | PASS — private notice and muted cancelled/urgent badges; delete action visible, edit/publish absent; cancellation reason spans both columns above the aligned team/conditions overview. No vacancy-content section or empty content heading is visible.                     |

**PASS for these two static states; no observed visual blocker.** Private content stays absent in both captures, with no clipping or column collision. No product fix is requested.

- Fixture provenance is coordinator-reported: DRAFT is a real own-scoped draft created through the existing `createGalleryDraft` helper. CANCELLED uses an explicit fixture-only visible-DTO override through the existing prepare helper. Its screenshot proves the rendered layout only; it does not prove an actual cancellation transition, persisted cancelled state, server authorization or deletion behavior.
- Supplementary coordinator evidence, not independently executed by this reviewer: 40 real-Tab focus checks across 320/390/720 reflow/1024/1440 passed; schema-bounded names (at most 120 characters) retained their full text and HTML title attributes. This supplements the earlier limits without claiming actual browser zoom or physical-phone coverage. The 1,276-case shared-screen QA union was still running at this appendix checkpoint; collection/running status is not acceptance.
- Motion remains unassessed from still images; no new product motion is reported. `break-ui` coverage here is limited to private/hidden/missing-team/cancelled states. No new fixture, worst-case toggle, browser, build, database, image, test or product changes were made by this reviewer.
- These two passes extend the screenshot inventory to 13 reviewed images only. M8-B/C, broad QA, hosted CI and whole-phase/merge acceptance remain separate gates; later actual UI findings still require repair.
