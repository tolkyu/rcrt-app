# M7-R2 focused code review

Independent reviewer verdict: **APPROVED for source and test design**, 2026-12-04. No blocking or should-fix findings. Runtime and whole-feature acceptance remain open.

- Reviewed the six vacancy components, two unit suites and new list geometry spec against `053991b` and the M7/F11 contract.
- Existing role/viewport column visibility, overflow classes, inspector width, D97/D99 predicate and URL/filter/Back/prefetch handlers are preserved. Shared FilterBar is unchanged.
- Blast-radius proof executed real list/urgency code: five focused unit cases passed; 36 cases excluded by that proof's filter. Closed urgent rows remain neutral; ordinary/selected urgent row and mobile-card styling use the shared predicate.
- Minor fixture-name encoding issue was corrected to readable synthetic text; its single focused unit passed, 13 cases excluded by the filter.
- The reviewer noted that loading/loaded body geometry was unproved. Root added a controlled single-line row-height comparison to the browser spec; runtime execution remains pending. This does not claim that row geometry already passes.
- Source review does not close build/size, shared-screen E2E, three-line title, actual baseline/fixed first-row position, themes or screenshot/UX gates. Scoped security evidence: [review](security/review-m7-r2.md).
