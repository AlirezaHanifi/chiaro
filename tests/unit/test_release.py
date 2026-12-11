"""A release is one version in three places, described by one changelog section."""

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("check_release", ROOT / "scripts" / "check_release.py")
assert _spec and _spec.loader
check_release = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check_release)


def test_versions_agree():
    found = check_release.versions()
    assert len(set(found.values())) == 1, found


def test_version_is_semver():
    assert check_release.SEMVER.match(check_release.versions()["pyproject.toml"])


def test_changelog_has_a_section_for_the_version():
    version = check_release.versions()["pyproject.toml"]
    section = check_release.changelog_section(version)
    assert section, f"CHANGELOG.md needs a '## [{version}]' section with content"


def test_changelog_has_an_unreleased_heading():
    assert "## [Unreleased]" in (ROOT / "CHANGELOG.md").read_text()


def test_check_passes_for_the_current_tag_and_rejects_another():
    version = check_release.versions()["pyproject.toml"]
    assert check_release.problems(f"v{version}") == []
    assert check_release.problems("v999.0.0")


def test_changelog_section_stops_at_the_next_heading():
    section = check_release.changelog_section(check_release.versions()["pyproject.toml"])
    assert "## [" not in section
    assert "]: https://" not in section
