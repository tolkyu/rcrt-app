# M8-B — positions action occlusion

Design proposal, 2026-12-05; MEDIUM complexity / standard visual risk. Owned file: this document only, under root lease `codex-m8-positions-20261205`. No implementation or F10 acceptance. Scope: [M8/F10](m8-implementation-plan.md); UI-04 navigation unchanged. Skills: emil-design-eng, mobile-native, break-ui (source review only; no fixture/browser run).

## Evidence and separate decisions

- Root reports fresh unchanged-position baseline `.cache/m8-runtime/positions-baseline-results.json`: at 390px all 16 actions meet 44px height, but two button centers are covered initially; ordinary scroll is a no-op; six of 16 real Tab destinations are obscured. At 768px actions are 40×44; at 1024px they meet 44×44. These are supplied QA findings, not this review's measurements.
- Root's temporary scoped document scroll-padding probe makes ordinary scroll move 31px and all 16 Tab destinations unobscured. It leaves the initial two covered centers / two axe findings. The implemented class candidate still needs its fresh executable evidence.
- **Focus repair:** scroll-padding can repair automatic scrolling on the current document scrollport. **Initial-state repair:** it cannot change the region painted by the sticky create button. The remaining two initial axe findings keep F10 open; centered scrolling is diagnostic evidence, not acceptance.
- Reviewed root-supplied unchanged-source initial image `D:/orca/recruiting-app/m8-detail/.cache/m8-runtime/positions-initial-390.png` (390×844, touch emulation, fonts ready). The create button visibly covers both action buttons on the second card, immediately above the bottom navigation. The first card's actions are clear. This confirms the at-rest overlay finding visually; it does not validate the proposed layout.

## Before / after / why

| Before                                                                              | After proposed for a bounded probe                                                                          | Why                                                                                      |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Create button is a sticky descendant after the catalog; it paints over earlier rows | Create occupies its own non-scrolling footer row; one scrollport above contains the page content            | The catalog viewport ends before the footer starts, including at initial scroll position |
| Document padding adds space after the complete list                                 | Route-scoped mobile main height excludes shell header and bottom navigation                                 | End padding cannot prevent an intermediate row sitting under an overlay                  |
| Mobile group heading sticks below the document's shell header                       | Static mobile group headings inside the local scrollport                                                    | Wrapped headings cannot become another variable-height cover over focused row actions    |
| Filters/header could consume a short fixed catalog viewport                         | Back link, page header, alerts, filters, catalog, count and note all share the single scrollport            | Their natural height can grow at 320px or 200% without squeezing the catalog to zero     |
| Document scroll-padding describes overlays                                          | Small padding belongs to the actual local scrollport; remove obsolete route-scoped document overlay padding | The new scrollport has no overlay to compensate for; prevent extra root scrolling        |

## Smallest coherent DOM and class plan

Implementation ownership: FE owns only `components/positions/positions-view.tsx` and the mobile group-heading class in `components/positions/position-rows.tsx`; QA owns geometry/shared-screen tests. Shell/global CSS/hook source is read-only reference. Preserve concurrent six-line target/radius/shadow work.

1. Wrap the existing page content in a route-marked mobile column. At `<768px`, give its owning `main` **route-scoped** `padding:0`, `flex:none`, `min-height:0`, `height:calc(100dvh - var(--shell-header) - var(--chrome-bottom))`, using the existing ancestor `:has()` class pattern. The column is `h-full min-h-0 flex flex-col`. At md and above all route geometry overrides stop; existing table/document geometry remains.
2. The first child is `min-h-0 flex-1 overflow-y-auto px-4 pt-6 pb-4` on mobile. It contains all current pre-footer content in the same DOM order, with their existing width caps. Keep scrollbars available and native scrolling; do not add scroll interception, overscroll locks, tabindex changes, duplicate controls, CSS order or viewport hooks. Desktop restores ordinary overflow/padding. A small `scroll-padding-block:8px` on this scrollport keeps focus rings clear of its edges.
3. Move the **same** mobile create node after that child, keeping the existing `showCreate` / access-loss conditions. Outer footer class intent: `shrink-0 px-4 py-2 md:hidden`, semantic surface/top border as needed. Remove `sticky`, `bottom`, `z-10` and `mt-4` from the current inner button wrapper. Keep the 48px full-width button and existing focus key/handler. Footer padding gives the button a real flow slot; safe-area/bottom-nav height is already excluded through `--chrome-bottom`, so do not add it a second time.
4. Keep the existing `useStickyBar(8)` ref on the **48px inner button wrapper**, inside the footer padding, for unchanged 56px toast reservation and unmount cleanup. Do not measure the padded 64px outer footer. Its published height must no longer enlarge this route's main padding because the route-scoped padding override wins. Verify the hidden footer at md publishes zero as before. No shared hook, state or handler change.
5. In `PositionCards`, change only mobile `GroupTitle` positioning to static; retain typography, grouping and spacing. Preserve card `content-visibility:auto` and intrinsic-size rules. Dialogs remain outside the scrolling content with their current portal/focus/scroll-lock behavior.
6. Match the existing **height <20rem AND landscape** fallback: disable the bounded-main/local-scrollport mode and let the page, create footer and existing static bottom navigation use one document flow. Do not override the global fallback or leave a local scrollport plus a scrollable outer document. In this extreme range create remains reachable in document order; continuously pinned create would conflict with the existing short-landscape policy and needs a separate explicit decision.

Conceptual mobile tree: `main (bounded) → route column → [one scrolling page-content child, create footer sibling]`. A catalog-only scroller with fixed back/title/filters is rejected: wrapped text or short height could leave no usable catalog space. This is a route layout change, with native scrolling, rather than a second independently scrolling pane.

## Exact owning anchors (pre-proposal source)

| Source                                           | Responsibility                                                                            |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `positions-view.tsx:131,219,229–231`             | Footer measurement, create visibility, focus restoration                                  |
| `positions-view.tsx:351–383`                     | Back link, page header, alerts, route/content wrapper and current document scroll-padding |
| `positions-view.tsx:384–439`                     | Filters, catalog, retry, live count, permanent note; keep their DOM sequence              |
| `positions-view.tsx:440–447`                     | Current sticky create; move to dedicated sibling slot                                     |
| `positions-view.tsx:450–467`                     | Existing dialogs and close-focus callbacks                                                |
| `position-rows.tsx:37–39,225–245`                | Local action sizing; mobile sticky group heading; content-visibility cards                |
| `components/shell/app-shell.tsx:132–138,207–225` | Shell min-height, sticky header, main padding and fixed nav sibling                       |
| `app/globals.css:103–116,120–142`                | Chrome/safe-area geometry; existing short-landscape fallback                              |
| `lib/use-sticky-bar.ts:7–29`                     | Measured toast reservation, display-none handling and cleanup                             |

## Acceptance before F10 closure

- Probe unchanged data at 390×844 first, **without scrolling or focusing**: footer and scrollport rectangles do not intersect; initially visible action centers hit their own controls; initial axe target-size has zero violations. Clipping below the scrollport is legitimate offscreen content; it must become fully reachable by ordinary scrolling and keyboard focus.
- At 320/390/767px, short heights including 390×400 and 767×320, plus the existing <320px landscape fallback: no horizontal overflow, no dead scroll area, no simultaneously scrollable route/document panes. At 200% reflow, long Ukrainian position/vertical names, wrapped counts/headings and large labels: rows and footer grow naturally; actions remain ≥44×44 and create ≥48px high. No fixed row-height assumptions.
- Check all 16 actions by forward and reverse Tab; focused control and ring are fully inside the active scrollport and unobscured. Ordinary scrollIntoViewIfNeeded must work without centered-scroll rescue. Verify grouped add, filter controls, empty/error/retry, mutation focus fallback, dialog close/Escape/scroll lock, URL back/forward and access-loss cleanup. No action order, grant or data change.
- At coarse 768px and 1024px recheck both target dimensions; at desktop confirm original table/page scroll and no mobile reservation. Run the full changed positions shared-screen E2E matrix, focused static checks and required performance/security/code reviews under root's locks; no new full-suite repetition.
- Inspect changed mobile light PNG plus required dark/desktop evidence. Physical-phone browser chrome, keyboard, touch and safe-area behavior remain hardware checks; emulation cannot certify them.
- Retry ledger supplied by root: focus repair attempt 1 passed its temporary probe; initial-overlap repair attempt 0. A proposal is not a repair run. Maximum two automatic repair attempts for each bug; keep failed evidence and stop dependent work after the cap.

Risks to resolve in the root-owned temporary CSS/DOM probe **before product implementation**: compiled `:has` specificity against main padding/flex; local scroll restoration on filter/back transitions; focus recovery with content-visibility; dialog scroll lock of the new scrollport; `dvh`/safe-area behavior; short-landscape fallback. No owner question for ordinary M8 visual scope. Only a requirement to pin create even in the existing extreme-height fallback would require a product decision.
