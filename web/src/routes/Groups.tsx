import { Link, useSearchParams } from "react-router";
import { type GroupKind, type GroupSummary, useApi } from "../api";
import { MatchOnline } from "../components/MatchOnline";
import { PaletteBar } from "../components/Palette";
import { stripGradient } from "../components/Strip";

const KINDS: { key: GroupKind | ""; label: string }[] = [
  { key: "", label: "All" },
  { key: "franchise", label: "Franchises" },
  { key: "director", label: "Directors" },
  { key: "custom", label: "Collections" },
];

export function GroupsView() {
  const [params, setParams] = useSearchParams();
  const kind = (params.get("kind") ?? "") as GroupKind | "";
  const groups = useApi<GroupSummary[]>(`/groups${kind ? `?kind=${kind}` : ""}`);
  const list = (groups.data ?? []).filter((g) => g.count > 0).sort((a, b) => b.analyzed - a.analyzed || a.name.localeCompare(b.name));
  const unmatched = list.filter((g) => g.series && !g.external_id).length;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Groups</h1>
          <p className="sub">Series, franchises and directors are found from file and folder names and sidecar files; collections are yours. Open one to see how its look changes from film to film.</p>
        </div>
        <span className="spacer" />
        <div className="seg" role="tablist" aria-label="Kind">
          {KINDS.map((k) => (
            <button
              type="button"
              role="tab"
              aria-selected={kind === k.key}
              key={k.key}
              className={kind === k.key ? "on" : ""}
              onClick={() => setParams(k.key ? { kind: k.key } : {}, { replace: true })}
            >
              {k.label}
            </button>
          ))}
        </div>
      </div>
      {groups.isLoading && <div className="skeleton" style={{ height: 240 }} />}
      {groups.data && kind === "director" && list.length === 0 && (
        <div className="empty">
          <h2>No directors yet</h2>
          <p>Directors come from NFO files or from matching titles online. None of your films has one yet.</p>
          <div style={{ textAlign: "left", maxWidth: 560, margin: "16px auto 0" }}>
            <MatchOnline lead="Look your titles up on Wikidata to fill in directors." />
          </div>
        </div>
      )}
      {groups.data && kind !== "director" && unmatched > 0 && (
        <MatchOnline
          lead={`${unmatched} series ${unmatched === 1 ? "has" : "have"} no online record yet, so episode titles and directors are missing. Directors come from matching titles online.`}
        />
      )}
      {groups.data && list.length === 0 && kind !== "director" && (
        <div className="empty">
          <h2>No groups yet</h2>
          <p>
            Groups appear when films share a franchise folder, a sidecar collection or a director. To make your own, select films in the library and choose
            “Save as collection”.
          </p>
        </div>
      )}
      <div className="group-cards">
        {list.map((g) => (
          <Link to={`/groups/${g.id}`} className="group-card" key={g.id}>
            <div className="row">
              <h3 className="grow" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {g.name}
              </h3>
              <span className="chip">{g.series ? "series" : g.kind === "custom" ? "collection" : g.kind}</span>
            </div>
            <div className="mini-strips" aria-hidden>
              {g.strips.slice(0, 8).map((s, i) => (
                <div key={i} style={{ background: stripGradient(s) }} />
              ))}
            </div>
            <PaletteBar palette={g.palette} height={14} />
            <span className="muted small">
              {g.series && g.seasons > 0 ? `${g.seasons} season${g.seasons === 1 ? "" : "s"} · ` : ""}
              {g.count} {g.series || g.episodes ? "episode" : "film"}{g.count === 1 ? "" : "s"}
              {g.analyzed < g.count ? ` · ${g.analyzed} analyzed` : ""}
              {g.years?.length === 2 ? ` · ${g.years[0] === g.years[1] ? g.years[0] : `${g.years[0]}–${g.years[1]}`}` : ""}
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
