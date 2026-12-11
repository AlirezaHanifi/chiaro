import { useEffect, useState } from "react";
import { type FolderListing, useApi } from "../api";
import { bytes } from "../lib/format";

const VIDEO = /\.(mkv|mp4|m4v|mov|avi|wmv|webm|mpg|mpeg|ts|m2ts|vob|flv|ogv)$/i;

/**
 * Browse this computer and tick what to add: whole folders, single films, or a mix. The listing
 * comes from the server (GET /folders), which runs on the same machine.
 */
export function FolderBrowser({
  start,
  onChoose,
  onCancel,
  extra,
}: {
  start?: string;
  onChoose: (paths: string[]) => void;
  onCancel: () => void;
  extra?: React.ReactNode;
}) {
  const [path, setPath] = useState<string | undefined>(start || undefined);
  const [typed, setTyped] = useState(start ?? "");
  const [picked, setPicked] = useState<Map<string, "folder" | "file">>(new Map());
  const q = useApi<FolderListing>(`/folders${path ? `?path=${encodeURIComponent(path)}` : ""}`, {
    placeholderData: (prev) => prev,
  });
  const data = q.data;
  useEffect(() => {
    if (data?.path) setTyped(data.path);
  }, [data?.path]);
  const go = (p: string) => setPath(p);
  const toggle = (p: string, kind: "folder" | "file") =>
    setPicked((prev) => {
      const next = new Map(prev);
      next.has(p) ? next.delete(p) : next.set(p, kind);
      return next;
    });
  const folders = [...picked.values()].filter((k) => k === "folder").length;
  const films = picked.size - folders;
  const summary = [folders && `${folders} folder${folders === 1 ? "" : "s"}`, films && `${films} film${films === 1 ? "" : "s"}`]
    .filter(Boolean)
    .join(" and ");

  return (
    <div className="add-films">
      <form
        className="row folder-path"
        onSubmit={(e) => {
          e.preventDefault();
          const t = typed.trim();
          if (!t) return;
          if (VIDEO.test(t)) onChoose([t]);
          else go(t);
        }}
      >
        <button type="button" className="btn small ghost" disabled={!data?.parent} onClick={() => data?.parent && go(data.parent)} aria-label="Up one folder">
          ↑
        </button>
        <input className="input grow mono" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Folder or film path" spellCheck={false} />
        <button className="btn small">Go</button>
      </form>
      <div className="folder-browser">
        <nav className="folder-places" aria-label="Places">
          {data?.places.map((p) => (
            <button type="button" key={p.path} className={`folder-place${data.path === p.path ? " active" : ""}`} onClick={() => go(p.path)} title={p.path}>
              {p.drive ? "⏏ " : ""}
              {p.name}
            </button>
          ))}
        </nav>
        <div className="folder-main">
          {q.error && <p className="error small">{q.error.message}</p>}
          <ul className="folder-list" aria-busy={q.isFetching}>
            {data?.folders.length === 0 && data.files.length === 0 && <li className="muted small">No folders or videos here.</li>}
            {data?.folders.map((f) => (
              <li key={f.path} className={`folder-row${picked.has(f.path) ? " on" : ""}`}>
                <input type="checkbox" aria-label={`Add the folder ${f.name}`} checked={picked.has(f.path)} onChange={() => toggle(f.path, "folder")} />
                <button type="button" className="grow folder-open" onClick={() => go(f.path)} title="Open">
                  <span aria-hidden className="folder-ico">▸</span> {f.name}
                </button>
              </li>
            ))}
            {data?.files.map((f) => (
              <li key={f.path} className={`folder-row${picked.has(f.path) ? " on" : ""}`}>
                <label className="folder-file grow">
                  <input type="checkbox" checked={picked.has(f.path)} onChange={() => toggle(f.path, "file")} />
                  <span aria-hidden className="folder-ico">🎞</span>
                  <span className="grow">{f.name}</span>
                  <span className="faint small tabular">{bytes(f.size)}</span>
                </label>
              </li>
            ))}
            {data?.truncated && <li className="muted small">Only the first 500 entries are shown.</li>}
          </ul>
        </div>
      </div>
      <div className="row wrap" style={{ marginTop: 14 }}>
        <span className="small muted grow">
          {picked.size > 0
            ? `Selected: ${summary}`
            : data
              ? data.videos > 0
                ? `${data.videos} video${data.videos === 1 ? "" : "s"} in this folder or one level down. Tick folders or films, or add the whole folder.`
                : "No videos in this folder or one level down."
              : ""}
        </span>
        {extra}
        <button type="button" className="btn ghost" onClick={onCancel}>
          Cancel
        </button>
        {picked.size > 0 ? (
          <button type="button" className="btn primary" onClick={() => onChoose([...picked.keys()])}>
            Add {summary}
          </button>
        ) : (
          <button type="button" className="btn primary" disabled={!data} onClick={() => data && onChoose([data.path])}>
            Add this folder
          </button>
        )}
      </div>
    </div>
  );
}
