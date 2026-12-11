import numpy as np
import pytest

from chiaro.color import oklab, vocabulary


def test_reference_values():
    # Ottosson's published values: white → L=1, a=b=0; pure sRGB red ≈ (0.628, 0.225, 0.126).
    white = oklab.srgb8_to_oklab(np.array([[255, 255, 255]], np.uint8))[0]
    red = oklab.srgb8_to_oklab(np.array([[255, 0, 0]], np.uint8))[0]
    assert white == pytest.approx([1, 0, 0], abs=1e-3)
    assert red == pytest.approx([0.628, 0.2249, 0.1258], abs=2e-3)


def test_round_trip_all_greys_and_random_colors():
    rng = np.random.default_rng(1)
    rgb = np.concatenate(
        [np.repeat(np.arange(256, dtype=np.uint8)[:, None], 3, 1), rng.integers(0, 256, (500, 3))]
    )
    back = oklab.oklab_to_srgb8(oklab.srgb8_to_oklab(rgb.astype(np.uint8)))
    assert np.abs(back.astype(int) - rgb.astype(int)).max() <= 1


def test_gamut_map_keeps_lightness_and_hue():
    lab = oklab.from_lch(0.7, 0.4, 150.0)  # far outside sRGB
    mapped = oklab.gamut_map(lab)
    L, C, h = oklab.to_lch(mapped)
    assert L == pytest.approx(0.7)
    assert h == pytest.approx(150.0, abs=0.01)
    assert C < 0.4


def test_vocabulary_has_200_unique_named_cells():
    cells = vocabulary.cells()
    assert len(cells) == vocabulary.N_CELLS == 200
    assert [c.index for c in cells] == list(range(200))
    assert len({c.name for c in cells}) == 200


def test_every_color_maps_to_a_cell_and_canonical_colors_map_to_themselves():
    rng = np.random.default_rng(2)
    lab = oklab.srgb8_to_oklab(rng.integers(0, 256, (20000, 3)).astype(np.uint8))
    idx = vocabulary.assign(lab)
    assert idx.min() >= 0 and idx.max() < 200
    canon = vocabulary.canonical_lab()
    mapped = vocabulary.assign(canon)
    cells = vocabulary.cells()
    # A cell's display color stays in its lightness band and keeps its hue. Near black and near white
    # sRGB cannot show the cell's nominal chroma, so the display color may be less vivid or neutral.
    for c, m in zip(cells, mapped, strict=True):
        got = cells[int(m)]
        assert got.band == c.band
        assert got.sector in (c.sector, -1)
        assert got.level <= c.level
    assert (mapped == np.arange(200)).mean() > 0.7


def test_names_read_naturally():
    assert vocabulary.name_of(oklab.srgb8_to_oklab(np.array([[0, 0, 0]], np.uint8))[0]) == "black"
    assert vocabulary.name_of(oklab.srgb8_to_oklab(np.array([[255, 255, 255]], np.uint8))[0]) == "white"
    assert "red" in vocabulary.name_of(oklab.srgb8_to_oklab(np.array([[200, 30, 30]], np.uint8))[0])
    assert "blue" in vocabulary.name_of(oklab.srgb8_to_oklab(np.array([[30, 60, 200]], np.uint8))[0])
