# M7-R2 visual review

**Scoped PASS**, 2026-12-04. Coordinator inspected eight final images: Admin list desktop/mobile, Team Lead desktop and selected urgent desktop, each in light/dark. Paired latest files match. Final hosted CI remains a separate gate.

| Before                                      | After                                                                    | Evidence                                                                                |
| ------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Multi-row filter toolbar; first row at Y426 | Compact desktop toolbar; first row at Y294                               | Same viewport, headers, data and session; actual DOM comparison, not a speed claim      |
| Unbounded desktop title wrapping            | At most three visible lines, complete accessible/native title retained   | Seed long-title/focus browser checks and Admin/TL images; mobile keeps natural wrapping |
| Selected urgency loses its red surface      | Red urgency surface/marker remains with a visible primary selection mark | Selected urgent images in both themes and actual computed-style checks                  |
| Wider loaded/loading padding                | Compact matched controlled row/header geometry                           | Role/viewport tests plus actual single-line row comparison; not a general CLS claim     |

- Existing Admin/TL columns, 22rem inspector and action placement remain recognizable. Mobile cards, status chips and sticky action remain within the viewport; no blocking clipping/overlap found in the reviewed states.
- No motion was added. Existing keyboard, reduced-motion, access and failure behavior retains its recorded shared-screen evidence: 883 PASS / 63 conditional SKIP over 946 cases. This is not physical-phone certification.
- The first two extra urgent images were superseded: clicking a low row retained scroll and the single-resize capture helper cut the top. An ignored capture wrapper used the same seed/state and stabilized full-page viewport/document at 1440×1533 with scrollY0, complete preview and footer. Source and shared capture helper were not changed; old captures remain ignored evidence.
- No new worst-case PNG or bulk capture recovery. Gallery uses six updated base-list images and two selected-urgent images only. Capture-frame checks do not close the unrelated hydration CLS gate in draft PR #28.
