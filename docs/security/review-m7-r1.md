# M7-R1 security review — D150

STATUS: PASS — scoped static review of `b0f3216` against main `3052028`, 2026-12-03. No material findings. Runtime QA and hosted CI remain separate gates.

- Header options still come from `listVisibleVerticals`; the menu receives no additional names. Unknown UUIDs receive only the localized unavailable label and a disabled menu item, including zero/single-vertical viewers.
- Menu choices do not grant access: vacancy queries combine the existing authorization scope and filters with AND. No server, authz or database source changed.
- The URL remains authoritative. Explicit `all` prevents cookie preset restoration; changing only the vertical retains other filters and clears cursor/selection. The cookie is a preference, not an authorization input.
- Server HTML contains an inert placeholder. The vacancy retry creates fresh lazy instances without rendering exception text or private state. Dashboard visibility, labels and empty failure fallback are retained.
- Local screenshot assertion-only mode rejects CI, retains both overflow checks, rendering waits and viewport/focus restoration, and skips only PNG output and attachments.

Reviewed paths: `components/shell/{app-shell,header-switcher,vacancies-vertical-switcher,vertical-switcher,vertical-switcher-menu}.tsx`, `components/vacancies/vacancies-view.tsx`, `tests/e2e/screens.ts`, and the unchanged vertical/vacancy scoping services and repository. Independent reviewer ran no tests, build or browser sessions.
