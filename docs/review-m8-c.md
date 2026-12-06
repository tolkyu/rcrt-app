# M8-C source review

## Built fix validation - 2026-12-06

Root validated reviewed ebafdde on exact kJ86 artifact: loading/live maxdelta0px at320/390/720/1440,20focus observationsPASS; exact64cases63PASS/1source-declareddesktop touch-onlySKIP with mobilecounterpartPASS. Three actual images received independent UX PASS. No additional app changes or review finding. Source C-R1 repair1 and normal-Origin configuration repair1 PASS; full hosted CI/delivery pending.

## Historical source review — before runtime acceptance

Configured code-reviewer Sol Medium, read-only review; root records the verdict. The pending runtime gates below were subsequently completed as recorded above; hosted delivery gates remain required.

- Original two live-footer height changes preserve handlers, permissions, labels, keyboard shortcuts and desktop `md:h-10`.
- **C-R1 initially blocked:** request loading placeholders remained44px while loaded actions became48px. F9/G20 requires geometry within2px; two stacked actions added8px drift.
- **Focused fix APPROVED:** optional `FormSkeletonButton.mobileHeight:44|48` preserves the original default44px branch. Only both `REQUEST_BUTTONS` select48px. Desktop40px, coarse-pointer minimums, wrapping and other descriptors remain unchanged. No additional source blocker, should-fix or nit.
- Engineer31 existing unit cases across the two skeleton files and typecheck/lint/format/diff PASS. Private real-render proof confirms18 default/create/edit/legacy-flag outputs are byte-identical; request markup changes only the intended height tokens. The initial proof assertion did not account for `cn` token ordering; original retained, one focused proof-harness correction PASS. No class-mirroring test added.
- No reviewer tests, browser, database or source edits. Fresh built loading-versus-loaded button/footer parity within2px, correctly configured Origin, complete64-case QA, three captures/UX and full hosted CI remain required. Old artifact `DFu8T3DkqpeEbrYjP4Zcd` does not contain C-R1.

Product repair C-R1: attempt1 source approved, runtime pending. Origin issue M8C-QA-ORIGIN-1 is separate; no CSRF or permission guard is weakened.
