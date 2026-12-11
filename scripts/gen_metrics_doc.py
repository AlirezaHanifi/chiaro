"""Regenerate the metric table in docs/METRICS.md from the metric registry.

    uv run python scripts/gen_metrics_doc.py          # rewrite the table
    uv run python scripts/gen_metrics_doc.py --check  # exit 1 if the table is stale (tests run this)

Only the block between the `metrics:start` and `metrics:end` markers is generated; the prose
around it is hand-written.
"""

from __future__ import annotations

import sys
from pathlib import Path

from chiaro.analysis.metrics import REGISTRY

DOC = Path(__file__).resolve().parents[1] / "docs" / "METRICS.md"
START, END = "<!-- metrics:start -->", "<!-- metrics:end -->"


def table() -> str:
    rows = [
        "| Measure | Key | Unit | Tier | In similarity | Definition | Reading it |",
        "|---|---|---|---|---|---|---|",
    ]
    for m in REGISTRY.values():
        cells = [
            m.name,
            f"`{m.key}`",
            m.unit,
            m.tier,
            "yes" if m.similarity else "no",
            m.definition,
            m.direction,
        ]
        rows.append("| " + " | ".join(c.replace("|", "\\|") for c in cells) + " |")
    return "\n".join(rows)


def render(text: str) -> str:
    head, rest = text.split(START, 1)
    _, tail = rest.split(END, 1)
    return f"{head}{START}\n{table()}\n{END}{tail}"


def main() -> int:
    text = DOC.read_text()
    new = render(text)
    if "--check" in sys.argv:
        if new != text:
            print("docs/METRICS.md is stale: run `uv run python scripts/gen_metrics_doc.py`")
            return 1
        return 0
    DOC.write_text(new)
    print(f"wrote {DOC}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
