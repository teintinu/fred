"""Internal HTTP wrapper for DeepSeek Harness (DH).

The Fred coordinator calls this service to run one DH session. The wrapper owns
the Python SDK lifecycle and exposes asynchronous runs so the Fred UI never
blocks on a long agent turn.
"""

from __future__ import annotations

import hmac
import json
import os
import re
import threading
import time
import uuid
from dataclasses import asdict, dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import urlparse


MAX_BODY_BYTES = 256 * 1024
MAX_PROMPT_CHARS = 128_000
MAX_SKILL_CHARS = 32_000
SESSION_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")


class ValidationError(ValueError):
    pass


class BusyError(RuntimeError):
    pass


class Runner(Protocol):
    def run(self, *, workspace: Path, session_id: str, prompt: str) -> str:
        ...


class DhSdkRunner:
    """Runs one SDK turn in an isolated SDK context."""

    def __init__(
        self,
        *,
        model: str,
        provider: str,
        dsh_home: Path,
        profile: str,
        max_tokens: int,
    ) -> None:
        self.model = model
        self.provider = provider
        self.dsh_home = dsh_home
        self.profile = profile
        self.max_tokens = max_tokens

    def run(self, *, workspace: Path, session_id: str, prompt: str) -> str:
        # Imported lazily so the HTTP contract and tests do not require the SDK.
        from deepseek_harness import DeepSeekHarness

        with DeepSeekHarness(
            provider=self.provider,
            model=self.model,
            max_tokens=self.max_tokens,
            cwd=str(workspace),
            dsh_home=str(self.dsh_home),
            profile=self.profile,
        ) as harness:
            result = harness.run(prompt, session_id=session_id)
        return str(result.final_response or "")


@dataclass
class Run:
    id: str
    workspace: str
    session_id: str
    prompt: str
    status: str = "queued"
    response: str = ""
    error: str = ""
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)

    def public(self) -> dict[str, Any]:
        data = asdict(self)
        data.pop("prompt", None)
        return data


class RunManager:
    def __init__(self, *, runner: Runner, workspace_root: Path, max_jobs: int) -> None:
        self.runner = runner
        self.workspace_root = workspace_root.resolve()
        self.max_jobs = max(1, max_jobs)
        self._runs: dict[str, Run] = {}
        self._lock = threading.Lock()

    def validate_workspace(self, value: str) -> Path:
        if not isinstance(value, str) or not value.strip():
            raise ValidationError("workspace é obrigatório.")
        candidate = Path(value)
        if not candidate.is_absolute():
            raise ValidationError("workspace deve ser um caminho absoluto.")
        try:
            resolved = candidate.resolve(strict=True)
        except FileNotFoundError as error:
            raise ValidationError("workspace não existe.") from error
        if not resolved.is_dir():
            raise ValidationError("workspace não é um diretório.")
        if resolved != self.workspace_root and self.workspace_root not in resolved.parents:
            raise ValidationError("workspace fora da raiz permitida.")
        return resolved

    def submit(self, body: dict[str, Any]) -> Run:
        workspace = self.validate_workspace(body.get("workspace"))  # type: ignore[arg-type]
        session_id = body.get("sessionId")
        if not isinstance(session_id, str) or not SESSION_RE.fullmatch(session_id):
            raise ValidationError("sessionId inválido.")
        prompt = body.get("prompt")
        if not isinstance(prompt, str) or not prompt.strip():
            raise ValidationError("prompt é obrigatório.")
        if len(prompt) > MAX_PROMPT_CHARS:
            raise ValidationError("prompt excede o limite.")
        skill = body.get("skill")
        if skill is not None and (not isinstance(skill, str) or len(skill) > MAX_SKILL_CHARS):
            raise ValidationError("skill inválida.")
        with self._lock:
            active = sum(1 for run in self._runs.values() if run.status in {"queued", "running"})
            if active >= self.max_jobs:
                raise BusyError("limite de execuções simultâneas atingido.")
            run_id = uuid.uuid4().hex
            run = Run(
                id=run_id,
                workspace=str(workspace),
                session_id=session_id,
                prompt=self._prompt_with_skill(prompt, skill),
            )
            self._runs[run_id] = run
        thread = threading.Thread(target=self._execute, args=(run_id,), daemon=True, name=f"dh-run-{run_id[:8]}")
        thread.start()
        return run

    @staticmethod
    def _prompt_with_skill(prompt: str, skill: str | None) -> str:
        if not skill or not skill.strip():
            return prompt
        return (
            "Use integralmente o skill abaixo para conduzir esta sessão.\n\n"
            "--- SKILL ---\n"
            f"{skill.strip()}\n"
            "--- FIM DO SKILL ---\n\n"
            f"{prompt}"
        )

    def _execute(self, run_id: str) -> None:
        with self._lock:
            run = self._runs.get(run_id)
            if not run:
                return
            run.status = "running"
            run.updated_at = time.time()
        try:
            response = self.runner.run(
                workspace=Path(run.workspace),
                session_id=run.session_id,
                prompt=run.prompt,
            )
            with self._lock:
                run.response = response
                run.status = "done"
                run.updated_at = time.time()
        except Exception as error:  # noqa: BLE001 - reported to the coordinator
            with self._lock:
                run.error = str(error)[:2_000]
                run.status = "error"
                run.updated_at = time.time()

    def get(self, run_id: str) -> Run | None:
        with self._lock:
            return self._runs.get(run_id)

    def health(self) -> dict[str, Any]:
        with self._lock:
            active = sum(1 for run in self._runs.values() if run.status in {"queued", "running"})
        return {"status": "ok", "activeRuns": active, "maxJobs": self.max_jobs}


def _json_response(handler: BaseHTTPRequestHandler, status: int, data: dict[str, Any]) -> None:
    body = json.dumps(data, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("content-type", "application/json; charset=utf-8")
    handler.send_header("content-length", str(len(body)))
    handler.send_header("cache-control", "no-store")
    handler.end_headers()
    handler.wfile.write(body)


class DhHandler(BaseHTTPRequestHandler):
    server_version = "fred-dh/0.1"
    protocol_version = "HTTP/1.1"

    manager: RunManager
    token: str

    def log_message(self, format: str, *args: Any) -> None:
        # Keep request logs free of prompts and credentials.
        print(f"[dh] {self.address_string()} {format % args}", flush=True)

    def _authorized(self) -> bool:
        header = self.headers.get("authorization", "")
        if not header.startswith("Bearer "):
            return False
        return hmac.compare_digest(header[7:], self.token)

    def _path(self) -> str:
        return urlparse(self.path).path

    def do_GET(self) -> None:  # noqa: N802
        path = self._path()
        if path == "/health":
            return _json_response(self, 200, self.manager.health())
        if not self._authorized():
            return _json_response(self, 401, {"code": "UNAUTHORIZED", "error": "Token inválido."})
        if path.startswith("/v1/runs/"):
            run = self.manager.get(path.rsplit("/", 1)[-1])
            if not run:
                return _json_response(self, 404, {"code": "NOT_FOUND", "error": "Run não encontrada."})
            return _json_response(self, 200, run.public())
        return _json_response(self, 404, {"code": "NOT_FOUND", "error": "Rota não encontrada."})

    def do_POST(self) -> None:  # noqa: N802
        if not self._authorized():
            return _json_response(self, 401, {"code": "UNAUTHORIZED", "error": "Token inválido."})
        if self._path() != "/v1/runs":
            return _json_response(self, 404, {"code": "NOT_FOUND", "error": "Rota não encontrada."})
        try:
            length = int(self.headers.get("content-length", "0"))
        except ValueError:
            return _json_response(self, 400, {"code": "BAD_BODY", "error": "Content-Length inválido."})
        if length <= 0 or length > MAX_BODY_BYTES:
            return _json_response(self, 413, {"code": "BODY_TOO_LARGE", "error": "Corpo inválido ou grande demais."})
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(body, dict):
                raise ValueError
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError):
            return _json_response(self, 400, {"code": "BAD_JSON", "error": "JSON inválido."})
        try:
            run = self.manager.submit(body)
        except ValidationError as error:
            return _json_response(self, 400, {"code": "INVALID", "error": str(error)})
        except BusyError as error:
            return _json_response(self, 429, {"code": "BUSY", "error": str(error)})
        return _json_response(self, 202, {"runId": run.id, "status": run.status})


def build_manager() -> RunManager:
    workspace_root = Path(os.environ.get("DH_WORKSPACE_ROOT", "/srv/fred/data/workspaces"))
    dsh_home = Path(os.environ.get("DSH_HOME", "/srv/fred/dh"))
    runner = DhSdkRunner(
        provider=os.environ.get("DH_PROVIDER", "deepseek-official"),
        model=os.environ.get("DH_MODEL", "deepseek-v4-flash"),
        dsh_home=dsh_home,
        profile=os.environ.get("DH_PROFILE", "sdk-minimal"),
        max_tokens=int(os.environ.get("DH_MAX_TOKENS", "49152")),
    )
    return RunManager(
        runner=runner,
        workspace_root=workspace_root,
        max_jobs=int(os.environ.get("DH_MAX_JOBS", "2")),
    )


def main() -> None:
    token = os.environ.get("DH_TOKEN", "")
    if not token:
        raise SystemExit("DH_TOKEN é obrigatório.")
    manager = build_manager()
    DhHandler.manager = manager
    DhHandler.token = token
    port = int(os.environ.get("DH_LISTEN_PORT", "8090"))
    server = ThreadingHTTPServer(("0.0.0.0", port), DhHandler)
    print(f"[dh] escutando em :{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
