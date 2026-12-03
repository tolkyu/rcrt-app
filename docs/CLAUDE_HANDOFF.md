# Handoff - current state only

> Latest checkpoint only; earlier checkpoints: [archive](archive/handoff-log.md).

## Checkpoint - 2026-12-03 (Codex coordinator, work in progress)

Owner approved continuing the proposed Phase 2 recovery plan. Claude is stopped. Preserve all stopped dirty worktrees; never stash or steal leases. At most two open PRs; green hosted CI before integration to main. Phase 3 and VAC-01-2 B are not started.

- Remote main is `3052028` after PR #26 (`c2b876b`) and PR #25 (`3052028`) merged on 2026-12-03, each with 13/13 hosted checks green. D117, M3-M6, M10, C1 schema/read APIs and TASK B are already merged; stale November local handoffs do not reopen them.
- PR #26 (`8c7d0a5`) repairs only parent-scoped Postman/Puppeteer tooling advisories. Independent code/security review and local compatibility/audit checks are recorded in `docs/security/tooling-advisories-20261202.md` on that branch. All 13 hosted checks passed and PR #26 merged as `c2b876b`.
- PR #25 now includes the same dependency repair via merge `44636c1`; only PROGRESS conflicted and both entries were retained. Dependency patch IDs match. Hosted run `47112190697` passed all 13 checks; PR #25 merged as `3052028`. No deployment occurred.
- Integration checkout: `D:/orca/recruiting-app/phase2-resume`, branch `tolkyu/phase2-resume`. It tracks the PR #25 integration head without touching the previous checkout's lease or dirty files.
- Hydration branch: `D:/orca/recruiting-app/vacancy-hydration-fix`, clean source `f4fcd864`. Committed `docs/qa-hydration-fix.md` correctly records 80/80 collected samples, two failed performance gates and 767 selected regression passes / 41 skips. The ignored older draft report is stale. Full performance acceptance is NOT granted.
- Hydration still fails draft/mobile conditions growth (+60.4ms vs <=50ms) and card/desktop LCP (+268ms). Some excluded `*screens.spec.ts` contain assertions, not only captures; applicable coverage and the supplementary form interaction comparison remain open.
- New ignored diagnostic files `.cache/hydration-diagnostic-20261203*` retain 20/20 successful diagnostic visits with numeric/allowlisted metadata. Conditions delay is after child response; React retry throttling is a hypothesis awaiting causal confirmation. H1 render scheduling remains unresolved. Exactly two identities were refreshed; credentials stay private. Two owned fixtures were cleaned (zero live), both owned servers stopped after that batch.
- M7-R1 is being recovered in clean `D:/orca/recruiting-app/m7-resume`, branch `tolkyu/m7-resume`. Scope: one header filter on desktop/phone (D150), preserve unknown/single/all semantics and lazy retry. No list/table/F11 restyle yet. Independent code review approved implementation and its focused repair. Local 22 shell units, retry units, typecheck/lint/format passed. Production shared-screen E2E, build/size and runtime UX checks remain gates.
- Original Claude source plus approximately 876 PNG changes remain untouched in `D:/recruiting-wt/m7`. The older `m7-recovery` dirty tree/lease is also untouched. Do not bulk-copy or accept its screenshot changes.

## Next

1. Monitor post-merge main CI. PR #26/#25 are merged; do not reopen those completed slices.
2. Diagnose/repair the two hydration regressions, close omitted assertion coverage, review and require hosted CI.
3. Finish M7-R1 gates, then recover R2/F11 separately. Continue M8, M9, M11, candidate UI and C2 by dependencies. D137 purge/restore remains explicit; VAC-01-2 B requires separate GO.

## Shared resources and validation

- Heavy work uses `D:/recruiting-wt/.integration.lock` with named owner; each phase <=10 minutes. Only its owner releases it. No overlap of builds, Playwright or integration.
- Existing Supabase containers were started without reset. Persistent DB port55322: no user/vacancy reseed or rate-limit deletion. Disposable integration DB is port55332; migration0018 remains reserved.
- Reuse saved sessions, refresh only named expired test identities. Stop only verified newly owned PIDs. Preserve failed artifacts and passing checks; D129 prohibits repeated full local CI suites.
- Integration lease `codex-phase2-integration-20261203` released after publishing. Active leases: `codex-hydration-resume-20261203` and `codex-m7-resume-20261203`; release each after its handoff. Existing old leases were not recovered.
- Coordinator complexity/risk: CI integration SIMPLE/standard (exact reviewed dependency diff; docs-only conflict); M7-R1 MEDIUM/standard; hydration MEDIUM/standard plus privacy review. Two bounded workers, no nested agents. Usage/cost metrics unavailable; no savings or speedup claim.

- Conditions repair moved the hydration gate inside the lazy body; independent code review approved and 32 focused tests passed. Fresh fixed production build/comparison is in progress; the historical failed gates remain preserved. Local screenshot assertion-only mode keeps all geometry checks, skips PNG writes and is rejected in CI.
