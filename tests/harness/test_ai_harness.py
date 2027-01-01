import importlib.util
import shutil
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("check_ai_harness", ROOT / "scripts/check-ai-harness.py")
HARNESS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(HARNESS)


class HarnessValidationTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        shutil.copytree(ROOT / ".codex/agents", self.root / ".codex/agents")
        shutil.copytree(ROOT / ".claude/agents", self.root / ".claude/agents")
        for name in (".codex/config.toml", "AGENTS.md", "CLAUDE.md", "docs/ai-harness.md", "docs/CLAUDE_HANDOFF.md"):
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, path)

    def replace(self, name, old, new):
        path = self.root / name
        source = path.read_text(encoding="utf-8")
        self.assertIn(old, source)
        path.write_text(source.replace(old, new, 1), encoding="utf-8")

    def test_repository_profiles_and_claude_adapters(self):
        self.assertEqual(HARNESS.validate(self.root), (15, 11))

    def test_missing_routine_profile(self):
        (self.root / ".codex/agents/qa-engineer-routine.toml").unlink()
        with self.assertRaisesRegex(ValueError, "profile coverage mismatch"):
            HARNESS.validate(self.root)

    def test_critical_effort_downgrade(self):
        self.replace(".codex/agents/critical-specialist.toml", '"high"', '"medium"')
        with self.assertRaisesRegex(ValueError, "routing mismatch"):
            HARNESS.validate(self.root)

    def test_project_permission_override(self):
        self.replace(".codex/config.toml", "[agents]", 'approval_policy = "never"\n\n[agents]')
        with self.assertRaisesRegex(ValueError, "permission inheritance"):
            HARNESS.validate(self.root)

    def test_claude_effort_drift(self):
        self.replace(".claude/agents/qa-engineer.md", "effort: medium", "effort: high")
        with self.assertRaisesRegex(ValueError, "Claude effort policy"):
            HARNESS.validate(self.root)


if __name__ == "__main__":
    unittest.main()
