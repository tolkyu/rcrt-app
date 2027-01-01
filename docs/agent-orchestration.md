# Agent orchestration details

Read only when delegating. Rules in `CLAUDE.md` §1 and §13 take priority.

## Sizing

| Complexity                            | Handling                                                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| SIMPLE: one bounded change            | Directly, focused validation                                                                                 |
| MEDIUM: limited feature or fix        | One implementation assignment including unit and integration tests (Codex: routine profile for routine work) |
| COMPLEX: cross-module or architecture | Only roles with a distinct deliverable, at most two open, integrate sequentially                             |

Risk is judged separately (`CLAUDE.md` §13). A small critical edit keeps critical gates. Critical review by a High specialist may include the `code-reviewer` scope; security and QA coverage stay separate where required.

## Assignment

ID and objective · PRD IDs (or n/a) · exact file ownership · known findings · acceptance criteria · constraints and dependencies · required validation · expected output. Pass excerpts, not full documents or history. Codex: `fork_turns: "none"` where available.

## Coordination

- One edit lease per checkout covers the orchestrator and its workers. Workers preserve others' edits; reviews are read-only.
- Worktrees do not remove shared resources: serialize integration and keep the build/integration/Playwright lock from the handoff.
- The orchestrator checks the real diff and test evidence before accepting.
- Verify that a model or profile exists in the running client before using it. Never silently downgrade critical work.

## Handoff

Task, implementation, files, decisions, validation actually run, open risks, next step. Use `docs/CLAUDE_HANDOFF.md`; old text goes to `docs/archive/handoff-log.md`. When measuring cost, compare equivalent accepted tasks only: agents spawned, input/cached/output tokens.
