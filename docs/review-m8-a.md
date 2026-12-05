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

## Open gates

Automatic command approval rejected both a hidden server launch and a foreground `next start --port 3100` launch with only `blocked by policy`. No server started; no wrapper/tool bypass was attempted. Browser checks, captures, visual review, zoom/focus/layout stability and actual shared-screen E2E remain unrun. See [QA inventory](qa-m8-a.md). Collected cases are not passes.

Keep the PR draft until runtime and hosted gates pass. No merge, deployment or Phase 2 acceptance. M8-B positions/F10 and M8-C inspection remain separate follow-ups. Physical-phone checks remain owner-run.

Baseline: Codex session, main `56d482d`, initially clean isolated `tolkyu/m8-detail`; root lease `codex-m8-20261205`. Bounded engineer, QA, code and security sessions; code reviewer reused for performance source review, at most two active workers. Runtime/tool/cost/token metrics unavailable; no savings claim. One test typing repair and one lint callback-name correction are retained by QA. No product repair round.
