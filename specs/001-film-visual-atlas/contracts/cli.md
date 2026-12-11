# CLI Contract

Entry point: `chiaro` (also `python -m chiaro`). `make` wraps the common invocations (see
AGENTS.md).

Global options: `--data-dir PATH` (default: the platform's user data dir, overridable with
`CHIARO_DATA_DIR`), `--version`, `-v/--verbose` (log at info level). Exit codes: 0 success, 1
runtime error, 2 usage error or refusal. Human-readable output on stdout, logs and progress on
stderr; `--json` where noted. `CHIARO_HWACCEL` (`auto` default, `off`, or an FFmpeg hwaccel name)
controls hardware decoding in the deep tier.

| command | behavior |
|---|---|
| `chiaro serve [--host 127.0.0.1] [--port 8765] [--workers N] [--no-open] [--allow-remote]` | The default command (plain `chiaro` runs it). Starts API, web app, scanner timer, and analysis workers; opens the browser unless `--no-open`. Refuses a non-loopback host unless `--allow-remote` (exit 2), and turns off folder browsing and the system dialog when remote. If the port is taken by a Chiaro with the same data dir, opens it and exits 0; any other occupant exits 2 with a hint to try the next port. Warns (does not fail) when FFmpeg is missing. |
| `chiaro library add PATH...` | Watch folders or single film files (any number). Prints the source id, or says a path is already watched (and by which folder). Exits 1 if any path is invalid. |
| `chiaro library list [--json]` | Lists watched sources with film counts, last scan time and whether each is reachable. |
| `chiaro library remove ID [--forget]` | Stops watching a source. Keeps its films and results unless `--forget`. Exits 1 for an unknown id. |
| `chiaro scan [--json]` | Scans all enabled sources once, queues analyses, and prints counts: films, video files, added, changed, moved, offline, ignored, analyses queued (`--json`: the scan report object plus `enqueued` and `seconds`, the same fields as `last_scan` in `GET /api/jobs`). |
| `chiaro analyze [--tier survey\|deep\|all] [--workers N] [--limit N]` | Plans and runs jobs in the foreground until the queue is empty (or the limit is reached), with a progress line on stderr. `--tier` defaults to `all`; `survey` runs survey jobs only. Exits 1 if interrupted. |
| `chiaro status [--json]` | Data dir, sources, film counts per tier, job counts, and failures. |
| `chiaro metrics [--json]` | Prints the metric registry (definitions). |
| `chiaro doctor` | Checks FFmpeg/FFprobe, data dir writability, DB migrations, and prints CPU cores and default workers; exits 1 if a check fails. |
