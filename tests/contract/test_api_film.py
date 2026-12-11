"""Contract: one film in depth, edits, similarity, export, compare (contracts/http-api.md)."""

from conftest import film_id


def _id(analyzed_library, title):
    with analyzed_library.connect() as conn:
        return film_id(conn, title)


def test_film_detail(client, analyzed_library):
    fid = _id(analyzed_library, "Harbor Lights")
    f = client.get(f"/api/films/{fid}").json()
    assert f["title"] == "Harbor Lights" and f["year"] == 2010 and f["directors"] == ["Cora Vint"]
    assert {
        "metrics_full",
        "palette",
        "hue",
        "stills",
        "sprite",
        "analyses",
        "analysis",
        "media",
        "provenance",
    } <= set(f)
    assert set(f["metrics_full"]["brightness"]) == {"value", "p10", "p50", "p90"}
    assert f["metrics_full"]["cut_rate"]["value"] > 0
    assert f["metrics_full"]["teal_orange"]["value"] > 50
    assert len(f["hue"]) == 36 and abs(sum(f["hue"]) - 1) < 1e-3
    assert f["sprite"]["cols"] == 10 and f["sprite"]["url"].startswith("/stills/")
    assert f["analysis"]["tier"] == "deep" and f["provenance"]["title"] == "nfo"
    assert client.get("/api/films/9999").status_code == 404


def test_film_detail_moods_stills_and_vocabulary(client, analyzed_library):
    fid = _id(analyzed_library, "Harbor Lights")
    f = client.get(f"/api/films/{fid}").json()
    assert f["moods"] and f["mood_bins"] == 200
    shares = [m["share"] for m in f["moods"]]
    assert shares == sorted(shares, reverse=True) and abs(sum(shares) - 100) < 1
    for m in f["moods"]:
        assert set(m) == {"name", "palette", "share", "series", "peak"}
        assert len(m["series"]) == f["mood_bins"] and all(0 <= x <= 1 for x in m["series"])
        assert 0 < len(m["palette"]) <= 5 and set(m["palette"][0]) == {"hex", "name", "share"}
        assert 0 <= m["peak"] <= f["duration"]
    assert f["stills"] and all(set(s["palette"][0]) == {"hex", "name", "share"} for s in f["stills"])
    assert all(1 <= len(s["palette"]) <= 5 for s in f["stills"])
    voc = f["vocabulary"]
    assert voc and set(voc[0]) == {"cell", "hex", "name", "share"}
    assert all(v["share"] >= 0.002 for v in voc) and sum(v["share"] for v in voc) <= 1.001
    assert 0 <= min(v["cell"] for v in voc) and max(v["cell"] for v in voc) < 200


def test_series_resampling(client, analyzed_library):
    fid = _id(analyzed_library, "Harbor Lights")
    s = client.get(f"/api/films/{fid}/series", params={"bins": 24}).json()
    assert s["bins"] == 24 and len(s["metrics"]["brightness"]) == 24 and len(s["strip"]) == 24
    cell, share = s["strip"][0][0]
    assert str(cell) in s["cells"] and 0 < share <= 1
    assert client.get(f"/api/films/{fid}/series", params={"bins": 5}).status_code == 422


def test_edit_metadata_with_validation(client, analyzed_library):
    fid = _id(analyzed_library, "Quiet Rooms")
    r = client.patch(
        f"/api/films/{fid}", json={"year": 1999, "directors": ["Dana Moss"], "franchises": ["Rooms"]}
    )
    assert r.status_code == 200
    f = r.json()
    assert f["year"] == 1999 and f["directors"] == ["Dana Moss"] and f["provenance"]["year"] == "user"
    assert [g["name"] for g in f["franchises"]] == ["Rooms"]
    assert client.patch(f"/api/films/{fid}", json={"year": 1700}).status_code == 400
    assert client.patch(f"/api/films/{fid}", json={"title": ""}).status_code == 400
    assert client.patch(f"/api/films/{fid}", json={"rating": 5}).status_code == 400
    # Restore for other tests.
    client.patch(f"/api/films/{fid}", json={"year": 1998, "directors": [], "franchises": []})


def test_similar_films_rank_the_sibling_first(client, analyzed_library):
    fid = _id(analyzed_library, "Demo Saga Part Three")
    sims = client.get(f"/api/films/{fid}/similar", params={"limit": 3}).json()
    assert sims[0]["film"]["title"] == "Demo Saga Part Four"
    assert sims[0]["similarity"] > sims[-1]["similarity"]
    assert {"metric", "delta"} <= set(sims[0]["differences"][0])


def test_export_json_and_csv(client, analyzed_library):
    fid = _id(analyzed_library, "Harbor Lights")
    j = client.get(f"/api/films/{fid}/export")
    assert j.headers["content-disposition"].endswith('harbor-lights.chiaro.json"')
    assert j.json()["metric_definitions"]["brightness"]["unit"] == "L×100"
    c = client.get(f"/api/films/{fid}/export", params={"format": "csv"})
    assert c.text.splitlines()[0].startswith("metric,name,unit,value")


def test_actions_queue_work(client, analyzed_library):
    fid = _id(analyzed_library, "Quiet Rooms")
    assert client.post(f"/api/films/{fid}/reanalyze", params={"tier": "deep"}).status_code == 202
    jobs = client.get("/api/jobs").json()
    assert jobs["counts"]["queued"] >= 1
    assert client.post(f"/api/films/{fid}/reanalyze", params={"tier": "x"}).status_code == 400
    with analyzed_library.connect() as conn:
        conn.execute("DELETE FROM jobs")


def test_compare(client, analyzed_library):
    ids = [_id(analyzed_library, t) for t in ("Demo Saga Part One", "Demo Saga Part Three", "Harbor Lights")]
    body = client.get("/api/compare", params={"ids": ",".join(map(str, ids)), "bins": 60}).json()
    assert [f["id"] for f in body["films"]] == ids
    assert len(body["films"][0]["series"]["strip"]) == 60
    assert len(body["similarity"]) == 3 and body["similarity"][0][0] == 100.0
    assert len(body["pairs"]) == 3
    assert client.get("/api/compare", params={"ids": str(ids[0])}).status_code == 400
    assert client.get("/api/compare", params={"ids": "1,x"}).status_code == 400


def test_compare_accepts_up_to_forty_films(client, analyzed_library):
    ids = [_id(analyzed_library, "Harbor Lights")]
    # 40 distinct ids that do not exist: past the cap is a 400, within it the first missing film is a 404.
    over = ",".join(str(i) for i in range(1, 42))
    assert client.get("/api/compare", params={"ids": over}).status_code == 400
    assert client.get("/api/compare", params={"ids": over.rsplit(",", 1)[0]}).status_code == 404
    assert ids
