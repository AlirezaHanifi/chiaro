"""Choose folders or film files from the web app: browse the local disk, or open the system's dialog.

Both exist only so that adding films needs no typing. They are read-only (folder names and a
count of video files) and are turned off when the server listens beyond this machine
(``chiaro serve --allow-remote``), so the disk is never listed to other computers.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request

from chiaro.library.naming import VIDEO_EXTENSIONS

router = APIRouter(tags=["folders"])

MAX_ENTRIES = 500  # folders listed per level
MAX_PEEK = 2000  # directory entries examined when counting videos
PICK_TIMEOUT_S = 600


def _enabled(request: Request) -> None:
    if not getattr(request.app.state, "browse_folders", True):
        raise HTTPException(403, "folder browsing is off while Chiaro accepts remote connections")


def _is_video(name: str) -> bool:
    return not name.startswith(".") and os.path.splitext(name)[1].lower() in VIDEO_EXTENSIONS


def count_videos(folder: Path) -> int:
    """Video files directly inside `folder` or one level down (one film per folder is common)."""
    found = seen = 0
    try:
        with os.scandir(folder) as it:
            subdirs = []
            for entry in it:
                seen += 1
                if seen > MAX_PEEK:
                    break
                if entry.name.startswith("."):
                    continue
                if entry.is_file(follow_symlinks=False) and _is_video(entry.name):
                    found += 1
                elif entry.is_dir(follow_symlinks=False):
                    subdirs.append(entry.path)
        for sub in subdirs:
            if seen > MAX_PEEK:
                break
            with os.scandir(sub) as it:
                for entry in it:
                    seen += 1
                    if _is_video(entry.name) and entry.is_file(follow_symlinks=False):
                        found += 1
                    if seen > MAX_PEEK:
                        break
    except OSError:
        pass
    return found


def places() -> list[dict]:
    """Starting points: home, common media folders and mounted drives."""
    home = Path.home()
    out = [{"name": "Home", "path": str(home)}]
    for name in ("Movies", "Videos", "Desktop", "Downloads"):
        p = home / name
        if p.is_dir():
            out.append({"name": name, "path": str(p)})
    roots = [Path("/Volumes")] if sys.platform == "darwin" else [Path("/media") / home.name, Path("/mnt")]
    for root in roots:
        try:
            for p in sorted(root.iterdir()):
                if (
                    p.is_dir()
                    and not p.name.startswith(".")
                    and not (p.is_symlink() and p.resolve() == Path("/"))
                ):
                    out.append({"name": p.name, "path": str(p), "drive": True})
        except OSError:
            continue
    return out


@router.get("/folders")
def browse(request: Request, path: str | None = None):
    _enabled(request)
    folder = Path(path).expanduser() if path else Path.home()
    try:
        folder = folder.resolve(strict=True)
    except OSError as exc:
        raise HTTPException(404, f"no such folder: {folder}") from exc
    if not folder.is_dir():
        raise HTTPException(400, f"not a folder: {folder}")
    entries, files = [], []
    try:
        with os.scandir(folder) as it:
            for entry in it:
                if entry.name.startswith("."):
                    continue
                if entry.is_dir():
                    entries.append({"name": entry.name, "path": str(folder / entry.name)})
                elif _is_video(entry.name) and entry.is_file():
                    files.append(
                        {"name": entry.name, "path": str(folder / entry.name), "size": entry.stat().st_size}
                    )
    except PermissionError as exc:
        raise HTTPException(403, f"no permission to read {folder}") from exc
    entries.sort(key=lambda e: e["name"].lower())
    files.sort(key=lambda e: e["name"].lower())
    return {
        "path": str(folder),
        "parent": str(folder.parent) if folder.parent != folder else None,
        "videos": count_videos(folder),
        "folders": entries[:MAX_ENTRIES],
        "files": files[:MAX_ENTRIES],
        "truncated": len(entries) > MAX_ENTRIES,
        "places": places(),
    }


_MAC_FILES = """
set picked to choose file with prompt "Choose one or more films" with multiple selections allowed
set out to ""
repeat with f in picked
    set out to out & POSIX path of f & linefeed
end repeat
return out
"""


def picker_command(kind: str = "folder") -> list[str] | None:
    """The system dialog for a folder or for film files, as a command printing one path per line, or
    None if this computer has none."""
    files = kind == "files"
    if sys.platform == "darwin" and shutil.which("osascript"):
        script = (
            _MAC_FILES
            if files
            else 'POSIX path of (choose folder with prompt "Choose a folder that contains films")'
        )
        return ["osascript", "-e", "activate", "-e", script]
    if sys.platform.startswith("linux") and (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
        if shutil.which("zenity"):
            extra = (
                ["--multiple", "--separator=\n", "--title=Choose films"]
                if files
                else ["--directory", "--title=Choose a folder that contains films"]
            )
            return ["zenity", "--file-selection", *extra]
        if shutil.which("kdialog"):
            if files:
                return ["kdialog", "--getopenfilename", str(Path.home()), "--multiple", "--separate-output"]
            return ["kdialog", "--getexistingdirectory", str(Path.home())]
    return None


@router.post("/folders/pick")
def pick(request: Request, kind: str = "folder"):
    """Open the system dialog on this computer and wait for the choice.

    `kind=folder` answers `{path, videos}`; `kind=files` answers `{paths}` (video files only).
    Cancelling answers a null path or an empty list.
    """
    _enabled(request)
    if kind not in ("folder", "files"):
        raise HTTPException(400, "kind must be folder or files")
    cmd = picker_command(kind)
    if cmd is None:
        raise HTTPException(501, "no system dialog available; browse instead")
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=PICK_TIMEOUT_S, check=False)
    except subprocess.TimeoutExpired:
        res = None
    lines = [
        ln.strip() for ln in (res.stdout if res and res.returncode == 0 else "").splitlines() if ln.strip()
    ]
    if kind == "files":
        return {"paths": [str(Path(x).resolve()) for x in lines if _is_video(Path(x).name)]}
    if not lines:
        return {"path": None}  # cancelled
    return {"path": str(Path(lines[0]).resolve()), "videos": count_videos(Path(lines[0]))}
