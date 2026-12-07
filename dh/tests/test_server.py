import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import RunManager, ValidationError  # noqa: E402


class FakeRunner:
    def __init__(self):
        self.calls = []

    def run(self, *, workspace: Path, session_id: str, prompt: str) -> str:
        self.calls.append((workspace, session_id, prompt))
        return "resposta fake"


class RunManagerTest(unittest.TestCase):
    def test_accepts_workspace_inside_root_and_builds_prompt(self):
        with tempfile.TemporaryDirectory() as root:
            workspace = Path(root) / "repo"
            workspace.mkdir()
            runner = FakeRunner()
            manager = RunManager(runner=runner, workspace_root=Path(root), max_jobs=1)
            run = manager.submit(
                {
                    "workspace": str(workspace),
                    "sessionId": "sessao-1",
                    "prompt": "Revise product/PRD.md",
                    "skill": "BRAINSTORM",
                }
            )
            self.assertIn(run.status, {"queued", "running", "done"})
            import time

            for _ in range(50):
                current = manager.get(run.id)
                if current and current.status == "done":
                    break
                time.sleep(0.01)
            self.assertEqual(manager.get(run.id).status, "done")
            self.assertIn("BRAINSTORM", runner.calls[0][2])
            self.assertIn("product/PRD.md", runner.calls[0][2])

    def test_rejects_workspace_outside_root(self):
        with tempfile.TemporaryDirectory() as root, tempfile.TemporaryDirectory() as other:
            manager = RunManager(runner=FakeRunner(), workspace_root=Path(root), max_jobs=1)
            with self.assertRaises(ValidationError):
                manager.submit({"workspace": other, "sessionId": "s", "prompt": "x"})


if __name__ == "__main__":
    unittest.main()
