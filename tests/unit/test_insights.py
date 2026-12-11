import numpy as np
import pytest

from chiaro.analysis.metrics import DESCRIPTOR_METRICS
from chiaro.insights import atlas, similarity
from chiaro.insights.collection import Collection


def _hist(cells: dict[int, float]) -> np.ndarray:
    h = np.zeros(200, np.float32)
    for k, v in cells.items():
        h[k] = v
    return h / h.sum()


def _values(**kw) -> np.ndarray:
    base = {
        "brightness": 40,
        "contrast": 18,
        "dynamic_range": 55,
        "shadows": 30,
        "highlights": 6,
        "colorfulness": 25,
        "saturation": 6,
        "warmth": 1,
        "tint": 0.5,
        "teal_orange": 40,
    }
    base.update(kw)
    return np.array([base[k] for k in DESCRIPTOR_METRICS], np.float32)


def _collection(rows) -> Collection:
    ids, hists, vals = zip(*rows, strict=True)
    n = len(ids)
    return Collection(
        key=("t", n),
        film_ids=np.array(ids),
        hist=np.stack(hists),
        cell_lab=np.zeros((n, 200, 3), np.float32),
        arc=np.tile(np.linspace(30, 40, 12, dtype=np.float32), (n, 1)),
        values=np.stack(vals),
    )


WARM = _hist({100: 0.5, 103: 0.3, 125: 0.2})
WARM2 = _hist({100: 0.45, 103: 0.35, 125: 0.2})
COOL = _hist({40: 0.6, 57: 0.3, 25: 0.1})


def test_identical_more_similar_than_similar_more_than_different():
    c = _collection(
        [
            (1, WARM, _values()),
            (2, WARM, _values()),
            (3, WARM2, _values(brightness=43)),
            (4, COOL, _values(brightness=18, warmth=-4)),
        ]
    )
    sim = similarity.pairwise(c, [1, 2, 3, 4])
    assert sim[0][1] == 100.0
    assert sim[0][1] > sim[0][2] > sim[0][3]
    assert similarity.similar(c, 1, 3)[0][0] == 2


def test_similarity_is_stable_when_films_are_added():
    a = _collection([(1, WARM, _values()), (2, WARM2, _values(brightness=45))])
    b = _collection(
        [
            (1, WARM, _values()),
            (2, WARM2, _values(brightness=45)),
            (3, COOL, _values(brightness=10)),
            (4, COOL, _values(warmth=-6)),
        ]
    )
    assert similarity.pairwise(a, [1, 2]) == similarity.pairwise(b, [1, 2])


def test_explain_names_the_biggest_difference():
    c = _collection([(1, WARM, _values()), (2, WARM, _values(brightness=20))])
    assert similarity.explain(c, 1, 2)[0]["metric"] == "brightness"
    assert similarity.explain(c, 1, 2)[0]["delta"] == -20


def test_mds_separates_two_families_and_is_deterministic():
    rows = [
        (
            i,
            WARM if i < 5 else COOL,
            _values(brightness=45 + i) if i < 5 else _values(brightness=15 + i, warmth=-5),
        )
        for i in range(10)
    ]
    c = _collection(rows)
    xy = atlas.layout(c)
    warm_x, cool_x = xy[:5, 0], xy[5:, 0]
    assert warm_x.max() < cool_x.min() or cool_x.max() < warm_x.min()
    c2 = _collection(rows)
    np.testing.assert_allclose(atlas.layout(c2), xy)


def _show_rows():
    # Four episodes of one show (ids 10-13, two palettes), plus four films.
    eps = [(10 + i, WARM if i < 2 else COOL, _values(brightness=40 + 10 * i)) for i in range(4)]
    films = [(i, WARM, _values(brightness=45 + i)) for i in range(2)] + [
        (i, COOL, _values(brightness=15 + i, warmth=-5)) for i in range(2, 4)
    ]
    return eps + films


def test_series_is_one_title_with_the_mean_of_its_episodes():
    c = _collection(_show_rows())
    series_of = {10: "The Show", 11: "The Show", 12: "the show", 13: "The Show"}
    tm = atlas.build_titles(c, series_of)
    assert len(tm) == 5 and tm.kinds.count("series") == 1
    s = tm.kinds.index("series")
    assert tm.labels[s] == "The Show" and tm.members[s] == [0, 1, 2, 3]
    expected = similarity.descriptors(c.hist[:4].mean(0), c.values[:4].mean(0), c.arc[:4].mean(0))
    np.testing.assert_allclose(tm.desc[s], expected, atol=1e-6)
    # Real distances: the map's distance to a film is the distance between the averaged descriptors.
    f = tm.keys.index("f0")
    assert tm.dist[s, f] == pytest.approx(float(np.linalg.norm(tm.desc[s] - tm.desc[f])), rel=1e-5)
    assert np.abs(tm.xy).max() == pytest.approx(1.0)


def test_two_shows_are_laid_out_by_their_episodes():
    rows = [(10 + i, WARM, _values(brightness=20 + 10 * i)) for i in range(4)] + [
        (20 + i, COOL, _values(brightness=15 + i, warmth=-5)) for i in range(4)
    ]
    c = _collection(rows)
    tm = atlas.build_titles(c, {r[0]: "A" if r[0] < 20 else "B" for r in rows})
    assert len(tm) == 2 and tm.layout == "episodes" and tm.item_xy is not None
    np.testing.assert_allclose(tm.xy[0], tm.item_xy[:4].mean(axis=0))
    np.testing.assert_allclose(tm.xy[1], tm.item_xy[4:].mean(axis=0))
    assert np.abs(tm.item_xy).max() == pytest.approx(1.0)
    assert tm.axis_hints()["x"]  # the axes are explained from the episodes
    # With enough titles the layout is over titles.
    assert atlas.build_titles(c, {}).layout == "titles"
    # Fewer than four items in all: nothing to lay out by episodes, and the hints are empty lists.
    few = atlas.build_titles(_collection(rows[:2]), {10: "A", 11: "A"})
    assert few.layout == "titles" and few.axis_hints() == {"x": [], "y": []}


def test_three_shows_are_laid_out_by_their_episodes():
    rows = [
        (10 + 10 * s + i, WARM if s else COOL, _values(brightness=20 + 7 * s + i))
        for s in range(3)
        for i in range(3)
    ]
    c = _collection(rows)
    tm = atlas.build_titles(c, {r[0]: "ABC"[(r[0] - 10) // 10] for r in rows})
    assert len(tm) == 3 and tm.layout == "episodes"
    assert set(tm.axis_hints()) == {"x", "y"}


def test_without_episodes_titles_match_the_film_layout():
    c = _collection(_show_rows())
    tm = atlas.build_titles(c, {})
    assert tm.kinds == ["film"] * 8
    np.testing.assert_allclose(tm.xy, atlas.layout(c), atol=1e-6)


def test_projecting_a_title_onto_the_map_lands_on_it():
    c = _collection(_show_rows())
    tm = atlas.build_titles(c, {10: "S", 11: "S"})
    np.testing.assert_allclose(tm.project(tm.desc), tm.xy, atol=1e-4)
    near = tm.nearest(tm.keys.index("f0"), 3)
    assert len(near) == 3 and all(j != tm.keys.index("f0") for j, _ in near)


def test_distinctiveness_singles_out_the_outlier():
    rows = [(i, WARM, _values(brightness=40 + i)) for i in range(6)] + [
        (99, COOL, _values(brightness=10, warmth=-6))
    ]
    c = _collection(rows)
    d = similarity.distinctiveness(c)
    assert int(c.film_ids[int(np.argmax(d))]) == 99


def test_distinctiveness_is_not_saturated_by_far_films():
    # Two near-identical pairs far from each other: each film has a twin, so none scores ~100,
    # and the scores spread out instead of all collapsing to the maximum.
    rows = [
        (1, WARM, _values(brightness=70)),
        (2, WARM, _values(brightness=71)),
        (3, COOL, _values(brightness=10, warmth=-6)),
        (4, COOL, _values(brightness=11, warmth=-6)),
    ]
    d = similarity.distinctiveness(_collection(rows))
    assert np.all(d < 80) and np.all(d >= 0)


def test_decade_summary():
    out = atlas.decade_summary([1971, 1975, 1988, None], [10.0, 20.0, 30.0, 5.0])
    assert out == [
        {"decade": 1970, "n": 2, "median": 15.0, "p25": 12.5, "p75": 17.5},
        {"decade": 1980, "n": 1, "median": 30.0, "p25": 30.0, "p75": 30.0},
    ]
