# M8 / F10 — current runtime baseline

Read-only diagnostic, 2026-12-04, source `8c45c61`, executable M7-R2 artifact `JaVv_QHNHWH9mlCv-AkSr`. This is defect evidence and planning input, not M8 acceptance. [Implementation plan](m8-implementation-plan.md).

| Coarse-pointer viewport | Layout | Rename / deactivate / reactivate targets           | Other evidence                                                                |
| ----------------------- | ------ | -------------------------------------------------- | ----------------------------------------------------------------------------- |
| 390×844                 | Cards  | All 16 layout rectangles meet 44×44                | Two initially obscured buttons fail axe; see below                            |
| 768×1024                | Table  | All 16 measure 40×44; project target contract FAIL | No action-target overlap; axe target-size passes its different WCAG threshold |
| 1024×900                | Table  | All 16 meet 44×44                                  | No overlap; axe target-size PASS                                              |

Each viewport contains eight rename, seven deactivate and one reactivate action. The inactive-toggle label contains its input and measures 44px high at all three widths. Browser emulation does not certify a physical device.

## Confirmed mobile occlusion

- At initial scrollY0, the Крео-дизайнер action row begins at Y703. Its buttons are 44px high, but the sticky create action covers their centers; axe-core 4.14.0 reports only 21px of unobscured clickable height for both actions.
- Ordinary `scrollIntoViewIfNeeded` leaves the row at Y703 and both findings remain. Explicit `scrollIntoView({block:'center'})` moves it to Y400 / scrollY303: hit testing reaches the intended control and axe has zero target-size violations.
- Do not treat this as missing mobile button height. M8 must review sticky-action occlusion and focused-control visibility; no product repair or acceptance waiver was made here.

## Ownership and validation limits

- Table actions in `components/positions/position-rows.tsx` use compact buttons with hidden labels below lg. The shared Button supplies coarse minimum height; the 768px icon actions still lack the required width. Consider a local coarse minimum width, preserving global Button defaults and existing handlers.
- Saved Admin session reused; all route mutation methods were intercepted and none were attempted. No seed/reset, rate-limit deletion, source/test/gallery or PNG write.
- A before/after SHA-256 inventory confirmed **3,218 tracked source/test/report/PNG files unchanged**. The shared execution lock serialized diagnostics; verified servers PID10200/18476 were stopped afterward and the lock released.
- Ignored local evidence in `D:/orca/recruiting-app/m7-verify/.cache/`: `m8-f10-baseline-results.json`, `m8-f10-mobile-axe-results.json`, `m8-f10-occlusion-results.json`, `m8-f10-centered-results.json`, `m8-f10-baseline-proof-{before,after}.json`. Diagnostics used the existing artifact; no fresh build, screenshot or mutation-flow test was run.
