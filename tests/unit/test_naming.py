import pytest

from chiaro.library import naming, sidecar


@pytest.mark.parametrize(
    ("name", "title", "year"),
    [
        ("The.Brutalist.2024.1080p.WEBRip.x265.10bit.AAC5.1-[YTS.MX]", "The Brutalist", 2024),
        ("The Brutalist (2024) [1080p] [WEBRip] [x265] [10bit] [5.1] [YTS.MX]", "The Brutalist", 2024),
        ("Harry Potter and the Prisoner of Azkaban (2004)", "Harry Potter and the Prisoner of Azkaban", 2004),
        ("2001.A.Space.Odyssey.1968.2160p.UHD", "2001 A Space Odyssey", 1968),
        ("Blade.Runner.2049.2017.1080p", "Blade Runner 2049", 2017),
        ("1917.2019.1080p.BluRay", "1917", 2019),
        ("Alien", "Alien", None),
        ("Quiet.Rooms.1998.DVDRip", "Quiet Rooms", 1998),
    ],
)
def test_parse_name(name, title, year):
    assert naming.parse_name(name) == naming.ParsedName(title, year)


@pytest.mark.parametrize(
    ("folder", "expected"),
    [
        ("Harry Potter Collection (2001-2011) [1080p]", "Harry Potter"),
        ("The Lord of the Rings Trilogy", "The Lord of the Rings"),
        ("Demo Saga Collection", "Demo Saga"),
        ("The Twilight Saga", "The Twilight Saga"),
        ("The Complete Matrix Trilogy", "Matrix"),
        ("Mission Impossible 6-Film Collection", "Mission Impossible"),
    ],
)
def test_franchise_name(folder, expected):
    assert naming.franchise_name(folder) == expected


def test_sort_title_and_normalize():
    assert naming.sort_title("The Mule") == "mule"
    assert naming.normalize("Mission: Impossible") == naming.normalize("mission impossible")


@pytest.mark.parametrize(
    ("parts", "reason"),
    [
        (("Film (2001)", "film-sample.mkv"), "sample"),
        (("Film (2001)", "Extras", "Making of.mkv"), "extras"),
        (("Film (2001)", "Featurettes", "x.mkv"), "extras"),
        ((".hidden.mkv",), "hidden"),
        (("Film (2001)", "Film.2001.mkv"), None),
        (("Sampler (2001)", "Sampler.2001.mkv"), None),
    ],
)
def test_ignore_reason(parts, reason):
    assert naming.ignore_reason(parts) == reason


def test_nfo_parsing(tmp_path):
    nfo = tmp_path / "movie.nfo"
    nfo.write_text(
        '<?xml version="1.0"?><movie><title>Prisoner of Azkaban</title><originaltitle>HP3</originaltitle>'
        "<year>2004</year><director>Alfonso Cuarón</director><genre>Fantasy</genre>"
        "<set><name>Harry Potter Collection</name></set></movie>\nhttps://www.themoviedb.org/movie/673"
    )
    sc = sidecar.parse(nfo)
    assert sc.title == "Prisoner of Azkaban"
    assert sc.original_title == "HP3"
    assert sc.year == 2004
    assert sc.directors == ["Alfonso Cuarón"]
    assert sc.collection == "Harry Potter Collection"
    assert sc.genres == ["Fantasy"]


def test_malformed_nfo_is_ignored(tmp_path):
    bad = tmp_path / "x.nfo"
    bad.write_text("<movie><title>oops</movie>")
    assert sidecar.parse(bad) is None
    (tmp_path / "y.nfo").write_text("https://www.imdb.com/title/tt0304141/")
    assert sidecar.parse(tmp_path / "y.nfo") is None
