# D117 — final integrated acceptance, 2026-12-02

**Code: APPROVED. Security: APPROVED within scope. No blocking findings.** Independent assignments: D117-FINAL-ACCEPTANCE (critical-specialist acting as code-reviewer) and D117-FINAL-SECURITY (security-engineer). Reviewers made no changes and ran no new tests.

Product baseline: `main e0efb19`, including D117 merge `370a9ac` (PR #9 source `c2647a3`). Review checkout `d91636a` differs only in documentation. The owning D117 integration seams retain their merged implementation. Unmerged HYDRATION-FIX-1 is excluded.

| Criterion                                      | Independently checked source                                                                                                                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live editor readiness; no delayed submit       | `lib/vacancy-content-form.ts`, `vacancy-form-content.tsx`, `use-create-vacancy.ts`: captured live handle/generation, invalidation on loading/failure/retry/unmount                                                                    |
| Dirty text and Clear/Undo                      | `vacancy-content-field.tsx`, `rich-text-editor-runtime.tsx`: invalid buffers remain dirty, Clear retains the mounted buffer, canonical reload resets old Undo; omission/null/replacement remain distinct                              |
| Draft consistency                              | Draft loader and `use-edit-vacancy.ts`: same id/version/DRAFT required for adoption; mismatch retains local edits; existing draft commands remain separate from published-content PATCH                                               |
| Actor/session isolation                        | `app/(app)/layout.tsx`: verified user/session provider key remounts private state; dirty documents and Undo do not cross it                                                                                                           |
| Access loss and permission                     | `use-edit-vacancy.ts`: invalidate continuations, release leave guard, clear handle/baseline and remove form; fresh locked author/grant checks remain in `server/services/vacancy-draft.ts`; D133 remains in published-content service |
| Availability and accessible Ukrainian feedback | Native-disabled loading/failure actions retain Ukrainian reason and `aria-describedby`; initialized editor and connected DOM required; retry/generation filters stale callbacks                                                       |
| Privacy                                        | No new logging/storage or module-level document buffers; documents arrive through authorized server props                                                                                                                             |

Earlier ACCESS, F10-B and integrated security reports were reused for their bounded findings. Reviewers independently checked current integration seams; an old component approval alone was not treated as whole-feature acceptance.

## Existing runtime evidence used

[Hosted run 46521319972](https://github.com/tolkyu/rcrt-app/actions/runs/46521319972), source `c2647a3`, passed all jobs. Actual logs confirm desktop/mobile D117 adoption, chunk failure/partial retry, invalid buffer, concurrency and both identity cases. Request groups recorded 209 passed / 26 skipped and 212 passed / 23 skipped; the named D117 cases ran. Skips remain skips.

The hosted size gate measured create 180.9 kB and draft 181.48 kB under D149's two 185 kB caps; other caps remain 180 kB. Existing 320 px, landscape and 200% reflow-emulation evidence is linked in [delivery status](DELIVERY_STATUS.md). No CI was awaited or rerun for this review.

## Closure and limits

This closes the missing final independent code/security acceptance of integrated D117 at the reviewed baseline. Existing regression gates remain; a later concrete defect or impacting change needs a scoped follow-up.

Physical-phone verification remains owner-run. The 720×450 reflow scenario does not prove real browser zoom or physical-device behavior. Revocation applies after observation by existing access checks. Current dependency audit, unmerged hydration changes, Phase 2 completion and release authorization are outside this approval.
