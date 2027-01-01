"""Validate the repository's supported AI adapter subset without network access."""

import re
import sys
import tomllib
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
WORKER_MODEL = "gpt-6.1-sol"
ORCHESTRATOR_MODEL = "gpt-6.2-sol"
ROLE_EFFORTS = {
    "business-analyst": "medium",
    "code-reviewer": "medium",
    "critical-specialist": "high",
    "database-engineer": "medium",
    "devops-engineer": "medium",
    "devops-engineer-routine": "low",
    "performance-engineer": "medium",
    "qa-engineer": "medium",
    "qa-engineer-routine": "low",
    "repository-explorer": "low",
    "security-engineer": "high",
    "senior-fullstack-engineer": "medium",
    "senior-fullstack-engineer-routine": "low",
    "solution-architect": "high",
    "ux-ui-designer": "medium",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def claude_frontmatter(path):
    text = path.read_text(encoding="utf-8")
    parts = text.split("---", 2)
    require(len(parts) == 3 and not parts[0].strip(), f"{path}: missing frontmatter")
    fields = {}
    for line in parts[1].strip().splitlines():
        match = re.fullmatch(r"([a-z_]+): ([^\r\n]+)", line)
        require(match is not None, f"{path}: unsupported frontmatter syntax")
        key, value = match.groups()
        require(key not in fields, f"{path}: duplicate {key}")
        require(not any(char in value for char in "{}[]&*!|>\"'"),
                f"{path}: use plain scalar frontmatter")
        fields[key] = value
    require(set(fields) == {"name", "description", "tools", "model", "effort"},
            f"{path}: unexpected or missing fields")
    require(fields["name"] == path.stem, f"{path}: role name mismatch")
    expected_model = "haiku" if path.stem == "repository-explorer" else "sonnet"
    require(fields["model"] == expected_model, f"{path}: review model policy before changing")
    require(fields["effort"] == "medium", f"{path}: review Claude effort policy before changing")
    return fields


def validate(root):
    config = tomllib.loads((root / ".codex/config.toml").read_text(encoding="utf-8"))
    require(set(config) == {"model", "model_reasoning_effort", "agents"},
            "Codex project config changed: review supported keys and permission inheritance")
    require(config["model"] == ORCHESTRATOR_MODEL and config["model_reasoning_effort"] == "medium",
            "Codex orchestrator policy mismatch")
    require(config["agents"] == {
        "enabled": True, "max_concurrent_threads_per_session": 2,
        "default_subagent_model": WORKER_MODEL,
        "default_subagent_reasoning_effort": "medium",
    }, "Codex agent defaults mismatch")
    codex_roles = sorted((root / ".codex/agents").glob("*.toml"))
    claude_roles = sorted((root / ".claude/agents").glob("*.md"))
    require({path.stem for path in codex_roles} == ROLE_EFFORTS.keys(),
            "Codex profile coverage mismatch")
    claude = {path.stem: claude_frontmatter(path) for path in claude_roles}
    shared_roles = {name.removesuffix("-routine") for name in ROLE_EFFORTS} - {"critical-specialist"}
    require(claude.keys() == shared_roles, "Claude / Codex role coverage mismatch")
    for path in codex_roles:
        role = tomllib.loads(path.read_text(encoding="utf-8"))
        require(set(role) == {"name", "description", "model", "model_reasoning_effort",
                              "developer_instructions"}, f"{path}: unexpected keys")
        require(role["name"] == path.stem, f"{path}: role name mismatch")
        require(role["model"] == WORKER_MODEL, f"{path}: unreviewed model")
        require(role["model_reasoning_effort"] == ROLE_EFFORTS[path.stem], f"{path}: routing mismatch")
        instructions = role["developer_instructions"]
        require(isinstance(instructions, str) and "CLAUDE.md §§12–13" in instructions,
                f"{path}: missing scoped Codex contract")
        base_role = path.stem.removesuffix("-routine")
        role_ref = ".claude/agents/" if base_role == "critical-specialist" else f".claude/agents/{base_role}.md"
        require(role_ref in instructions, f"{path}: missing shared responsibility reference")
    for path in ["AGENTS.md", "CLAUDE.md", "docs/ai-harness.md", "docs/CLAUDE_HANDOFF.md"]:
        require((root / path).is_file(), f"Missing {path}")
    return len(codex_roles), len(claude)


def main():
    codex_count, claude_count = validate(ROOT)
    print(f"PASS: Codex TOML ({codex_count} profiles), Claude plain-scalar frontmatter "
          f"({claude_count} roles), routing and inherited permissions. No live model call.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError) as error:
        print(f"FAIL: {error}", file=sys.stderr)
        sys.exit(1)
