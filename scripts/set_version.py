"""Set the Chiaro version everywhere it is recorded.

    uv run python scripts/set_version.py 0.1.0     # or: make version V=0.1.0

Edits `pyproject.toml`, `src/chiaro/__init__.py` and `web/package.json`, then refreshes `uv.lock` and
`web/package-lock.json`. It does not touch CHANGELOG.md or git: see RELEASING.md.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEMVER = re.compile(r"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$")


def sub_once(path: Path, pattern: str, replacement: str) -> None:
    text = path.read_text()
    new, n = re.subn(pattern, replacement, text, count=1, flags=re.MULTILINE)
    if n != 1:
        raise SystemExit(f"could not find the version in {path.relative_to(ROOT)}")
    path.write_text(new)


def main(argv: list[str]) -> int:
    if len(argv) != 1 or not SEMVER.match(argv[0]):
        print("usage: set_version.py X.Y.Z", file=sys.stderr)
        return 2
    v = argv[0]
    sub_once(ROOT / "pyproject.toml", r'^version = "[^"]+"', f'version = "{v}"')
    sub_once(ROOT / "src/chiaro/__init__.py", r'^__version__ = "[^"]+"', f'__version__ = "{v}"')
    subprocess.run(["uv", "lock"], cwd=ROOT, check=True)
    subprocess.run(
        ["npm", "--prefix", "web", "version", v, "--no-git-tag-version", "--allow-same-version"],
        cwd=ROOT,
        check=True,
    )
    print(f"version set to {v}. Next: move the CHANGELOG entries under '## [{v}] - <date>'.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
