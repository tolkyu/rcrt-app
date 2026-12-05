# M8-A — source review checkpoint

2026-12-05, base `56d482d`; MEDIUM complexity, standard visual risk. Scope: M8/F12/VAC-04, detail width and section arrangement only. This is not M8 acceptance.

## Implementation

- `vacancy-detail-view.tsx`: loaded and pending cards use available main width.
- `vacancy-overview.tsx`: detail uses an xl two-column grid, 24 px gap, 1:1.6 columns; urgency/team precede conditions in DOM. Inspector remains one column. Header, banners and content remain full width.
- `vacancy-content-panel.tsx`: readable content body has prose width. Existing availability/edit-link gates remain unchanged.
- No imports, hooks, network/data/authz/API/state-machine/translation or motion changes. Old stopped M7 work and all captures preserved.

## Independent reviews and executed checks

| Gate             | Actual evidence                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Engineer units   | 98/98 across content-panel, detail-view-denial, money, team-panel, status-flip, urgency-section                                                                                                        |
| Code review      | APPROVED; no findings; separate mounted `vacancies-ui.test.ts -t VacancyOverview`: 5 PASS / 36 filtered                                                                                                |
| Security         | Source PASS; no findings; `content-access.test.ts draft-actions.test.ts -t 'terminal denials remove protected state\|isPrivateDraft:\|ownDraftActions: who'`: 24 PASS / 28 filtered                    |
| Static           | Product typecheck, focused ESLint/Prettier and diff check PASS; final test-inclusive static results in [QA](qa-m8-a.md)                                                                                |
| Production build | Exit 0, complete final summary; private evidence `.cache/m8-runtime/build.log`, `build-result.json`                                                                                                    |
| Initial JS       | `corepack pnpm perf:size`: exit 0, every route within its cap; card 167.7 kB, list 173.37 kB, request 162.07 kB, positions 163.54 kB, create 181.51 kB, draft edit 182.09 kB gzip (rounded CLI values) |

The static size check covers one fresh production artifact, with each manifest chunk checked for exactly one resolved path. It is not a runtime benchmark or a speedup/CLS claim. A later attempt to save that output through Node `execFileSync(corepack.cmd)` failed EINVAL before execution; the original successful tool output remains the evidence. No size check was repeated.

## Resumed browser evidence

- The owner manually started the frozen artifact on port 3100/PID18592 after automatic approval had rejected server launches. No agent retried through another launch path or stopped the owner's server. Application source and BUILD_ID remain unchanged.
- Nine geometry cases PASS, including three roles, six viewport widths, exact salary/date bytes, section proportions and unchanged inspector stacking. A fixture-only failure was repaired once: a ZWJ emoji bypassed the normal input schema through SQL; fixture documents now pass the canonical schema before insertion. Original HTTP500 and trace remain retained.
- Keyboard/name supplement PASS: schema-bounded participant names retain full text/title; 40 real Tab-focus checks are visible and unobscured at 320/390/720/1024/1440. The initial diagnostic incorrectly hit-tested a native `sr-only` radio instead of its painted label; the correction measures that label and requires its 2 px focus outline. No product change. The 720 px test is reflow equivalence, not actual browser zoom.
- Thirteen changed-state PNGs and identical latest copies; gallery generation PASS. Eleven initial states received independent visual PASS; two private-draft states receive a separate appendix. The cancelled-private-draft capture uses the existing visible-DTO fixture override, not a real cancellation proof. No unrelated image was regenerated.
- Scoped performance observations PASS within their short readiness windows; no speedup, field-CLS, whole-page stability or hydration-repair acceptance claim. [Performance evidence](perf/review-m8-a.md), [visual review](ux/review-m8-a.md).

## Open gates

The expanded shared-screen inventory has 44 whole files / 1276 collected cases. All 1276 identities reconcile to 1182 PASS / 94 declared conditional SKIP, zero missing/duplicate/unresolved failing cases. Desktop398/5, mobile363/40, request desktop209/26, request mobile212/23 (PASS/SKIP). The 44 whole files completed serially in bounded batches. Collected cases are not passes. See [QA ledger](qa-m8-a.md) for current counts, original failures and exact exclusions. An interrupted QA worker hit its usage limit; a new bounded QA worker continues the saved ledger without repeating passes.

Local slice gates now pass within the reported limits. Keep PR #31 draft until final evidence checks are green, then complete full hosted gates before merge. Actual browser zoom and physical-phone checks remain owner-run; forced whole-card pending-to-loaded height parity is not certified (loaded/pending width parity is source-verified). No merge, deployment or Phase 2 acceptance. M8-B positions/F10 and M8-C inspection remain separate follow-ups.

Baseline: Codex session, main `56d482d`, initially clean isolated `tolkyu/m8-detail`; root lease `codex-m8-20261205`. Bounded engineer, QA, code and security sessions; code reviewer reused for performance source review, at most two active workers. Runtime/tool/cost/token metrics unavailable; no savings claim. One test typing repair and one lint callback-name correction are retained by QA. No product repair round.
