"""Regenerate the images in docs/assets/ that README.md shows (`make readme-assets`).

Everything is rendered here, so no film frames or third-party pictures end up in the repository:

1. ``chiaroscuro.png``: one scene lit two ways, flat and chiaroscuro, and a Markdown table of what
   Chiaro measures in each (printed, for the README).
2. A showcase library of short films rendered from the same kind of lit scenes: a four-part
   "Lantern" franchise that turns from soft daylight to candle and moonlight chiaroscuro at part
   three, plus four standalone films with different looks. Chiaro analyzes it in a throwaway data
   directory.
3. Screenshots of the dashboard on that library (headless Chrome), and ``tour.gif``, a short
   walk through the views.

With ``--catalog DATA_DIR``, steps 2 and 3 use a copy of an existing catalog (your own films)
instead of the showcase, and palette cards (``card-*.png``) are rendered too. Those images then
contain frames from your films: fine for a private repository, but check the rights before
publishing them.

Needs FFmpeg and Google Chrome (or Chromium; set CHROME=/path/to/binary).
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))

from synth import write_nfo  # noqa: E402

from chiaro.analysis import measure  # noqa: E402
from chiaro.analysis.metrics import SAMPLE_METRICS  # noqa: E402

# ── A small renderer: a sphere in front of a wall, on a table, lit by one key light ──────────────


@dataclass(frozen=True)
class Light:
    key: float  # strength of the key light
    ambient: float  # fill light everywhere
    azimuth: float  # key light direction, degrees; 0 = from the camera, 90 = from the right
    spot: float  # size of the pool of light on the wall (share of frame width)
    color: tuple[float, float, float] = (1.0, 0.95, 0.88)
    fill: tuple[float, float, float] = (0.85, 0.9, 1.0)


@dataclass(frozen=True)
class Scene:
    wall: tuple[float, float, float]
    table: tuple[float, float, float]
    ball: tuple[float, float, float]
    light: Light


def _hex(h: str) -> tuple[float, float, float]:
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]


def render(scene: Scene, w: int, h: int, seed: int = 0) -> np.ndarray:
    """(h, w, 3) uint8 sRGB frame."""
    lt = scene.light
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    u, v = (x - w / 2) / h, (y - h / 2) / h  # height-normalized coordinates, 0 at the center
    az = np.radians(lt.azimuth)
    ldir = np.array([np.sin(az), -0.45, np.cos(az)], dtype=np.float32)
    ldir /= np.linalg.norm(ldir)
    key = np.array(lt.color, np.float32) * lt.key
    fill = np.array(lt.fill, np.float32) * lt.ambient

    horizon = 0.18
    table = v > horizon
    # Pool of key light on the wall and table, centered toward the light's side.
    sx = 0.55 * np.sin(az)
    pool = np.exp(-((u - sx) ** 2 + (v + 0.05) ** 2 * 0.6) / (2 * lt.spot**2))
    pool_table = np.exp(-((u - sx * 0.6) ** 2 + (v - 0.35) ** 2) / (2 * (lt.spot * 1.2) ** 2))

    # Ball, standing on the table.
    r, cx, cy = 0.2, 0.0, horizon + 0.12 - 0.2
    d2 = (u - cx) ** 2 + (v - cy) ** 2
    ball = d2 < r * r
    nz = np.sqrt(np.clip(1 - d2 / (r * r), 0, 1))
    n = np.stack([(u - cx) / r, (v - cy) / r, nz], axis=-1)
    lambert = np.clip(n @ ldir, 0, 1)
    half = ldir + np.array([0, 0, 1], np.float32)
    half /= np.linalg.norm(half)
    spec = np.clip(n @ half, 0, 1) ** 40

    # Cast shadow: an ellipse on the table and wall, away from the light.
    shx = cx - 0.5 * np.sin(az)
    shadow_t = np.exp(-((((u - shx) / 0.32) ** 2 + ((v - (horizon + 0.13)) / 0.05) ** 2) ** 2))
    shadow_w = np.exp(-((((u - (cx - 0.8 * np.sin(az))) / 0.24) ** 2 + ((v - (cy - 0.02)) / 0.22) ** 2) ** 2))
    shadow = np.where(table, shadow_t, shadow_w * min(1.0, abs(np.sin(az)) * 1.4))

    albedo = np.where(table[..., None], np.array(scene.table, np.float32), np.array(scene.wall, np.float32))
    direct = np.where(table, pool_table * 0.9, pool) * (1 - 0.85 * shadow)
    img = albedo * (fill + key * direct[..., None])
    ball_rgb = np.array(scene.ball, np.float32) * (
        fill * (0.4 + 0.6 * nz[..., None]) + key * lambert[..., None]
    )
    ball_rgb += key * spec[..., None] * 0.5
    edge = np.clip((r * r - d2) / (r * r * 0.03), 0, 1)[..., None]  # anti-aliased silhouette
    img = np.where(ball[..., None], img * (1 - edge) + ball_rgb * edge, img)

    vignette = 1 - 0.35 * np.clip((u**2 + v**2) / 0.6, 0, 1)
    img = img * vignette[..., None]
    rng = np.random.default_rng(seed)
    img = img + rng.normal(0, 0.012, img.shape).astype(np.float32)  # grain
    lin = np.clip(img, 0, 1)
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)
    return (np.clip(srgb, 0, 1) * 255 + 0.5).astype(np.uint8)


# ── 1. The chiaroscuro illustration ──────────────────────────────────────────────────────────────

STILL = dict(wall=_hex("#b9a58a"), table=_hex("#6b4a32"), ball=_hex("#c9b8a0"))
FLAT = Scene(**STILL, light=Light(key=0.35, ambient=0.75, azimuth=10, spot=0.9))
CHIARO = Scene(**STILL, light=Light(key=2.4, ambient=0.02, azimuth=68, spot=0.22, color=(1.0, 0.8, 0.55)))
TABLE_METRICS = ("brightness", "contrast", "dynamic_range", "shadows", "highlights")


def chiaroscuro_figure(out: Path) -> str:
    w, h = 720, 405
    frames = [render(FLAT, w, h, 1), render(CHIARO, w, h, 2)]
    gap = 12
    canvas = Image.new("RGB", (2 * w + gap, h), (0, 0, 0))
    for i, f in enumerate(frames):
        canvas.paste(Image.fromarray(f), (i * (w + gap), 0))
    canvas.save(out / "chiaroscuro.png", optimize=True)
    m = measure.measure_batch(np.stack(frames))["metrics"]
    col = {k: SAMPLE_METRICS.index(k) for k in TABLE_METRICS}
    rows = ["| | " + " | ".join(k.replace("_", " ").capitalize() for k in TABLE_METRICS) + " |"]
    rows.append("|---|" + "---:|" * len(TABLE_METRICS))
    for name, i in (("Flat light (left)", 0), ("Chiaroscuro (right)", 1)):
        rows.append(f"| {name} | " + " | ".join(f"{m[i, col[k]]:.0f}" for k in TABLE_METRICS) + " |")
    return "\n".join(rows)


# ── 2. The showcase library ──────────────────────────────────────────────────────────────────────

DAY = Light(key=0.7, ambient=0.55, azimuth=20, spot=0.7, color=(1.0, 0.96, 0.9))
CANDLE = Light(key=2.2, ambient=0.015, azimuth=70, spot=0.2, color=(1.0, 0.7, 0.4), fill=(0.6, 0.7, 1.0))
MOON = Light(key=1.1, ambient=0.03, azimuth=-60, spot=0.3, color=(0.55, 0.7, 1.0), fill=(0.4, 0.5, 0.8))


def _shots(base: list[tuple[str, str, str, Light]], seconds: float) -> list[tuple[Scene, float]]:
    return [(Scene(_hex(wl), _hex(tb), _hex(bl), lt), seconds) for wl, tb, bl, lt in base]


@dataclass
class ShowFilm:
    folder: str
    file: str
    title: str
    year: int
    director: str
    shots: list[tuple[Scene, float]]
    bars: int = 0
    credits: float = 0.0


def showcase(seconds: float) -> list[ShowFilm]:
    warm_day = [
        ("#e9d3b0", "#a27750", "#d9643a", DAY),
        ("#f0dcc0", "#8f6a48", "#e2b04a", replace(DAY, azimuth=-25)),
        ("#e3c9a4", "#9c7350", "#6f9a5a", replace(DAY, azimuth=40)),
        ("#efd8b8", "#a07a56", "#c84b3c", replace(DAY, key=0.8, azimuth=0)),
        ("#e7d0ae", "#94704e", "#e0a35a", replace(DAY, azimuth=-10)),
        ("#f1e0c4", "#a5805c", "#5f8fb0", replace(DAY, azimuth=30)),
    ]
    dark = [
        ("#8a7a66", "#4a3324", "#c9b8a0", CANDLE),
        ("#5f6f86", "#2c3440", "#9fb0c8", MOON),
        ("#8a7462", "#3d2a1e", "#b8946a", replace(CANDLE, azimuth=-75)),
        ("#56657a", "#262d38", "#8ea2bf", replace(MOON, azimuth=55)),
        ("#7e6c5a", "#40301f", "#d0a070", replace(CANDLE, spot=0.16)),
        ("#4d5a6e", "#20262f", "#a0b4d0", replace(MOON, key=0.9)),
    ]
    teal_orange = [
        ("#2f6f78", "#1d3c42", "#e07a3f", Light(0.9, 0.25, 50, 0.45, (1.0, 0.75, 0.5), (0.5, 0.85, 0.9))),
        ("#2a646d", "#173238", "#f08a48", Light(0.9, 0.25, -40, 0.45, (1.0, 0.75, 0.5), (0.5, 0.85, 0.9))),
        ("#327a84", "#1f4046", "#d9864c", Light(1.0, 0.2, 20, 0.4, (1.0, 0.72, 0.45), (0.5, 0.85, 0.9))),
        ("#28606a", "#183539", "#e8945a", Light(0.9, 0.25, 60, 0.5, (1.0, 0.75, 0.5), (0.5, 0.85, 0.9))),
    ]
    grey = [
        ("#9a9893", "#6c6a66", "#8f8d88", Light(0.4, 0.6, 15, 0.9, (1, 1, 1), (1, 1, 1))),
        ("#8d8c88", "#62615e", "#a3a19c", Light(0.4, 0.6, -20, 0.9, (1, 1, 1), (1, 1, 1))),
        ("#a19f9a", "#706e6a", "#7d7b77", Light(0.35, 0.65, 5, 0.9, (1, 1, 1), (1, 1, 1))),
    ]
    neon = [
        ("#3a1f5a", "#1a1030", "#ff3fa4", Light(1.6, 0.08, 60, 0.3, (1.0, 0.3, 0.7), (0.2, 0.9, 1.0))),
        ("#1d3f5c", "#0d1a2a", "#36e0ff", Light(1.6, 0.08, -55, 0.3, (0.3, 0.9, 1.0), (1.0, 0.3, 0.7))),
        ("#4a1c4e", "#1c0f22", "#ffd23f", Light(1.4, 0.1, 30, 0.35, (1.0, 0.35, 0.8), (0.3, 0.8, 1.0))),
        ("#18405a", "#0b1824", "#ff5a5a", Light(1.5, 0.08, -30, 0.3, (0.3, 0.95, 1.0), (1.0, 0.4, 0.6))),
    ]
    pale = [  # high-key and sun-bleached, but with a clear sand and sky tint
        ("#f3e6cc", "#e2cfa6", "#7fb0d6", Light(0.6, 0.95, 10, 1.0, (1, 0.97, 0.9), (0.92, 0.96, 1))),
        ("#f1e2c4", "#dcc79c", "#e09a6a", Light(0.6, 0.95, -15, 1.0, (1, 0.97, 0.9), (0.92, 0.96, 1))),
        ("#f5e9d2", "#e4d3ae", "#8cc0c8", Light(0.55, 1.0, 25, 1.0, (1, 0.97, 0.9), (0.92, 0.96, 1))),
    ]
    s = seconds
    lantern = "Lantern Collection"
    return [
        ShowFilm(f"{lantern}/The Lantern (2001)", "The.Lantern.2001.1080p.mkv", "The Lantern", 2001, "Ada Lane", _shots(warm_day, s)),
        ShowFilm(f"{lantern}/Lantern II (2003)", "Lantern.II.2003.1080p.mkv", "Lantern II", 2003, "Ada Lane", _shots(warm_day[::-1], s)),
        ShowFilm(f"{lantern}/Lantern III (2006)", "Lantern.III.2006.1080p.mkv", "Lantern III", 2006, "Ben Ortiz", _shots(dark, s), credits=s),
        ShowFilm(f"{lantern}/Lantern IV (2008)", "Lantern.IV.2008.1080p.mkv", "Lantern IV", 2008, "Ben Ortiz", _shots(dark[::-1], s), credits=s),
        ShowFilm("Harbor Lights (2010)", "Harbor.Lights.2010.1080p.BluRay.x264.mkv", "Harbor Lights", 2010, "Cora Vint", _shots(teal_orange * 2, s * 0.75), bars=24),
        ShowFilm("Quiet Rooms (1998)", "Quiet.Rooms.1998.DVDRip.mkv", "Quiet Rooms", 1998, "Dana Holm", _shots(grey * 2, s)),
        ShowFilm("Night Market (2015)", "Night.Market.2015.2160p.mkv", "Night Market", 2015, "Cora Vint", _shots(neon * 2, s * 0.75)),
        ShowFilm("Salt Flats (2019)", "Salt.Flats.2019.1080p.mkv", "Salt Flats", 2019, "Dana Holm", _shots(pale * 2, s)),
    ]  # fmt: skip


def write_film(root: Path, film: ShowFilm, w: int = 320, h: int = 180, fps: int = 24) -> Path:
    path = root / film.folder / film.file
    path.parent.mkdir(parents=True, exist_ok=True)
    full_h = h + 2 * film.bars
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{full_h}",
           "-r", str(fps), "-i", "-", "-c:v", "libx264", "-preset", "fast", "-crf", "16", "-g", str(fps),
           "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
           str(path)]  # fmt: skip
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    assert proc.stdin is not None
    frame = np.zeros((full_h, w, 3), np.uint8)
    n = 0
    for scene, seconds in film.shots:
        count = round(seconds * fps)
        for k in range(count):
            # The key light drifts slowly during a shot, like a moving lamp or camera.
            drift = replace(scene.light, azimuth=scene.light.azimuth + 14 * (k / count - 0.5))
            if k % 3 == 0:  # render every third frame; light moves slowly enough
                picture = render(replace(scene, light=drift), w, h, seed=n)
            frame[film.bars : film.bars + h] = picture
            proc.stdin.write(frame.tobytes())
            n += 1
    if film.credits:
        credits = np.zeros((full_h, w, 3), np.uint8)
        for line in range(11):
            y0 = int(full_h * 0.14) + line * int(full_h * 0.066)
            x0 = w // 2 - w // 5 + 6 * (line % 3)
            credits[y0 : y0 + 4, x0 : w - x0] = 230
        for _ in range(round(film.credits * fps)):
            proc.stdin.write(credits.tobytes())
    proc.stdin.close()
    if proc.wait() != 0:
        raise RuntimeError(f"ffmpeg failed for {path}")
    write_nfo(path.with_suffix(".nfo"), title=film.title, year=film.year, directors=[film.director])
    return path


# ── 3. Screenshots ───────────────────────────────────────────────────────────────────────────────


def chrome_binary() -> str:
    for c in (
        os.environ.get("CHROME"),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        shutil.which("google-chrome"),
        shutil.which("chromium"),
        shutil.which("chromium-browser"),
    ):
        if c and Path(c).exists():
            return c
    raise SystemExit("Chrome or Chromium not found; set CHROME=/path/to/binary")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def get(port: int, path: str):
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/api{path}", timeout=5) as r:
        return json.loads(r.read())


def screenshot(chrome: str, profile: Path, url: str, out: Path, dark: bool, size=(1440, 960)) -> None:
    cmd = [chrome, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
           f"--user-data-dir={profile}", f"--window-size={size[0]},{size[1]}", "--virtual-time-budget=8000",
           f"--screenshot={out}", url]  # fmt: skip
    # Headless Chrome follows the system appearance unless told; 0 = dark, 1 = light.
    cmd[2:2] = (
        ["--force-dark-mode", "--blink-settings=preferredColorScheme=0"]
        if dark
        else ["--blink-settings=preferredColorScheme=1"]
    )
    subprocess.run(cmd, check=True, capture_output=True, timeout=120)


def showcase_catalog(work: Path, seconds: float) -> Path:
    films_dir, data = work / "films", work / "data"
    if not films_dir.exists():
        for film in showcase(seconds):
            write_film(films_dir, film)
    chiaro = [sys.executable, "-m", "chiaro", "--data-dir", str(data)]
    subprocess.run([*chiaro, "library", "add", str(films_dir)], check=True, capture_output=True)
    from chiaro.db import connect
    from chiaro.settings import Settings

    conn = connect(data)
    Settings.load(conn).update({"min_duration_s": 10}).save(conn)
    conn.close()
    subprocess.run([*chiaro, "scan"], check=True, capture_output=True)
    subprocess.run([*chiaro, "analyze", "--tier", "all"], check=True, capture_output=True)
    return data


def pick_pages(port: int, film: str | None, showcase_mode: bool) -> tuple[dict[str, str], list[int]]:
    """The views to capture and the films to make palette cards for."""
    films = get(port, "/films?sort=title&limit=500")["films"]
    by_title = {f["title"]: f["id"] for f in films}
    groups = get(port, "/groups")
    if showcase_mode:
        hero = by_title["Lantern III"]
        group = next(g["id"] for g in groups if g["name"].startswith("Lantern"))
        compare = [by_title[t] for t in ("The Lantern", "Lantern II", "Lantern III", "Lantern IV")]
        cards: list[int] = []
    else:
        analyzed = [f for f in films if f["tier"] == "deep"] or films
        hero = by_title[film] if film else analyzed[0]["id"]
        group = max(groups, key=lambda g: g.get("count", 0))["id"] if groups else None
        standalone = [f["id"] for f in analyzed if " S0" not in f["title"]]
        episodes = [f["id"] for f in analyzed if " S0" in f["title"]]
        compare = (standalone + episodes[:1] + episodes[-1:])[:4]
        cards = list(dict.fromkeys([hero, *standalone, *episodes[:1]]))[:4]
    pages = {"library": "/", "film": f"/films/{hero}"}
    if group:
        pages["group"] = f"/groups/{group}"
    pages |= {
        "compare": "/compare?ids=" + ",".join(map(str, compare)),
        "atlas": "/atlas",
        "trends": "/trends",
    }
    return pages, cards


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--out", type=Path, default=ROOT / "docs" / "assets")
    p.add_argument("--work", type=Path, help="keep the showcase library and catalog here (default: temp)")
    p.add_argument("--seconds", type=float, default=8.0, help="length of each shot")
    p.add_argument(
        "--catalog", type=Path, help="use a copy of this data directory (your films) instead of the showcase"
    )
    p.add_argument("--film", help="with --catalog: the film page to show (default: the first analyzed film)")
    args = p.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)

    print(chiaroscuro_figure(args.out))
    work = args.work or Path(tempfile.mkdtemp(prefix="chiaro-assets-"))
    if args.catalog:
        data = work / "data"
        shutil.rmtree(data, ignore_errors=True)
        shutil.copytree(args.catalog, data)  # never touch the real catalog
    else:
        data = showcase_catalog(work, args.seconds)
    chiaro = [sys.executable, "-m", "chiaro", "--data-dir", str(data)]

    port = free_port()
    server = subprocess.Popen([*chiaro, "serve", "--no-open", "--port", str(port)], stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                get(port, "/health")
                break
            except OSError:
                time.sleep(0.2)
        pages, cards = pick_pages(port, args.film, showcase_mode=not args.catalog)
        base = f"http://127.0.0.1:{port}"
        chrome = chrome_binary()
        profile = work / "chrome"
        for name, path in pages.items():
            screenshot(chrome, profile, base + path, args.out / f"{name}.png", dark=True)
            print("screenshot", name)
        screenshot(chrome, profile, base + "/", args.out / "library-light.png", dark=False)
        for old in args.out.glob("card-*.png"):
            old.unlink()
        for i, film_id in enumerate(cards):
            fmt, theme = [("post", "dark"), ("post", "light"), ("story", "dark"), ("post", "dark")][i]
            size = (1080, 1920) if fmt == "story" else (1080, 1350)
            slug = get(port, f"/films/{film_id}")["title"].lower()
            slug = "".join(c if c.isalnum() else "-" for c in slug).strip("-")
            out = args.out / f"card-{slug}.png"
            screenshot(
                chrome,
                profile,
                f"{base}/films/{film_id}/card?format={fmt}&theme={theme}",
                out,
                dark=True,
                size=size,
            )
            print("card", out.name)
    finally:
        server.terminate()
        server.wait(timeout=10)

    # A short tour: each view holds for 2.5 s, scaled to 960 px wide.
    frames = [args.out / f"{n}.png" for n in ("library", "film", "group", "compare", "atlas") if n in pages]
    listing = work / "tour.txt"
    listing.write_text("".join(f"file '{f}'\nduration 2.5\n" for f in frames) + f"file '{frames[-1]}'\n")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(listing), "-vf",
         "fps=2,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer",
         "-loop", "0", str(args.out / "tour.gif")],
        check=True,
    )  # fmt: skip
    for png in args.out.glob("*.png"):
        Image.open(png).save(png, optimize=True)
    print(f"wrote {args.out} (work dir: {work})")


if __name__ == "__main__":
    main()
