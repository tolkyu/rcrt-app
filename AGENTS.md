# AGENTS.md

[`CLAUDE.md`](CLAUDE.md) is the engineering source of truth. Claude Code follows its session startup and role instructions as usual.

Codex starts with `CLAUDE.md` §§12–13 and the engineering sections applicable to the task. For product work, the coordinator checks [`docs/CLAUDE_HANDOFF.md`](docs/CLAUDE_HANDOFF.md) and the current checkpoint at the top of [`docs/PROGRESS.md`](docs/PROGRESS.md). Workers use the scope and references in their assignment. Commands and validation matrix: [`docs/ai-harness.md`](docs/ai-harness.md).

Only the roles in `CLAUDE.md` §1 may be spawned (never a built-in or generic agent). No screenshots by default (`CLAUDE.md` §7).
