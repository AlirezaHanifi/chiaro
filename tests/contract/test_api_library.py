"""Contract: system, libraries, films listing and jobs (contracts/http-api.md)."""

from chiaro.analysis.metrics import REGISTRY

CARD_KEYS = {
    "id",
    "title",
    "year",
    "directors",
    "franchises",
    "status",
    "tier",
    "flags",
    "palette",
    "strip",
    "still",
    "metrics",
}


def test_health_metrics_vocabulary(client):
    h = client.get("/api/health").json()
    assert h["ffmpeg"]["found"] and h["films"] == 6
    metrics = client.get("/api/metrics").json()
    assert {m["key"] for m in metrics} == set(REGISTRY)
    assert all({"definition", "unit", "direction", "range", "scale", "tier"} <= set(m) for m in metrics)
    vocab = client.get("/api/vocabulary").json()
    assert len(vocab) == 200 and vocab[0]["hex"].startswith("#")


def test_films_list_cards_and_sorting(client):
    body = client.get("/api/films").json()
    assert body["total"] == 6
    card = body["films"][0]
    assert CARD_KEYS <= set(card)
    assert len(card["strip"]) == 48 and all(isinstance(c, str) for c in card["strip"] if c)
    assert card["tier"] == "deep" and card["still"].startswith("/stills/")
    darkest_first = client.get("/api/films", params={"sort": "brightness"}).json()["films"]
    values = [f["metrics"]["brightness"] for f in darkest_first]
    assert values == sorted(values)
    assert darkest_first[0]["title"].startswith("Demo Saga Part")


def test_films_filters(client):
    def titles(**params):
        return {f["title"] for f in client.get("/api/films", params=params).json()["films"]}

    assert titles(q="ortiz") == {"Demo Saga Part Three", "Demo Saga Part Four"}
    assert titles(q="demo saga") >= {"Demo Saga Part One"}
    assert titles(max_brightness=35) == {"Demo Saga Part Three", "Demo Saga Part Four"}
    assert titles(flag="letterboxed") == {"Harbor Lights"}
    assert titles(status="deep") == titles()
    assert client.get("/api/films", params={"sort": "nonsense"}).status_code == 400
    assert client.get("/api/films", params={"min_nonsense": 1}).status_code == 400


def test_libraries_and_validation(client, tmp_path):
    libs = client.get("/api/libraries").json()
    assert len(libs) == 1 and libs[0]["files"] == 6 and libs[0]["reachable"]
    assert client.post("/api/libraries", json={"path": str(tmp_path / "nope")}).status_code == 400
    assert client.post("/api/libraries", json={"path": libs[0]["path"]}).status_code == 409
    assert client.post("/api/libraries", json={}).status_code == 400
    assert client.delete("/api/libraries/999").status_code == 404


def test_add_several_and_remove_keeps_films(scratch_client, tmp_path):
    client = scratch_client
    lib = client.get("/api/libraries").json()[0]
    first = client.get("/api/films").json()["films"][0]["id"]
    inside = client.get(f"/api/films/{first}").json()["media"][0]["path"]  # a counted film
    (tmp_path / "x.txt").write_text("x")
    (tmp_path / "more").mkdir()
    body = client.post(
        "/api/libraries", json={"paths": [str(tmp_path / "more"), str(inside), str(tmp_path / "x.txt")]}
    ).json()
    assert [a["path"] for a in body["added"]] == [str(tmp_path / "more")]
    assert body["already"][0]["covered_by"] == lib["path"]
    assert "not a video" in body["errors"][0]["error"]
    films = client.get("/api/films").json()["total"]
    assert client.delete(f"/api/libraries/{lib['id']}").status_code == 204
    assert client.get("/api/films").json()["total"] == films  # kept, now offline
    assert {f["status"] for f in client.get("/api/films").json()["films"]} == {"offline"}
    assert [x["path"] for x in client.get("/api/libraries").json()] == [str((tmp_path / "more").resolve())]


def test_ignored_files_and_include(scratch_client):
    client = scratch_client
    lib = client.get("/api/libraries").json()[0]
    ignored = client.get(f"/api/libraries/{lib['id']}/ignored").json()
    assert {i["reason"] for i in ignored} >= {"sample", "short"}
    short = next(i for i in ignored if i["reason"] == "short")
    assert short["explanation"] and short["duration"] > 0
    assert client.post(f"/api/media/{short['id']}/include").status_code == 202
    assert all(i["id"] != short["id"] for i in client.get(f"/api/libraries/{lib['id']}/ignored").json())
    sample = next(i for i in ignored if i["reason"] == "sample")
    body = client.post("/api/libraries", json={"paths": [sample["path"]]}).json()  # picked by hand
    assert body["added"][0]["included"] and not body["already"]
    assert client.post("/api/media/999999/include").status_code == 404


def test_scan_requires_a_runner(client):
    assert client.post("/api/scan").status_code == 409  # the test app runs without background workers


def test_jobs_and_settings(client):
    jobs = client.get("/api/jobs").json()
    assert {"paused", "counts", "running", "failed", "queued", "coverage", "throughput"} <= set(jobs)
    assert jobs["coverage"] == {"deep": 6}
    s = client.patch("/api/settings", json={"rescan_minutes": 30}).json()
    assert s["rescan_minutes"] == 30
    assert client.patch("/api/settings", json={"workers": 999}).status_code == 400
    assert client.patch("/api/settings", json={"bogus": 1}).status_code == 400
    assert client.post("/api/jobs/999/retry").status_code == 404


def test_stills_are_served_and_paths_are_locked_down(client):
    still = client.get("/api/films").json()["films"][0]["still"]
    r = client.get(still)
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"
    # Dot segments are normalized away by the client (lands on the SPA page); encoded ones hit the guard.
    assert "root:" not in client.get("/stills/../../etc/passwd").text
    assert client.get("/stills/..%2F..%2Fetc/passwd").status_code == 404
    assert client.get("/stills/0123456789abcdef01234567/..%2F..%2Fchiaro.db").status_code == 404
    assert client.get("/stills/0123456789abcdef01234567/secret.txt").status_code == 404


def test_spa_fallback_and_unknown_api(client):
    assert client.get("/films/1").status_code == 200
    assert client.get("/api/nope").status_code == 404


def test_add_with_review_then_exclude_and_include(scratch_client, tmp_path):
    import shutil

    client = scratch_client
    film = client.get("/api/films?sort=title").json()["films"][0]
    src = client.get(f"/api/films/{film['id']}").json()["media"][0]["path"]
    new = tmp_path / "elsewhere"
    new.mkdir()
    shutil.copy(src, new / "Copied.Film.1999.mkv")  # same content: the scan finds a known film
    body = client.post("/api/libraries", json={"paths": [str(new)], "review": True}).json()
    rows = body["review"]
    assert len(rows) == 1 and rows[0]["file"] == "Copied.Film.1999.mkv"
    row = rows[0]
    assert row["film_id"] and row["title"] and row["match"] is None and "title" in row["provenance"]
    lib_id = body["added"][0]["id"]
    assert client.get(f"/api/libraries/review?ids={lib_id}").json()[0]["media_id"] == row["media_id"]

    assert client.post(f"/api/media/{row['media_id']}/exclude").status_code == 202
    from chiaro import db
    from chiaro.library import scanner
    from chiaro.settings import Settings

    conn = db.connect(tmp_path / "data")
    scanner.scan(conn, Settings.load(conn))  # a rescan keeps the owner's choice
    conn.close()
    again = client.get(f"/api/libraries/review?ids={lib_id}").json()[0]
    assert again["ignored"] == "excluded" and again["film_id"] is None
    assert client.post(f"/api/media/{row['media_id']}/include").status_code == 202
    assert client.get(f"/api/libraries/review?ids={lib_id}").json()[0]["ignored"] is None
