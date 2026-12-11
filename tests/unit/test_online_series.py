"""Series matching without the network: recorded Wikidata answers (tests/fixtures/wikidata)."""

import json
from pathlib import Path

import pytest

from chiaro.catalog import metadata, online

RECORDED = json.loads((Path(__file__).parent.parent / "fixtures" / "wikidata" / "series.json").read_text())


@pytest.fixture
def recorded(monkeypatch):
    def get(params, attempts=4):
        return RECORDED[json.dumps(params, sort_keys=True)]

    monkeypatch.setattr(online, "_get", get)


def _cand(qid, score, sitelinks):
    return online.Candidate(f"wikidata:{qid}", "Show", None, None, kind="series", score=score,
                            sitelinks=sitelinks)  # fmt: skip


def test_acceptance_rule_needs_exact_title_and_a_clear_lead():
    assert online.best_series([_cand("Q1", 75, 36), _cand("Q2", 15, 0)]).id == "wikidata:Q1"
    assert online.best_series([_cand("Q1", 75, 10)]).id == "wikidata:Q1"  # the only one
    assert online.best_series([_cand("Q1", 75, 30), _cand("Q2", 75, 20)]) is None  # same name, close
    assert online.best_series([_cand("Q1", 75, 30), _cand("Q2", 75, 10)]).id == "wikidata:Q1"  # 3x
    assert online.best_series([_cand("Q1", 40, 90)]) is None  # not the exact title
    # A better-known show whose title only contains the query does not block the exact one.
    assert online.best_series([_cand("Q1", 75, 34), _cand("Q2", 45, 67)]).id == "wikidata:Q1"
    assert online.best_series([]) is None


def test_search_series_finds_the_show(recorded):
    cands = online.search_series("Severance")
    show = online.best_series(cands)
    assert show.id == "wikidata:Q101096725" and show.sitelinks > 20
    assert show.directors == ["Ben Stiller", "Aoife McArdle"]
    knight = online.best_series(online.search_series("A Knight of the Seven Kingdoms"))
    assert knight.id == "wikidata:Q120277524" and knight.directors == ["Owen Harris", "Sarah Adina Smith"]


def test_series_episodes_follow_seasons_and_skip_other_shows(recorded):
    eps = online.series_episodes("Q101096725")
    assert sorted(eps) == [(1, n) for n in range(1, 10)] + [(2, n) for n in range(1, 11)]
    assert eps[(2, 1)].title == "Hello, Ms. Cobel" and eps[(2, 1)].year == 2025
    assert eps[(2, 1)].directors == ["Ben Stiller"]  # items of another show under season 2 are ignored
    assert eps[(2, 2)].directors != eps[(2, 1)].directors
    assert all(e.title and e.year for e in eps.values())


def test_series_episodes_search_fallback(monkeypatch):
    def claim(id_, ordinal=None):
        c = {"mainsnak": {"datavalue": {"value": {"id": id_}}}}
        if ordinal:
            c["qualifiers"] = {"P1545": [{"datavalue": {"value": ordinal}}]}
        return c

    entities = {
        "Q10": {"claims": {}},  # the show: no season items
        "Q20": {"claims": {"P179": [claim("Q10", "2")]}},  # the season item
        "Q31": {"labels": {"en": {"value": "Pilot"}}, "claims": {"P4908": [claim("Q20")], "P179": [claim("Q10", "1")],
                "P577": [{"mainsnak": {"datavalue": {"value": {"time": "+2030-01-02T00:00:00Z"}}}}]}},
        "Q32": {"labels": {"en": {"value": "Elsewhere"}}, "claims": {"P4908": [claim("Q20")], "P179": [claim("Q99", "2")]}},
    }  # fmt: skip

    def get(params, attempts=4):
        if params["action"] == "query":
            assert params["srsearch"] == "haswbstatement:P179=Q10"
            return {"query": {"search": [{"title": "Q31"}, {"title": "Q32"}]}}
        return {"entities": {q: entities[q] for q in params["ids"].split("|") if q in entities}}

    monkeypatch.setattr(online, "_get", get)
    eps = online.series_episodes("Q10")
    assert list(eps) == [(2, 1)] and eps[(2, 1)].title == "Pilot" and eps[(2, 1)].year == 2030


def _show(conn, n=3, name="Severance"):
    gid = metadata.ensure_group(conn, "franchise", name, "folder")
    ids = []
    for e in range(1, n + 1):
        fid = metadata.create_film(conn, f"{name} S01E0{e}", None, "filename")
        conn.execute("UPDATE films SET season = 1, episode = ? WHERE id = ?", (e, fid))
        conn.execute(
            "INSERT INTO group_members (group_id, film_id, source) VALUES (?, ?, 'folder')", (gid, fid)
        )
        ids.append(fid)
    return gid, ids


def test_apply_series_sets_titles_years_and_directors(recorded, conn):
    gid, ids = _show(conn)
    cand = online.best_series(online.search_series("Severance"))
    found = online.apply_series(conn, gid, cand, online.series_episodes("Q101096725"))
    assert found == 3
    assert conn.execute("SELECT external_id FROM groups WHERE id = ?", (gid,)).fetchone()[0] == cand.id
    row = conn.execute(
        "SELECT title, episode_title, year, provenance FROM films WHERE id = ?", (ids[0],)
    ).fetchone()
    assert row["title"] == "Severance S01E01"  # the "Show S01E02" form is kept
    assert row["episode_title"] and row["year"] == 2022
    assert json.loads(row["provenance"])["episode_title"] == "online"
    assert all(metadata.directors(conn, f) for f in ids)


def test_apply_series_falls_back_to_show_directors_and_respects_the_owner(conn):
    gid, ids = _show(conn, 2)
    conn.execute(
        "UPDATE films SET year = 1999, provenance = ? WHERE id = ?", (json.dumps({"year": "user"}), ids[0])
    )
    cand = online.Candidate("wikidata:Q1", "Severance", None, None, directors=["Show Runner"], kind="series")
    eps = {
        (1, 1): online.EpisodeInfo("One", 2022, []),
        (1, 2): online.EpisodeInfo("Two", 2023, ["Guest Director"]),
    }
    assert online.apply_series(conn, gid, cand, eps) == 2
    assert metadata.directors(conn, ids[0]) == ["Show Runner"]  # no episode director: the show's
    assert metadata.directors(conn, ids[1]) == ["Guest Director"]
    years = [r[0] for r in conn.execute("SELECT year FROM films ORDER BY id")]
    assert years == [1999, 2023]  # the owner's year stays

    online.unmatch_series(conn, gid)
    assert conn.execute("SELECT external_id FROM groups WHERE id = ?", (gid,)).fetchone()[0] is None


def test_series_groups_lists_only_unmatched_shows(conn):
    gid, _ = _show(conn, 2)
    metadata.ensure_group(conn, "franchise", "Movie saga", "folder")
    assert [g["id"] for g in online.series_groups(conn)] == [gid]
    conn.execute("UPDATE groups SET external_id = '' WHERE id = ?", (gid,))
    assert online.series_groups(conn) == [] and [g["id"] for g in online.series_groups(conn, retry=True)] == [
        gid
    ]


def test_match_all_matches_shows_and_marks_unsure_ones(conn, data_dir, monkeypatch):
    from chiaro import db

    _, ids = _show(conn, 2)
    _show(conn, 1, "Unknown Show")
    sure = online.Candidate(
        "wikidata:Q7", "Severance", None, None, ["Dir"], kind="series", score=75, sitelinks=30
    )
    monkeypatch.setattr(online, "search_series", lambda t, limit=6: [sure] if t == "Severance" else [])
    monkeypatch.setattr(online, "series_episodes", lambda q: {(1, 1): online.EpisodeInfo("Pilot", 2022, [])})
    monkeypatch.setattr(online.time, "sleep", lambda s: None)
    assert online.match_all(lambda: db.connect(data_dir, migrate=False))
    while online.progress()["running"]:
        pass
    p = online.progress()
    assert (p["total"], p["done"], p["matched"], p["unsure"], p["error"]) == (2, 2, 1, 1, None)
    ext = {r["name"]: r["external_id"] for r in conn.execute("SELECT name, external_id FROM groups")}
    assert ext["Severance"] == "wikidata:Q7" and ext["Unknown Show"] == ""
    assert conn.execute("SELECT episode_title FROM films WHERE id = ?", (ids[0],)).fetchone()[0] == "Pilot"


def _fake_fetch(books):
    calls = []

    def fetch(qid):
        calls.append(qid)
        return {k: online.EpisodeInfo(f"E{k}") for k in books[qid]}

    fetch.calls = calls
    return fetch


def test_close_call_is_settled_by_episode_coverage():
    us, uk = _cand("Q1", 75, 30), _cand("Q2", 75, 20)
    local = {(1, e) for e in range(1, 7)} | {(2, 1)}  # 7 local episodes
    fetch = _fake_fetch({"Q1": [(1, e) for e in range(1, 7)] + [(2, 1)], "Q2": [(1, 1), (1, 2), (1, 3)]})
    cand, eps = online.pick_by_episodes([us, uk], local, fetch)
    assert cand.id == "wikidata:Q1" and (2, 1) in eps
    assert sorted(fetch.calls) == ["Q1", "Q2"]  # each fetched once, the winner's episodes are returned
    # resolve_series reaches it when best_series is unsure, and does not fetch twice when it is sure
    assert online.resolve_series([us, uk], local, fetch)[0].id == "wikidata:Q1"
    sure = _fake_fetch({"Q1": [(1, 1)]})
    assert (
        online.resolve_series([_cand("Q1", 75, 90), _cand("Q2", 75, 10)], local, sure)[0].id == "wikidata:Q1"
    )
    assert sure.calls == ["Q1"]


def test_episode_coverage_stays_unsure_on_ties_low_coverage_or_no_competition():
    a, b = _cand("Q1", 75, 30), _cand("Q2", 75, 20)
    local = {(1, e) for e in range(1, 6)}
    both = _fake_fetch({"Q1": list(local), "Q2": list(local)})
    assert online.pick_by_episodes([a, b], local, both) is None  # tie
    thin = _fake_fetch({"Q1": [(1, 1), (1, 2), (1, 3)], "Q2": [(1, 1)]})
    assert online.pick_by_episodes([a, b], local, thin) is None  # 3 of 5 is under 80%
    four = _fake_fetch({"Q1": [(1, e) for e in range(1, 5)], "Q2": []})
    assert online.pick_by_episodes([a, b], local, four) is not None  # 4 of 5 is exactly 80%
    nofetch = _fake_fetch({})
    assert online.pick_by_episodes([a], local, nofetch) is None  # one candidate: nothing to settle
    five = [_cand(f"Q{n}", 75, 10) for n in range(5)]
    assert online.pick_by_episodes(five, local, nofetch) is None  # too many to try
    assert online.pick_by_episodes([a, b], set(), nofetch) is None and nofetch.calls == []
    # shows whose title only contains the query do not count as rivals
    assert online.pick_by_episodes([a, _cand("Q3", 45, 99)], local, nofetch) is None


def test_local_episode_keys(conn):
    gid, _ids = _show(conn, 3)
    assert online.local_episode_keys(conn, gid) == {(1, 1), (1, 2), (1, 3)}
