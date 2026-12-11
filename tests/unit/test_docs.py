"""Documentation that is generated from code must not drift from it."""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_metrics_doc_matches_registry():
    r = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "gen_metrics_doc.py"), "--check"],
        capture_output=True,
        text=True,
    )
    assert r.returncode == 0, r.stdout + r.stderr
