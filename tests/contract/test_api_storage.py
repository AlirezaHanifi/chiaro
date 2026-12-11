"""Where Chiaro keeps its data (contracts/http-api.md, System storage)."""

from fastapi.testclient import TestClient

from chiaro.api.app import create_app
from chiaro.api.routes import system


def test_storage_shape(client, analyzed_library):
    body = client.get("/api/system/storage").json()
    assert body["data_dir"] == str(analyzed_library.data_dir.resolve())
    assert body["source"] in {"flag", "env", "default"}
    assert body["total_bytes"] > 0
    parts = {p["key"]: p for p in body["parts"]}
    assert {"database", "analyses", "stills"} <= set(parts)
    assert parts["database"]["bytes"] > 0
    assert parts["analyses"]["bytes"] > 0 and parts["analyses"]["recreatable"] is True
    assert sum(p["bytes"] for p in body["parts"]) == body["total_bytes"]
    assert str(analyzed_library.root) in {lib["path"] for lib in body["libraries"]}
    assert "never copies" in body["libraries_note"]
    assert set(body["reveal"]) == {"available", "label"}


def test_source_env(monkeypatch, tmp_path):
    monkeypatch.setenv("CHIARO_DATA_DIR", str(tmp_path))
    assert system.data_dir_source(tmp_path.resolve()) == "env"
    monkeypatch.delenv("CHIARO_DATA_DIR")
    assert system.data_dir_source(tmp_path.resolve()) == "flag"


def test_reveal_runs_fixed_command(client, analyzed_library, monkeypatch):
    calls = []
    monkeypatch.setattr(system, "reveal_command", lambda p: ["true", str(p)])
    monkeypatch.setattr(system.subprocess, "Popen", lambda cmd, **kw: calls.append(cmd))
    r = client.post("/api/system/storage/reveal", params={"path": "/etc"})
    assert r.status_code == 200
    assert calls == [["true", str(analyzed_library.data_dir.resolve())]]  # a client-supplied path is ignored


def test_reveal_unavailable(client, monkeypatch):
    monkeypatch.setattr(system, "reveal_command", lambda p: None)
    assert client.post("/api/system/storage/reveal").status_code == 501


def test_reveal_refused_when_remote(analyzed_library, monkeypatch):
    calls = []
    monkeypatch.setattr(system.subprocess, "Popen", lambda cmd, **kw: calls.append(cmd))
    app = create_app(analyzed_library.data_dir, start_runner=False, browse_folders=False)
    with TestClient(app) as c:
        assert c.post("/api/system/storage/reveal").status_code == 403
        assert c.get("/api/system/storage").json()["reveal"]["available"] is False
    assert calls == []
