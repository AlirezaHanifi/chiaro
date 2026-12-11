import shutil

import demo
from conftest import TEST_SETTINGS

from chiaro.catalog import libraries
from chiaro.jobs import planner
from chiaro.library import scanner


def _films(conn):
    return {r["title"]: r for r in conn.execute("SELECT * FROM films")}


def test_scan_discovers_films_ignores_decoys_and_infers_groups(tmp_path, conn):
    root = tmp_path / "lib"
    demo.build(root, seconds=4)
    libraries.add(conn, root)
    report = scanner.scan(conn, TEST_SETTINGS)
    films = _films(conn)
    assert set(films) == {t for t, *_ in demo.SAGA} | {"Harbor Lights", "Quiet Rooms"}
    assert report.films == 6
    reasons = {r["ignored_reason"] for r in conn.execute("SELECT ignored_reason FROM media_files")}
    assert {"sample", "extras", "short"} <= reasons
    assert films["Quiet Rooms"]["year"] == 1998  # from the scene-style filename
    # Folder franchise and NFO directors.
    groups = {
        (r["kind"], r["name"]): r["n"]
        for r in conn.execute(
            "SELECT g.kind, g.name, COUNT(*) AS n FROM groups g JOIN group_members m ON m.group_id = g.id GROUP BY g.id"
        )
    }
    assert groups[("franchise", "Demo Saga")] == 4
    assert groups[("director", "Ada Lane")] == 2
    assert groups[("director", "Ben Ortiz")] == 2
    assert ("franchise", "Harbor Lights") not in groups


def test_rescan_is_incremental_and_tracks_moves_and_missing(tmp_path, conn):
    root = tmp_path / "lib"
    paths = demo.build(root, seconds=4)
    libraries.add(conn, root)
    scanner.scan(conn, TEST_SETTINGS)
    assert planner.plan(conn, TEST_SETTINGS) == 6
    before = {r["fingerprint"]: r["id"] for r in conn.execute("SELECT id, fingerprint FROM media_files")}

    # Unchanged library: nothing new, nothing queued.
    again = scanner.scan(conn, TEST_SETTINGS)
    assert (again.added, again.changed, again.moved, again.missing) == (0, 0, 0, 0)
    assert planner.plan(conn, TEST_SETTINGS) == 0

    # Rename a file and its folder: same media row (fingerprint identity), same film.
    old = paths["Harbor Lights"]
    new_dir = root / "Renamed Folder"
    shutil.move(str(old.parent), str(new_dir))
    moved = scanner.scan(conn, TEST_SETTINGS)
    assert moved.moved >= 1
    after = {r["fingerprint"]: r["id"] for r in conn.execute("SELECT id, fingerprint FROM media_files")}
    assert after == before
    assert "Harbor Lights" in _films(conn)  # NFO title still wins over the new folder name

    # Delete a film: marked offline, catalog entry kept.
    paths["Quiet Rooms"].unlink()
    gone = scanner.scan(conn, TEST_SETTINGS)
    assert gone.missing == 1
    row = conn.execute(
        "SELECT m.present FROM media_files m JOIN films f ON f.id = m.film_id WHERE f.title = 'Quiet Rooms'"
    ).fetchone()
    assert row["present"] == 0


def test_user_edits_survive_rescans(tmp_path, conn):
    from chiaro.catalog import metadata

    root = tmp_path / "lib"
    demo.build(root, seconds=4)
    libraries.add(conn, root)
    scanner.scan(conn, TEST_SETTINGS)
    fid = _films(conn)["Quiet Rooms"]["id"]
    metadata.apply(conn, fid, {"title": "Quiet Rooms (Director's Cut)", "year": 1999}, "user")
    metadata.set_memberships(conn, fid, "director", ["Dana Moss"], "user")
    scanner.scan(conn, TEST_SETTINGS)
    row = conn.execute("SELECT * FROM films WHERE id = ?", (fid,)).fetchone()
    assert (row["title"], row["year"]) == ("Quiet Rooms (Director's Cut)", 1999)
    assert metadata.directors(conn, fid) == ["Dana Moss"]


def test_library_validation(tmp_path, conn):
    import pytest

    with pytest.raises(libraries.LibraryError):
        libraries.add(conn, tmp_path / "missing")
    (tmp_path / "a" / "b").mkdir(parents=True)
    first = libraries.add(conn, tmp_path / "a")
    nested = libraries.add(conn, tmp_path / "a" / "b")  # already watched by the folder above
    assert (
        not nested.created and nested.id == first.id and nested.covered_by == str((tmp_path / "a").resolve())
    )
    (tmp_path / "a" / "notes.txt").write_text("x")
    with pytest.raises(libraries.LibraryError):
        libraries.add(conn, tmp_path / "a" / "notes.txt")  # not a video


def _clip(path, color="#806040", seconds=3.0):
    from synth import Shot, SynthFilm, make

    return make(path, SynthFilm([Shot(color, seconds)]))


def test_episodes_are_kept_and_grouped_by_show(tmp_path, conn):
    show = tmp_path / "TV" / "Knights of Old"
    for e in (1, 2, 3):
        _clip(show / f"Knights.of.Old.S01E0{e}.1080p.WEBRip.mkv", seconds=2)  # far below the length rule
    _clip(show / "Random.Clip.1080p.mkv", seconds=2)  # not an episode: still screened out
    libraries.add(conn, show)
    scanner.scan(conn, TEST_SETTINGS)
    films = _films(conn)
    assert set(films) == {"Knights of Old S01E01", "Knights of Old S01E02", "Knights of Old S01E03"}
    assert films["Knights of Old S01E02"]["season"] == 1 and films["Knights of Old S01E02"]["episode"] == 2
    members = conn.execute(
        "SELECT COUNT(*) FROM group_members gm JOIN groups g ON g.id = gm.group_id WHERE g.name = 'Knights of Old'"
    ).fetchone()[0]
    assert members == 3


def test_rules_are_reapplied_to_files_already_seen(tmp_path, conn):
    from dataclasses import replace

    root = tmp_path / "lib"
    _clip(root / "Short Film (2020).mkv", seconds=2)
    libraries.add(conn, root)
    scanner.scan(conn, TEST_SETTINGS)
    assert not _films(conn)
    scanner.scan(conn, replace(TEST_SETTINGS, min_duration_s=0))  # unchanged file, new rule
    assert set(_films(conn)) == {"Short Film"}


def test_single_files_sources_survive_removal_and_moves(tmp_path, conn):
    downloads = tmp_path / "Downloads"
    film = _clip(downloads / "Tiny.Film.2019.1080p.mkv", seconds=2)
    _clip(downloads / "Other.Thing.2018.mkv", seconds=2)
    res = libraries.add(conn, film)
    assert res.created and conn.execute("SELECT kind FROM libraries").fetchone()[0] == "file"
    scanner.scan(conn, TEST_SETTINGS)
    films = _films(conn)
    assert set(films) == {"Tiny Film"} and films["Tiny Film"]["year"] == 2019  # no "Downloads" title
    fid = films["Tiny Film"]["id"]

    # Removing the source keeps the film (offline); adding the moved file brings it back as itself.
    assert libraries.remove(conn, res.id)
    assert conn.execute("SELECT present FROM media_files").fetchone()[0] == 0
    assert set(_films(conn)) == {"Tiny Film"}
    moved = tmp_path / "Elsewhere" / "Tiny Film (2019)" / "tiny.mkv"
    moved.parent.mkdir(parents=True)
    shutil.move(film, moved)
    again = libraries.add(conn, moved.parent.parent)
    scanner.scan(conn, TEST_SETTINGS)
    row = conn.execute("SELECT film_id, path, present FROM media_files WHERE film_id = ?", (fid,)).fetchone()
    assert row["present"] == 1 and row["path"] == str(moved.resolve())
    assert again.created and len(libraries.listing(conn)) == 1

    # A folder added above a file source absorbs it; forgetting deletes.
    libraries.add(conn, downloads / "Other.Thing.2018.mkv")
    top = libraries.add(conn, tmp_path)
    assert [s["path"] for s in libraries.listing(conn)] == [str(tmp_path.resolve())]
    scanner.scan(conn, TEST_SETTINGS)
    assert libraries.remove(conn, top.id, forget=True)
    assert not _films(conn)
