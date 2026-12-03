# Design migration plan: v2 look, current decisions

Date: 2026-11-30. Status: **owner accepted the recommendations and asked to continue (2026-11-30).** M0 to M2 in progress; M3 needs D117 merged and the palette shown to the owner (`screenshots/design-baseline/v2-palette-proposal.png`).
Evidence: [design-audit.md](design-audit.md) (F = finding). Gates: `docs/engineering-self-check.md`, D125, D126, D129.

## 1. Principles

1. Look only. No change to behaviour, roles, API, copy, calculations or data.
2. One batch = one PR, about 400 changed lines, independently revertable, true merge commit, merged on the owner's word.
3. Add aliases, migrate consumers, then delete. A removed Tailwind utility fails silently, so no rename happens in one step.
4. A test value may change only with the batch that changes the look. Thresholds never loosen.
5. All UI findings of a batch are fixed before its merge.
6. Agents: Sonnet, medium effort; at most 2 workers; one writer per file.

## 2. Order and dependencies

| #   | Batch                                                | Priority | Depends on     | Size |
| --- | ---------------------------------------------------- | -------- | -------------- | ---- |
| M0  | Unblock: red CI (audit §11), D117 merged             | P0       | Codex for D117 | S    |
| M1  | Safety net: missing tests                            | P0       | M0             | S    |
| M2  | Spec reconciliation (docs only)                      | P0       | DQ answers     | S    |
| M3  | Colour tokens with aliases                           | P1       | M1, M2         | M    |
| M4  | Inter and type scale                                 | P1       | M3             | M    |
| M5a | Primitives: Button, fields, Badge, Card              | P1       | M4             | M    |
| M5b | Primitives: overlays, Tabs, filters, Toast, Skeleton | P1       | M5a            | M    |
| M6  | Shell                                                | P1       | M5b            | M    |
| M7  | Vacancies list and inspector                         | P2       | M6             | M    |
| M8  | Vacancy card, request, positions                     | P2       | M6, after M7   | M    |
| M9  | Create, draft and content forms                      | P2       | M6, after M8   | M    |
| M10 | Settings, profile, auth, states                      | P2       | M6             | M    |
| M11 | Remove aliases and dead code; full baseline          | P3       | M7–M10         | S    |

M7–M9 are sequential (shared vacancy files). M10 may run beside them: its files do not overlap. C1 candidates **server** work runs in parallel throughout. C1 **UI** starts after M6 (DQ-2). F9 and F10 are existing bugs; they are fixed in M10 and M8.

## 3. Freeze list (no design batch may edit)

- `server/**`, `middleware.ts`, `next.config.ts`, `app/api/**`, `openapi/**`, migrations, seeds
- `lib/schemas/**`, `lib/query-keys.ts`, `lib/query-client.ts`, `lib/*denial*`, `lib/vacancy-*.ts` (including salary, claim, filters, optimistic), `lib/vertical-filter.ts`, `lib/nav.ts`, `lib/format.ts`, `lib/audit-period.ts`
- `components/vacancies/money.ts`, data hooks (`use-*.ts`) and mutation code
- Gates in `app/**/layout.tsx`, capability props and `dehydrate` filters in `app/**/page.tsx`
- `messages/uk.json` (copy), `package.json` dependencies

Two narrow exceptions, each its own reviewed line: font loading and class in `app/layout.tsx` (M4); theme-colour constant in `lib/theme.ts` with its test (M3).
M1 adds tests only. If a test needs a production export, stop and ask.

## 4. Batches

Ownership is exclusive while the batch is open. FE = `senior-fullstack-engineer`, UX = `ux-ui-designer`, QA = `qa-engineer`, PERF = `performance-engineer`, REV = `code-reviewer`, SEC = `security-engineer`.

### M0 Unblock

- **Owner:** Codex for D117; FE + QA for the Tiptap failure (separate bug-fix PR, not a design batch).
- **Accept:** root cause proven by a failing test; fix or test correction justified; `main` CI green; D117 merged with the D149 limits in the gate.

### M1 Safety net

- **Files (QA):** new files under `tests/unit/**` only.
- **Accept:** tests for `formatVacancyMoney` (large, zero-decimal, null bounds), Team Lead column absent in the DOM, `shouldDehydrateQuery` prefixes, users "this year" at the Kyiv new-year boundary. Each test fails when its rule is deliberately broken. Production diff is zero.

### M2 Spec reconciliation

- **Files (UX, docs only):** new `docs/ux/design-v2-errata.md`; `docs/ux/ui-foundation.md`, `design-adoption.md` and `screens.md` where they state old values. The owner's two v2 files are not rewritten.
- **Accept:** every row of audit §7a/7b has an errata line with its D-number or reason; full light and dark values for status, urgency and stage palettes; every v2 pair recomputed and meeting its threshold; DQ answers recorded.

### M3 Colour tokens

- **Files (FE):** `app/globals.css` (colour blocks), `lib/theme.ts`; white text literals in `components/ui/button.tsx`, `components/ui/confirm-dialog.tsx`, `components/shell/brand.tsx`. **(QA):** `tests/unit/urgent-contrast.test.ts`, `tests/unit/layout-viewport.test.ts`, `tests/unit/theme-colors.test.ts`, pinned colours in `tests/dev-ui` and `tests/e2e/ui-foundation.spec.ts`.
- **Accept:** v2 values behind existing names; new names added as aliases; no geometry change; menu highlight and hover stay distinguishable; every token used in the code resolves; contrast thresholds unchanged and green in both themes.

### M4 Inter and type scale

- **Files (FE):** `app/fonts/**` (font and its licence), `app/layout.tsx` (font only), `app/globals.css` (type block), `components/vacancies/row-skeleton.tsx`, `components/ui/form-skeleton.tsx`, `components/ui/input.tsx`, `textarea.tsx`, `select-shared.ts` (size only).
- **Accept:** Inter renders Ukrainian, including «ґ є і ї» and the apostrophe, from the app origin only; licence committed; mobile inputs compute to 16 px or more; skeleton and content geometry match; CLS limits hold on the covered routes and on `/vacancies`, measured by hand; no clipping at 320 and at 200% zoom; transfer size recorded.
- **Note:** 2 new font files are assets, not a dependency. Weight 650 only if the chosen file is variable; otherwise 600.

### M5a Base primitives

- **Files (FE):** `components/ui/` button, badge, card, input, textarea, select*, native-select, filter-select*, checkbox, radio-group, label, form-*, separator; `globals.css` radius and shadow. **(QA):** matching `tests/dev-ui/**`, `tests/unit/ui/**`.
- **Accept:** props and variants API unchanged; one shared field style; 44 px touch size in the component; radius 8/12/6; focus ring, `aria-disabled` and reduced motion unchanged; touch specs not loosened.

### M5b Composite primitives

- **Files (FE):** `components/ui/` dialog, alert-dialog, confirm-dialog, modal-surface, sheet, dropdown-menu, row-actions*, combobox*, tooltip, disabled-reason, tabs, segmented-control, filter-bar, filter-chips, toast files, skeleton, avatar, sticky-action-bar, detail-header, back-link, page frame; new `components/ui/table-styles.ts` (classes only). **(QA):** matching tests, `tests/support/dialog.ts`, `toast.ts`.
- **Accept:** menus open above dialogs; focus return, Escape and scroll lock unchanged; no new package.

### M6 Shell

- **Files (FE):** `components/shell/**` (markup and classes only; permission and subscription code unchanged), sticky offsets in `form-rail.tsx`, `position-rows.tsx:231`, `vacancies-view.tsx:407`, shell variables in `globals.css`. **(QA):** `tests/unit/shell/**`, `tests/e2e/shell*.spec.ts`.
- **Accept:** header 56, sidebar 248/64, content offset matches in both cookie states without a shift; the active item has a visible marker besides its tint; bottom nav kept; mobile header control 44 px; nav items and landing identical for each role and for Finance.

### M7 Vacancies list and inspector

- **D150 header filter:** exactly one vertical filter on desktop and phone, including a one-vertical viewer. An inaccessible UUID keeps the localized unavailable label; clearing only the vertical preserves the other filters. The header remains inert before hydration and offers retry if its lazy code fails. Dashboard behavior is unchanged.
- **Files (FE):** `components/vacancies/` vacancies-view, vacancies-list, vacancies-table-head, vacancies-pager, row-skeleton, recruiter-cell, urgency-filter, vacancy-preview, vacancy-badges, draft-row-menu, status-row-actions, status-row-menu, create-vacancy-link, request-vacancy-link. **(QA):** the list specs.
- **Accept:** F11 fixed: with the inspector open at 1440 the longest seed title takes at most 3 lines, with the full title available; the first row is higher than in the baseline; same columns per role; red urgency rules D97/D99 unchanged; the urgent row stays distinct in dark; URL, filters, prefetch and back behaviour identical.
- **SEC:** column and draft visibility.

### M8 Card, request, positions

- **Files (FE):** vacancy-overview, vacancy-detail-view, vacancy-content-panel, team-*.tsx, urgency-control, urgency-section, urgency-toggle, status-actions, status-banner, status-header-actions, step-up-action, draft-actions, draft-header-actions, draft-menu, lost-claim-card-notice, vacancy dialogs (`*-dialog.tsx`), vacancy-request-form; `components/positions/*.tsx`. **(QA):** their specs.
- **Accept:** F12 and F10 fixed; same actions, order of effects, disabled reasons and dates; salary strings byte-identical.
- **SEC:** action and field visibility.

### M9 Forms

- **Files (FE):** `components/vacancies/`: vacancy-create-form, vacancy-edit-form, vacancy-content-edit-form, vacancy-content-field, vacancy-content-feedback, vacancy-basics-group, vacancy-conditions-_, vacancy-form-_, create-form-actions, edit-form-*, form-alert, form-feedback, readiness-rail, submit-buttons, draft-leave, and new D117 form files; `components/rich-text/**` classes, only after D117 merges. **(QA):** their specs.
- **Accept:** `/vacancies/new` and draft edit at most 185 kB, content editor at most 180; no net growth above 0.3 kB without approval; dirty guard, focus on error, Ctrl+Enter, toolbar and sticky bar unchanged.

### M10 Settings, profile, auth, states

- **Files (FE):** `components/settings|profile|auth|states|theme/**`, `app/global-error.tsx`, `users-virtual-list.tsx` estimates. **(QA):** their specs.
- **Accept:** F9 fixed at 768 and 1024; users estimates match real rows; role matrix and step-up unchanged.
- **SEC:** MFA and role screens.

### M11 Clean-up

- **Files (FE):** all old aliases, dead tokens, unused primitives. **(QA):** new baseline, gallery.
- **Accept:** zero references to removed names; baseline captured per D125; no horizontal overflow and no axe violation on any captured screen.

## 5. Definition of Done for each batch

| Check          | Requirement                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------------- |
| Scope          | `git diff --name-only` contains only owned files; no frozen path                                            |
| Preservation   | Unit suites for the touched area and `tests/unit/authz` green with no changed expectation                   |
| Shared screens | All E2E specs of a changed screen; dev-ui for a changed primitive                                           |
| Visual         | Before/after at 320, 390, 768, 1024, 1440; light and dark; each role with a different view; worst-case data |
| Accessibility  | axe clean, keyboard, focus, 200% zoom, 44 px on touch, contrast thresholds                                  |
| Performance    | `perf:size` before and after; CLS limits; no new dependency                                                 |
| Review         | One review round (D126), plus SEC where listed                                                              |
| Integration    | CI green; no local duplicate of CI (D129); handoff and PROGRESS updated                                     |

## 6. Rollback

Each batch is one merge commit and reverts alone while no later batch depends on it; otherwise revert in reverse order. M3 and M4 keep the old names, so reverting values needs no consumer change. No batch touches data, so there is nothing to migrate back. A failed check gets at most two repair attempts, then stop and report.

## 7. Risks

| Risk                                   | Control                                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Type scale moves every screen          | M4 alone, with geometry comparison                                                                     |
| Silent loss of a Tailwind class        | Alias first; check used class names in the built CSS                                                   |
| Two agents in one file                 | D117 merged first; exclusive ownership; edit leases                                                    |
| JS budget of two forms                 | Measure each batch; no growth in shared chunks                                                         |
| Restyle hides a guard                  | Freeze list, M1 tests, SEC on M7, M8, M10                                                              |
| Old and new look mixed during the work | M3–M6 in sequence, no unrelated UI work between; release only after M11 or with the owner's acceptance |
| Candidates UI built twice              | DQ-2                                                                                                   |
| Baseline drift from demo data          | Compare visually; pixel checks only in deterministic specs                                             |

## 8. Open questions for the owner

| #    | Question                                                                     | Recommendation                                         |
| ---- | ---------------------------------------------------------------------------- | ------------------------------------------------------ |
| DQ-1 | Are the old mockups in `docs/ux/reference/` no longer the target look?       | Yes: keep them as an archive; v2 is the target         |
| DQ-2 | Build the candidate screens before or after the new base (M6)?               | After M6; server work continues now                    |
| DQ-3 | May we adjust the 14 weak v2 colours to meet contrast?                       | Yes, smallest change of shade, hue kept                |
| DQ-4 | v2 lacks dark urgency and most status colours. May the designer define them? | Yes; shown to you in M2 before any code                |
| DQ-5 | Compact 36 px rows with a saved preference?                                  | Not now: one density, 44 px on touch                   |
| DQ-6 | Motion: v2 (zero for reduced motion) or the current rules?                   | Keep current; they are tested                          |
| DQ-7 | Theme control: header and Profile, or Profile only?                          | Keep both                                              |
| DQ-8 | Breadcrumbs (v2) or «До списку вакансій»?                                    | Keep the back link; breadcrumbs come with deeper pages |
| DQ-9 | Global search, Ctrl+K, saved filters, bell: part of this migration?          | No: separate features later (Q-42)                     |

Already settled, not asked again: audit §7a.
