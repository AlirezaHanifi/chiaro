"""Contract: groups, evolution and collection insights (contracts/http-api.md)."""

import pytest
from conftest import film_id


def test_groups_list(client):
    groups = client.get("/api/groups").json()
    by = {(g["kind"], g["name"]): g for g in groups}
    saga = by[("franchise", "Demo Saga")]
    assert saga["count"] == 4 and saga["analyzed"] == 4 and saga["years"] == [2001, 2005]
    assert saga["palette"] and len(saga["strips"]) == 4
    assert ("director", "Ada Lane") in by
    assert all(g["kind"] == "director" for g in client.get("/api/groups", params={"kind": "director"}).json())
    assert client.get("/api/groups", params={"kind": "nope"}).status_code == 400


def test_evolution_finds_the_director_change(client):
    saga = next(g for g in client.get("/api/groups").json() if g["name"] == "Demo Saga")
    evo = client.get(f"/api/groups/{saga['id']}/evolution").json()
    titles = [f["title"] for f in evo["films"]]
    assert titles == [
        "Demo Saga Part One",
        "Demo Saga Part Two",
        "Demo Saga Part Three",
        "Demo Saga Part Four",
    ]
    top = evo["shifts"][0]
    assert (top["from_id"], top["to_id"]) == (evo["films"][1]["id"], evo["films"][2]["id"])
    eras = {tuple(e["directors"]): e for e in evo["eras"]}
    assert "darker" in eras[("Ben Ortiz",)]["summary"]
    assert len(evo["series"]["brightness"]) == 4
    assert evo["typical"]["palette"]


def test_custom_group_lifecycle(client, analyzed_library):
    with analyzed_library.connect() as conn:
        ids = [film_id(conn, "Harbor Lights"), film_id(conn, "Quiet Rooms")]
    r = client.post("/api/groups", json={"name": "Night shoots", "film_ids": ids})
    assert r.status_code == 201
    gid = r.json()["id"]
    assert [f["id"] for f in r.json()["films"]] == ids
    assert client.post("/api/groups", json={"name": "night SHOOTS", "film_ids": []}).status_code == 409
    assert (
        client.put(f"/api/groups/{gid}/members", json={"film_ids": ids[::-1]}).json()["films"][0]["id"]
        == ids[1]
    )
    assert client.put(f"/api/groups/{gid}/members", json={"film_ids": [9999]}).status_code == 404
    franchise = next(g for g in client.get("/api/groups").json() if g["kind"] == "franchise")
    assert client.delete(f"/api/groups/{franchise['id']}").status_code == 409
    assert client.delete(f"/api/groups/{gid}").status_code == 204
    assert client.get(f"/api/groups/{gid}").status_code == 404


def test_atlas_trends_distinctive(client):
    atlas = client.get("/api/atlas").json()
    assert atlas["count"] == 6 and len(atlas["films"]) == 6
    assert all(-1.0001 <= p["x"] <= 1.0001 for p in atlas["points"])
    for p in atlas["points"]:
        assert p["kind"] == "film" and p["key"] == f"f{p['id']}" and p["label"]
        assert p["episodes"] is None and p["group_id"] is None
        assert len(p["nearest"]) == 3 and p["nearest"][0]["key"] != p["key"]
        assert {"year", "directors", "franchise", "palette", "distinctiveness"} <= p.keys()
    assert atlas["episodes"] == [] and atlas["layout"] == "titles" and atlas["items"] == 6
    trends = client.get("/api/trends", params={"metric": "brightness"}).json()
    assert [p["year"] for p in trends["points"]] == sorted(p["year"] for p in trends["points"])
    assert {d["decade"] for d in trends["decades"]} == {1990, 2000, 2010}
    assert client.get("/api/trends", params={"metric": "nope"}).status_code == 400
    assert client.get("/api/trends", params={"metric": "brightness", "x": "nope"}).status_code == 400
    assert trends["x"] == "year" and [p["x"] for p in trends["points"]] == [
        p["year"] for p in trends["points"]
    ]
    assert all(p["show"] is None and p["group_id"] is None for p in trends["points"])
    assert {"season", "episode", "episode_title", "directors"} <= trends["points"][0].keys()
    fit = trends["fit"]
    assert fit["n"] == len(trends["points"]) and -1 <= fit["r"] <= 1
    assert {"slope", "intercept"} <= fit.keys()
    dist = client.get("/api/distinctive", params={"limit": 2}).json()
    assert len(dist["most"]) == 2 and dist["most"][0]["distinctiveness"] >= dist["most"][1]["distinctiveness"]


def test_atlas_folds_a_show_into_one_point(scratch_client, tmp_path):
    import sqlite3

    before = scratch_client.get("/api/atlas").json()
    ids = [p["id"] for p in before["points"]][:3]
    conn = sqlite3.connect(tmp_path / "data" / "chiaro.db")
    with conn:
        for n, fid in enumerate(ids, 1):
            conn.execute(
                "UPDATE films SET title = ?, season = 1, episode = ? WHERE id = ?",
                (f"Night Show S01E0{n}", n, fid),
            )
    conn.close()
    atlas = scratch_client.get("/api/atlas").json()
    assert atlas["count"] == len(before["points"]) - 2
    shows = [p for p in atlas["points"] if p["kind"] == "series"]
    assert len(shows) == 1
    show = shows[0]
    assert show["label"] == "Night Show" and show["episodes"] == 3 and show["key"] == "s:night show"
    assert show["id"] == ids[0] and len(show["nearest"]) == 3 and show["palette"]
    eps = [e for e in atlas["episodes"] if e["series"] == show["key"]]
    assert sorted(e["id"] for e in eps) == sorted(ids)
    assert all(-1.5 <= e["x"] <= 1.5 for e in eps)
    assert all(p["kind"] == "film" for p in atlas["points"] if p is not show)
    assert len(atlas["films"]) == atlas["count"] - 1


def test_atlas_with_only_two_shows_places_every_episode(scratch_client, tmp_path):
    import sqlite3

    ids = [p["id"] for p in scratch_client.get("/api/atlas").json()["points"]]
    conn = sqlite3.connect(tmp_path / "data" / "chiaro.db")
    with conn:
        for n, fid in enumerate(ids):
            show = "Alpha" if n < 3 else "Beta"
            conn.execute(
                "UPDATE films SET title = ?, season = 1, episode = ? WHERE id = ?",
                (f"{show} S01E0{n % 3 + 1}", n % 3 + 1, fid),
            )
    conn.close()
    atlas = scratch_client.get("/api/atlas").json()
    assert atlas["count"] == 2 and atlas["items"] == 6 and atlas["layout"] == "episodes"
    assert atlas["axes"]["x"] and len(atlas["episodes"]) == 6
    for p in atlas["points"]:
        eps = [e for e in atlas["episodes"] if e["series"] == p["key"]]
        assert p["x"] == pytest.approx(sum(e["x"] for e in eps) / 3, abs=1e-3)


def test_group_without_years_lists_an_empty_range(scratch_client, tmp_path):
    """Episodes have no year; the group list must still give a list (the web app reads .length)."""
    import sqlite3

    conn = sqlite3.connect(tmp_path / "data" / "chiaro.db")
    with conn:
        conn.execute("UPDATE films SET year = NULL")
    conn.close()
    groups = scratch_client.get("/api/groups").json()
    assert groups and all(g["years"] == [] for g in groups)


def _make_show(scratch_client, tmp_path, n=4):
    """Turn the first `n` demo films into a show: S01E01, S01E02, S02E01, S02E02, … in a franchise group."""
    import sqlite3

    ids = [p["id"] for p in scratch_client.get("/api/atlas").json()["points"]][:n]
    conn = sqlite3.connect(tmp_path / "data" / "chiaro.db")
    with conn:
        gid = conn.execute(
            "INSERT INTO groups (kind, name, source, created_at) VALUES ('franchise', 'Night Show', 'folder', '')"
        ).lastrowid
        for k, fid in enumerate(ids):
            season, ep = k // 2 + 1, k % 2 + 1
            conn.execute(
                "UPDATE films SET title = ?, season = ?, episode = ?, year = NULL, provenance = '{}' WHERE id = ?",
                (f"Night Show S{season:02d}E{ep:02d}", season, ep, fid),
            )
            conn.execute(
                "DELETE FROM group_members WHERE film_id = ? AND group_id IN"
                " (SELECT id FROM groups WHERE kind IN ('franchise', 'director'))",
                (fid,),
            )
            conn.execute(
                "INSERT INTO group_members (group_id, film_id, source) VALUES (?, ?, 'folder')", (gid, fid)
            )
    conn.close()
    return gid, ids


def test_seasons_summarize_each_season(scratch_client, tmp_path):
    gid, ids = _make_show(scratch_client, tmp_path)
    seasons = scratch_client.get(f"/api/groups/{gid}/seasons").json()
    assert [s["season"] for s in seasons] == [1, 2]
    s1 = seasons[0]
    assert s1["count"] == 2 and s1["film_ids"] == ids[:2] and s1["years"] == []
    assert s1["analyzed"] == len(s1["strips"]) == 2 and len(s1["palette"]) >= 1
    assert s1["metrics"]["brightness"] is not None
    cards = {c["id"]: c for c in scratch_client.get(f"/api/groups/{gid}").json()["films"]}
    values = sorted(cards[i]["metrics"]["brightness"] for i in ids[:2])
    assert s1["metrics"]["brightness"] == pytest.approx(sum(values) / 2, abs=0.02)  # median of two = mean
    assert scratch_client.get(f"/api/groups/{gid}").json()["films"][0]["season"] == 1
    listed = next(g for g in scratch_client.get("/api/groups").json() if g["id"] == gid)
    assert listed["series"] and listed["seasons"] == 2 and listed["external_id"] is None
    one = scratch_client.get(f"/api/groups/{gid}").json()
    assert one["series"] is True and one["external_id"] is None
    other = next(g for g in scratch_client.get("/api/groups").json() if not g["series"])
    assert other["seasons"] == 0
    assert scratch_client.get(f"/api/groups/{other['id']}").json()["series"] is False
    assert scratch_client.get(f"/api/groups/{other['id']}/seasons").status_code == 400
    assert scratch_client.get("/api/groups/9999/seasons").status_code == 404


def test_director_group_of_episodes_is_not_a_series(scratch_client, tmp_path):
    import sqlite3

    _gid, ids = _make_show(scratch_client, tmp_path)
    conn = sqlite3.connect(tmp_path / "data" / "chiaro.db")
    with conn:
        did = conn.execute(
            "INSERT INTO groups (kind, name, source, created_at) VALUES ('director', 'Ben Stiller', 'folder', '')"
        ).lastrowid
        for fid in ids:
            conn.execute(
                "INSERT INTO group_members (group_id, film_id, source) VALUES (?, ?, 'folder')", (did, fid)
            )
    conn.close()
    listed = next(g for g in scratch_client.get("/api/groups").json() if g["id"] == did)
    assert listed["series"] is False and listed["seasons"] == 0 and listed["episodes"] is True
    one = scratch_client.get(f"/api/groups/{did}").json()
    assert one["series"] is False and one["episodes"] is True
    assert scratch_client.get(f"/api/groups/{did}/seasons").status_code == 400
    assert scratch_client.get(f"/api/groups/{did}/evolution", params={"season": 1}).status_code == 400
    assert scratch_client.get(f"/api/groups/{did}/matches").status_code == 400


def test_evolution_can_be_limited_to_a_season(scratch_client, tmp_path):
    gid, ids = _make_show(scratch_client, tmp_path)
    full = scratch_client.get(f"/api/groups/{gid}/evolution").json()
    assert [f["id"] for f in full["films"]] == ids
    two = scratch_client.get(f"/api/groups/{gid}/evolution", params={"season": 2}).json()
    assert [f["id"] for f in two["films"]] == ids[2:]
    assert [(f["season"], f["episode"]) for f in two["films"]] == [(2, 1), (2, 2)]
    assert "episode_title" in two["films"][0]
    assert all(len(v) == 2 for v in two["series"].values())
    assert scratch_client.get(f"/api/groups/{gid}/evolution", params={"season": 9}).json()["films"] == []
    other = next(g for g in scratch_client.get("/api/groups").json() if not g["series"])
    assert scratch_client.get(f"/api/groups/{other['id']}/evolution", params={"season": 1}).status_code == 400


def test_series_match_endpoints(scratch_client, tmp_path, monkeypatch):
    from chiaro.catalog import online

    gid, ids = _make_show(scratch_client, tmp_path)
    cand = online.Candidate(
        "wikidata:Q42", "Night Show", None, 2020, ["Ann Auteur"], kind="series", sitelinks=9
    )
    monkeypatch.setattr(online, "search_series", lambda title, limit=6: [cand])
    monkeypatch.setattr(
        online,
        "series_episodes",
        lambda qid: {(1, 1): online.EpisodeInfo("Pilot", 2020, ["Bo Director"]), (2, 2): online.EpisodeInfo("Finale", 2021, [])},
    )  # fmt: skip
    r = scratch_client.get(f"/api/groups/{gid}/matches", params={"q": "night"}).json()
    assert r["query"] == "night" and r["candidates"][0]["id"] == "wikidata:Q42"
    assert scratch_client.get(f"/api/groups/{gid}/matches").json()["query"] == "Night Show"
    assert (
        scratch_client.put(f"/api/groups/{gid}/match", json={"candidate": {"id": "nope"}}).status_code == 400
    )

    put = scratch_client.put(f"/api/groups/{gid}/match", json={"candidate": r["candidates"][0]})
    assert put.status_code == 200 and put.json() == {"external_id": "wikidata:Q42", "episodes": 2}
    films = {f["id"]: f for f in scratch_client.get(f"/api/groups/{gid}").json()["films"]}
    assert films[ids[0]]["episode_title"] == "Pilot" and films[ids[0]]["year"] == 2020
    assert films[ids[0]]["directors"] == ["Bo Director"]
    assert films[ids[3]]["episode_title"] == "Finale" and films[ids[3]]["directors"] == ["Ann Auteur"]
    assert films[ids[1]]["episode_title"] is None and films[ids[1]]["directors"] == ["Ann Auteur"]
    detail = scratch_client.get(f"/api/films/{ids[0]}").json()
    assert detail["episode_title"] == "Pilot" and detail["season"] == 1 and detail["episode"] == 1
    listed = next(g for g in scratch_client.get("/api/groups").json() if g["id"] == gid)
    assert listed["external_id"] == "wikidata:Q42"
    assert "Ann Auteur" in {
        g["name"] for g in scratch_client.get("/api/groups", params={"kind": "director"}).json()
    }

    assert scratch_client.delete(f"/api/groups/{gid}/match").status_code == 204
    assert next(g for g in scratch_client.get("/api/groups").json() if g["id"] == gid)["external_id"] is None
    other = next(g for g in scratch_client.get("/api/groups").json() if not g["series"])
    assert scratch_client.get(f"/api/groups/{other['id']}/matches").status_code == 400
    assert scratch_client.put(f"/api/groups/{other['id']}/match", json={"candidate": {"id": "wikidata:Q1", "title": "x"}}).status_code == 400  # fmt: skip

    def down(qid):
        raise online.OnlineError("down")

    monkeypatch.setattr(online, "series_episodes", down)
    assert (
        scratch_client.put(f"/api/groups/{gid}/match", json={"candidate": r["candidates"][0]}).status_code
        == 502
    )


def test_trends_against_another_measure(scratch_client, tmp_path):
    """x = a measure keeps films without a year, and episodes carry their show."""
    gid, ids = _make_show(scratch_client, tmp_path)  # the first four films become episodes, year NULL
    by_year = scratch_client.get("/api/trends", params={"metric": "brightness"}).json()
    assert not {p["id"] for p in by_year["points"]} & set(ids) and by_year["decades"]
    body = scratch_client.get("/api/trends", params={"metric": "brightness", "x": "colorfulness"}).json()
    assert body["x"] == "colorfulness" and body["decades"] == [] and len(body["points"]) == 6
    xs = [p["x"] for p in body["points"]]
    assert xs == sorted(xs)
    eps = [p for p in body["points"] if p["id"] in ids]
    assert len(eps) == 4 and all(p["year"] is None and p["show"] == "Night Show" for p in eps)
    assert all(p["group_id"] == gid for p in eps)
    assert sorted((p["season"], p["episode"]) for p in eps) == [(1, 1), (1, 2), (2, 1), (2, 2)]
    films = [p for p in body["points"] if p["id"] not in ids]
    assert all(p["show"] is None and p["group_id"] is None and p["year"] for p in films)
    full = {
        p["id"]: scratch_client.get(f"/api/films/{p['id']}").json()["metrics_full"] for p in body["points"]
    }
    assert all(p["x"] == full[p["id"]]["colorfulness"]["value"] for p in body["points"])
    assert body["fit"]["n"] == 6


def test_trends_fit_is_absent_with_too_few_or_flat_points(scratch_client, tmp_path):
    import sqlite3

    conn = sqlite3.connect(tmp_path / "data" / "chiaro.db")
    with conn:
        conn.execute("UPDATE films SET year = 2000")
    conn.close()
    flat = scratch_client.get("/api/trends", params={"metric": "brightness"}).json()
    assert len(flat["points"]) == 6 and flat["fit"] is None  # every x is 2000: no spread
    conn = sqlite3.connect(tmp_path / "data" / "chiaro.db")
    with conn:
        conn.execute("UPDATE films SET year = NULL WHERE id NOT IN (SELECT id FROM films LIMIT 2)")
    conn.close()
    few = scratch_client.get("/api/trends", params={"metric": "brightness"}).json()
    assert len(few["points"]) == 2 and few["fit"] is None
