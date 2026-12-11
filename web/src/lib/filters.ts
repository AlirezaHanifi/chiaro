// Library filters live in the URL (FR-039) so a filtered view can be bookmarked.

export interface RangeFilter {
  metric: string;
  min: number | null;
  max: number | null;
}

export interface LibraryQuery {
  q: string;
  sort: string;
  order: "asc" | "desc" | "";
  status: string;
  flag: string;
  group: string;
  view: "grid" | "table";
  ranges: RangeFilter[];
}

const num = (s: string | null): number | null => {
  if (s == null || s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

export function parseLibraryQuery(params: URLSearchParams): LibraryQuery {
  const ranges = new Map<string, RangeFilter>();
  for (const [key, value] of params) {
    const m = /^(min|max)_(\w+)$/.exec(key);
    if (!m) continue;
    const [, side, metric] = m as unknown as [string, "min" | "max", string];
    const r = ranges.get(metric) ?? { metric, min: null, max: null };
    r[side] = num(value);
    ranges.set(metric, r);
  }
  const order = params.get("order");
  return {
    q: params.get("q") ?? "",
    sort: params.get("sort") ?? "title",
    order: order === "asc" || order === "desc" ? order : "",
    status: params.get("status") ?? "",
    flag: params.get("flag") ?? "",
    group: params.get("group") ?? "",
    view: params.get("view") === "table" ? "table" : "grid",
    ranges: [...ranges.values()],
  };
}

/** The API query string for /films (view-only keys dropped, empty values omitted). */
export function filmsApiQuery(q: LibraryQuery): string {
  const p = new URLSearchParams();
  if (q.q) p.set("q", q.q);
  if (q.sort) p.set("sort", q.sort);
  if (q.order) p.set("order", q.order);
  if (q.status) p.set("status", q.status);
  if (q.flag) p.set("flag", q.flag);
  if (q.group) p.set("group", q.group);
  for (const r of q.ranges) {
    if (r.min != null) p.set(`min_${r.metric}`, String(r.min));
    if (r.max != null) p.set(`max_${r.metric}`, String(r.max));
  }
  return p.toString();
}

export function parseIds(s: string | null): number[] {
  if (!s) return [];
  const out: number[] = [];
  for (const part of s.split(",")) {
    const n = Number(part);
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}
