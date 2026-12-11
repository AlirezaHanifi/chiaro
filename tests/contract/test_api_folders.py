"""Folder browsing for the Add-folder control (contracts/http-api.md, Folders)."""

from fastapi.testclient import TestClient

from chiaro.api.app import create_app
from chiaro.api.routes import folders


def test_browse_lists_subfolders_and_counts_videos(client, tmp_path):
    (tmp_path / "Heat (1995)").mkdir()
    (tmp_path / "Heat (1995)" / "Heat.1995.mkv").write_bytes(b"")
    (tmp_path / "loose.mp4").write_bytes(b"")
    (tmp_path / ".hidden").mkdir()
    (tmp_path / "notes.txt").write_text("x")
    body = client.get("/api/folders", params={"path": str(tmp_path)}).json()
    assert body["path"] == str(tmp_path.resolve())
    assert [f["name"] for f in body["folders"]] == ["Heat (1995)"]
    assert body["videos"] == 2  # one loose file, one a level down
    assert [f["name"] for f in body["files"]] == ["loose.mp4"]  # videos directly inside, to pick one by one
    assert body["parent"] == str(tmp_path.resolve().parent)
    assert body["places"][0]["name"] == "Home"


def test_browse_errors(client, tmp_path):
    assert client.get("/api/folders", params={"path": str(tmp_path / "nope")}).status_code == 404
    (tmp_path / "f.txt").write_text("x")
    assert client.get("/api/folders", params={"path": str(tmp_path / "f.txt")}).status_code == 400


def test_health_reports_folder_capabilities(client):
    caps = client.get("/api/health").json()["folders"]
    assert caps["browse"] is True
    assert isinstance(caps["dialog"], bool)


def test_dialog_result(client, monkeypatch, tmp_path):
    monkeypatch.setattr(folders, "picker_command", lambda kind: ["echo", str(tmp_path)])
    assert client.post("/api/folders/pick").json()["path"] == str(tmp_path.resolve())
    films = f"{tmp_path / 'a.mkv'}\n{tmp_path / 'notes.txt'}\n{tmp_path / 'b b.mp4'}"
    monkeypatch.setattr(folders, "picker_command", lambda kind: ["printf", films])
    picked = client.post("/api/folders/pick", params={"kind": "files"}).json()["paths"]
    assert [p.rsplit("/", 1)[1] for p in picked] == ["a.mkv", "b b.mp4"]
    monkeypatch.setattr(folders, "picker_command", lambda kind: ["false"])
    assert client.post("/api/folders/pick").json() == {"path": None}
    assert client.post("/api/folders/pick", params={"kind": "files"}).json() == {"paths": []}
    monkeypatch.setattr(folders, "picker_command", lambda kind: None)
    assert client.post("/api/folders/pick").status_code == 501


def test_off_when_serving_remotely(analyzed_library):
    app = create_app(analyzed_library.data_dir, start_runner=False, browse_folders=False)
    with TestClient(app) as c:
        assert c.get("/api/folders").status_code == 403
        assert c.post("/api/folders/pick").status_code == 403
        assert c.get("/api/health").json()["folders"] == {"browse": False, "dialog": False}
