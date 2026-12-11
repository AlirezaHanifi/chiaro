"""Wikidata matching without the network: canned API answers (catalog/online.py)."""

import pytest

from chiaro.catalog import online
from chiaro.library.naming import normalize


def _entity(label, year, types=("Q11424",), directors=(), aliases=(), original=None, desc="film"):
    claims = {
        "P31": [{"mainsnak": {"datavalue": {"value": {"id": t}}}} for t in types],
        "P577": [{"mainsnak": {"datavalue": {"value": {"time": f"+{year}-05-01T00:00:00Z"}}}}]
        if year
        else [],
        "P57": [{"mainsnak": {"datavalue": {"value": {"id": d}}}} for d in directors],
    }
    if original:
        claims["P1476"] = [{"mainsnak": {"datavalue": {"value": {"text": original}}}}]
    return {
        "labels": {"en": {"value": label}},
        "aliases": {"en": [{"value": a} for a in aliases]},
        "descriptions": {"en": {"value": desc}},
        "claims": claims,
    }


ENTITIES = {
    "Q1": _entity("Heat", 1995, directors=["Q9"]),
    "Q2": _entity("Heat", 1996),
    "Q3": _entity("Heat", None, types=("Q7889",), desc="2006 video game"),
    "Q4": _entity("Amélie", 2001, original="Le Fabuleux Destin d'Amélie Poulain", directors=["Q8"]),
    "Q5": _entity("Bugonia", 2025, directors=["Q8"]),
    "Q6": _entity("Bugonia", 2025, desc="2025 film score"),  # a soundtrack typed as a film
    "Q10": _entity("Twins", 1988, directors=["Q9"]),
    "Q11": _entity("Twins", 1988, directors=["Q8"]),
    "Q8": {"labels": {"en": {"value": "Jean-Pierre Jeunet"}}},
    "Q9": {"labels": {"en": {"value": "Michael Mann"}}},
}


@pytest.fixture
def fake_api(monkeypatch):
    calls = []

    def get(params, attempts=4):
        calls.append(params)
        if params["action"] == "query":
            word = normalize(params["srsearch"].split(" haswbstatement")[0])
            hits = [
                q
                for q, e in ENTITIES.items()
                if "claims" in e and word in normalize(e["labels"]["en"]["value"])
            ]
            return {"query": {"search": [{"title": q} for q in hits]}}
        if params["action"] == "wbsearchentities":
            return {"search": []}
        return {"entities": {q: ENTITIES[q] for q in params["ids"].split("|")}}

    monkeypatch.setattr(online, "_get", get)
    return calls


def test_search_ranks_exact_title_and_year_and_skips_non_films(fake_api):
    cands = online.search("Heat", 1995)
    assert [(c.id, c.year) for c in cands] == [("wikidata:Q1", 1995), ("wikidata:Q2", 1996)]
    assert cands[0].directors == ["Michael Mann"]
    assert online.best(cands).id == "wikidata:Q1"  # the only exact title + exact year


def test_accents_original_title_and_unsure_cases(fake_api):
    amelie = online.best(online.search("Amelie", 2001))
    assert amelie.title == "Amélie" and amelie.original_title.startswith("Le Fabuleux")
    assert online.best(online.search("Heat", None)) is None  # two films, no year: ask the owner
    assert online.best(online.search("Heat", 1990)) is None  # wrong year


def test_apply_respects_nfo_and_owner_values(fake_api, conn):
    from chiaro.catalog import metadata

    fid = metadata.create_film(conn, "heat", 1995, "filename")
    online.apply(conn, fid, online.best(online.search("Heat", 1995)))
    row = conn.execute("SELECT title, year, external_id FROM films WHERE id = ?", (fid,)).fetchone()
    assert (row["title"], row["external_id"]) == ("Heat", "wikidata:Q1")
    assert metadata.directors(conn, fid) == ["Michael Mann"]
    metadata.apply(conn, fid, {"title": "Heat (Director's Cut)"}, "user")
    online.apply(conn, fid, online.best(online.search("Heat", 1995)))
    assert (
        conn.execute("SELECT title FROM films WHERE id = ?", (fid,)).fetchone()[0] == "Heat (Director's Cut)"
    )
    online.unmatch(conn, fid)
    assert conn.execute("SELECT external_id FROM films WHERE id = ?", (fid,)).fetchone()[0] is None


def test_match_routes(fake_api, scratch_client):
    c = scratch_client
    fid = next(f["id"] for f in c.get("/api/films").json()["films"] if f["title"] == "Quiet Rooms")  # no NFO
    body = c.get(f"/api/films/{fid}/matches", params={"q": "Heat", "year": 1995}).json()
    assert body["candidates"][0]["url"].endswith("/Q1")
    assert c.put(f"/api/films/{fid}/match", json={"candidate": body["candidates"][0]}).status_code == 200
    film = c.get(f"/api/films/{fid}").json()
    assert film["title"] == "Heat" and film["external"]["id"] == "wikidata:Q1"
    assert c.put(f"/api/films/{fid}/match", json={"candidate": {"id": "x"}}).status_code == 400
    assert c.delete(f"/api/films/{fid}/match").status_code == 204
    assert c.get(f"/api/films/{fid}").json()["external"] is None
    assert c.get("/api/settings").json()["match_online"] is False


def test_a_film_with_a_director_beats_a_same_titled_record(fake_api):
    assert online.best(online.search("Bugonia", 2025)).id == "wikidata:Q5"
    assert online.best(online.search("Twins", 1988)) is None  # two real films: ask the owner
