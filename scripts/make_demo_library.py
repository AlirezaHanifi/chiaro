"""Build a small synthetic film collection to try Chiaro without real films.

    uv run python scripts/make_demo_library.py /tmp/chiaro-demo --data-dir /tmp/chiaro-data

Creates six short "films" (a four-part franchise whose look turns dark and cool at part three, a
teal-and-orange thriller with letterbox bars, a muted grey drama) plus decoys the scanner must
ignore (a sample, an extras folder, a too-short clip, a text file). Needs FFmpeg on PATH.

Real films are at least 40 minutes long, so the demo clips would be ignored by default. With
--data-dir the script also lowers that catalog's minimum duration to 10 seconds and adds the folder
as a library, so `chiaro --data-dir … serve` (or `make demo`) starts analyzing right away.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tests"))

from demo import build

from chiaro.catalog import libraries
from chiaro.db import connect
from chiaro.settings import Settings


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("root", type=Path, help="folder to create the demo library in")
    p.add_argument("--seconds", type=float, default=15.0, help="length of each shot (four shots per film)")
    p.add_argument(
        "--data-dir",
        type=Path,
        help="catalog to set up: accept short demo films and add the folder as a library",
    )
    args = p.parse_args()

    films = build(args.root, seconds=args.seconds)
    print(f"Created {len(films)} films and 4 decoys in {args.root}")
    if args.data_dir:
        conn = connect(args.data_dir)
        Settings.load(conn).update({"min_duration_s": 10}).save(conn)
        libraries.add(conn, args.root)
        conn.close()
        print(f"Set the minimum film length to 10 s and added the library in {args.data_dir}")
    else:
        print("Remember to lower the minimum film length (Status → Settings) before scanning.")


if __name__ == "__main__":
    main()
