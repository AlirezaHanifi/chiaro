"""SC-007 ground truth: known colors, letterbox bars and credits on a synthetic film."""

import json

import numpy as np
import pytest
from conftest import TEST_SETTINGS

from chiaro.analysis import pipeline
from chiaro.catalog import libraries
from chiaro.color import oklab
from chiaro.library import scanner


@pytest.fixture
def analyzed_known(known_film, data_dir, conn):
    path, film = known_film
    libraries.add(conn, path.parent.parent)
    scanner.scan(conn, TEST_SETTINGS)
    media_id = conn.execute("SELECT id FROM media_files").fetchone()[0]
    analysis_id = pipeline.run(data_dir, media_id, "survey")
    row = conn.execute("SELECT * FROM analyses WHERE id = ?", (analysis_id,)).fetchone()
    values = {
        r["metric"]: r["value"]
        for r in conn.execute("SELECT * FROM measurements WHERE analysis_id = ?", (analysis_id,))
    }
    return film, row, values


def test_bars_are_detected_and_excluded(analyzed_known):
    film, row, values = analyzed_known
    crop = json.loads(row["crop"])
    full_h = film.height + 2 * film.bars
    # Crop removes the bars (within 2% of frame height) and keeps the full width.
    assert abs(crop["y"] - film.bars) <= 0.02 * full_h + 2
    assert abs(crop["h"] - film.height) <= 0.02 * full_h + 4
    assert crop["w"] == film.width
    assert "letterboxed" in json.loads(row["flags"])
    assert values["shadows"] < 1.0  # bars would add ~20% shadow if they were measured


def test_credits_are_excluded(analyzed_known):
    film, row, _ = analyzed_known
    excluded = json.loads(row["excluded"])
    credits_true = sum(s.seconds for s in film.shots)
    assert excluded["credits_start"] == pytest.approx(credits_true, abs=2.5)


def test_measured_color_matches_ground_truth(analyzed_known):
    film, row, values = analyzed_known
    expected = film.expected_lab()
    assert values["brightness"] / 100 == pytest.approx(expected[0], abs=0.02)
    summary = json.loads(row["summary_json"])
    # Each shot's color appears in the palette within ΔE(OKLab) 0.03, at about a third of the picture.
    palette = np.array([p["lab"] for p in summary["palette"]])
    for shot in film.shots:
        truth = oklab.srgb8_to_oklab(
            np.array([[int(shot.color[i : i + 2], 16) for i in (1, 3, 5)]], np.uint8)
        )[0]
        de = np.linalg.norm(palette - truth, axis=1)
        assert de.min() < 0.03, (shot.color, de.min())
    assert sorted(p["share"] for p in summary["palette"])[-3:] == pytest.approx([1 / 3] * 3, abs=0.05)


def test_artifacts_and_stills_are_written(analyzed_known, data_dir):
    _, row, _ = analyzed_known
    art = data_dir / row["artifact_dir"]
    assert (art / "samples.npz").exists() and (art / "series.npz").exists()
    fp = art.parent.name
    stills = json.loads((data_dir / "stills" / fp / "stills.json").read_text())
    assert 3 <= len(stills) <= 12
    assert (data_dir / "stills" / fp / "sprite.jpg").exists()


def test_reanalysis_is_idempotent(analyzed_known, data_dir, conn):
    _, row, values = analyzed_known
    again = pipeline.run(data_dir, row["media_id"], "survey")
    n = conn.execute(
        "SELECT COUNT(*) FROM analyses WHERE media_id = ? AND tier = 'survey'", (row["media_id"],)
    )
    assert n.fetchone()[0] == 1
    v2 = {
        r["metric"]: r["value"]
        for r in conn.execute("SELECT * FROM measurements WHERE analysis_id = ?", (again,))
    }
    assert v2 == values


def test_older_version_results_are_removed(analyzed_known, data_dir):
    _, row, _ = analyzed_known
    root = (data_dir / row["artifact_dir"]).parent
    stale = root / "survey-v0"
    stale.mkdir()
    (stale / "series.npz").write_bytes(b"old")
    pipeline.prune_stale_artifacts(data_dir, root.name)
    assert not stale.exists()
    assert (data_dir / row["artifact_dir"]).exists()
