import numpy as np

from chiaro.insights import evolution
from chiaro.insights.evolution import Member


def _m(fid, title, directors, brightness, warmth, hist=None):
    values = {"brightness": brightness, "warmth": warmth, "contrast": 18, "saturation": 6}
    return Member(fid, title, None, directors, values, hist, None)


SAGA = [
    _m(1, "Part One", ["Ada Lane"], 52, 3.0),
    _m(2, "Part Two", ["Ada Lane"], 50, 2.6),
    _m(3, "Part Three", ["Ben Ortiz"], 31, -1.5),
    _m(4, "Part Four", ["Ben Ortiz"], 29, -1.8),
]


def test_shift_is_found_where_the_look_changes():
    shifts = evolution.shifts(SAGA)
    # Every reported shift sits at the director change; brightness is among them.
    assert {(s["from_id"], s["to_id"]) for s in shifts} == {(2, 3)}
    bright = next(s for s in shifts if s["metric"] == "brightness")
    assert bright["delta"] == -19
    assert "darker" in bright["text"] and "50.0 → 31.0" in bright["text"]
    assert shifts == sorted(shifts, key=lambda s: -abs(s["scaled"]))
    # Small film-to-film wobble is not reported.
    assert not any(s["from_id"] == 1 and s["metric"] == "brightness" for s in shifts)


def test_eras_compare_each_director_with_the_rest():
    eras = evolution.eras(SAGA)
    by = {tuple(e["directors"]): e for e in eras}
    ortiz = by[("Ben Ortiz",)]
    assert ortiz["film_ids"] == [3, 4]
    assert {"brightness", "warmth"} <= {t["metric"] for t in ortiz["traits"]}
    assert "darker" in ortiz["summary"]


def test_no_eras_with_a_single_director():
    assert evolution.eras(SAGA[:2]) == []


def test_palette_shift_is_reported():
    a, b = np.zeros(200), np.zeros(200)
    a[100], b[40] = 1.0, 1.0
    shifts = evolution.shifts([_m(1, "A", [], 40, 0, a), _m(2, "B", [], 40, 0, b)])
    assert shifts[0]["metric"] == "palette"


def test_typical_look_ranges():
    look = evolution.typical_look(SAGA)
    assert look["values"]["brightness"] == {"mean": 40.5, "min": 29, "max": 52}
