import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link } from "react-router";
import { api, type MatchProgress, useApi } from "../api";

/** Run Wikidata matching for titles that have no record yet, with progress. Directors and
 * episode names come only from this. */
export function MatchOnline({ lead }: { lead: string }) {
  const prog = useApi<MatchProgress>("/match", { refetchInterval: (q) => (q.state.data?.running ? 1000 : false) });
  const qc = useQueryClient();
  const p = prog.data;
  const start = async () => {
    await api("/match", { method: "POST", json: { retry: true } });
    qc.invalidateQueries({ queryKey: ["/match"] });
  };
  const running = !!p?.running;
  useEffect(() => {
    if (p && !p.running && p.done > 0) {
      qc.invalidateQueries({ queryKey: ["/groups"] });
      qc.invalidateQueries({ queryKey: ["/films"] });
    }
  }, [p, qc]);
  return (
    <div className="notice">
      <p>{lead}</p>
      <p className="faint small">Only titles are sent to wikidata.org. Turning on “Match titles online” in Settings does this after every scan.</p>
      <div className="row wrap" style={{ marginTop: 8 }}>
        <button type="button" className="btn small" disabled={running} onClick={start}>
          {running ? `Matching ${p.done}/${p.total}…` : "Match unmatched titles now"}
        </button>
        <Link className="btn small ghost" to="/status">
          Settings
        </Link>
        {p && !running && p.done > 0 && (
          <span className="faint small">
            {p.matched} matched, {p.unsure} unsure
          </span>
        )}
        {p?.error && <span className="error small">{p.error}</span>}
      </div>
    </div>
  );
}
