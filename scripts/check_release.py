"""Check that a release is consistent: one version everywhere, and a changelog section for it.

    uv run python scripts/check_release.py            # check the version in pyproject.toml
    uv run python scripts/check_release.py v0.0.1     # also require the tag to match it
    uv run python scripts/check_release.py v0.0.1 --notes   # print that version's changelog section

The version lives in `pyproject.toml`, `src/chiaro/__init__.py` and `web/package.json`, and is
echoed in `uv.lock` and `web/package-lock.json`; all five must agree (`make version V=x.y.z` sets
them). CHANGELOG.md must have a `## [X.Y.Z] - date` heading for it. Standard library only,
so the release workflow can run it before anything is installed.
"""

from __future__ import annotations

import json
import re
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEMVER = re.compile(r"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$")


def versions() -> dict[str, str]:
    """The version recorded in each place that holds it."""
    pyproject = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]["version"]
    init = re.search(
        r'^__version__\s*=\s*"([^"]+)"', (ROOT / "src/chiaro/__init__.py").read_text(), re.MULTILINE
    )
    package = json.loads((ROOT / "web/package.json").read_text())["version"]
    uv_lock = next(
        (
            p["version"]
            for p in tomllib.loads((ROOT / "uv.lock").read_text())["package"]
            if p["name"] == "chiaro"
        ),
        "(not found)",
    )
    npm_lock = json.loads((ROOT / "web/package-lock.json").read_text())["version"]
    return {
        "pyproject.toml": pyproject,
        "src/chiaro/__init__.py": init.group(1) if init else "(not found)",
        "web/package.json": package,
        "uv.lock": uv_lock,
        "web/package-lock.json": npm_lock,
    }


def changelog_section(version: str) -> str | None:
    """The body of `## [version] - date` in CHANGELOG.md, or None when there is no such heading."""
    text = (ROOT / "CHANGELOG.md").read_text()
    heading = re.search(rf"^## \[{re.escape(version)}\][^\n]*$", text, re.MULTILINE)
    if not heading:
        return None
    rest = text[heading.end() :]
    end = re.search(r"^(?:## \[|\[[^\]]+\]: )", rest, re.MULTILINE)
    return (rest[: end.start()] if end else rest).strip()


def problems(tag: str | None = None) -> list[str]:
    found = versions()
    out: list[str] = []
    if len(set(found.values())) != 1:
        out.append("versions disagree: " + ", ".join(f"{k} = {v}" for k, v in found.items()))
    version = found["pyproject.toml"]
    if not SEMVER.match(version):
        out.append(f"{version!r} is not a SemVer version (X.Y.Z)")
    if tag is not None and tag != f"v{version}":
        out.append(f"tag {tag} does not match version {version} (expected v{version})")
    if not changelog_section(version):
        out.append(f"CHANGELOG.md has no non-empty '## [{version}]' section")
    return out


def main(argv: list[str]) -> int:
    args = [a for a in argv if not a.startswith("--")]
    tag = args[0] if args else None
    errors = problems(tag)
    if errors:
        for e in errors:
            print(f"error: {e}", file=sys.stderr)
        return 1
    version = versions()["pyproject.toml"]
    if "--notes" in argv:
        print(changelog_section(version))
    else:
        print(f"release {version}: versions agree, changelog section found")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
