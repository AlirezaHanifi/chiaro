/** Which line of an overlay gets which color. The chart and the share card both call
 * `planOverlay`, so they cannot disagree: same highlighted films, same slot order, same medians.
 *
 * Rule (docs/DESIGN.md §4): at most three categorical slots, everything else neutral. */
import { SCATTER_SLOTS } from "./color";
import { episodeOf } from "./format";
import { medianSeries, smoothSeries } from "./smooth";

/** "film": every title is a line, up to three highlighted ones colored. "group": a median per season (or show). */
export type LinesMode = "film" | "group";
export type Grouping = "season" | "show";

export interface OverlayItem {
  id: number;
  title: string;
  values: (number | null)[];
}

/** How the titles can be grouped: by show when 2+ shows, else by season when 2+ seasons, else not at all. */
export function groupingOf(items: { title: string }[]): Grouping | null {
  const eps = items.flatMap((f) => {
    const e = episodeOf(f.title);
    return e ? [e] : [];
  });
  if (new Set(eps.map((e) => e.show)).size > 1) return "show";
  if (new Set(eps.map((e) => e.code.slice(0, e.code.indexOf("E")))).size > 1) return "season";
  return null;
}

export function groupOf(title: string, by: Grouping): { key: string; label: string } {
  const e = episodeOf(title);
  if (!e) return { key: "~films", label: "Films" };
  if (by === "show") return { key: `show:${e.show}`, label: e.show };
  const n = Number(e.code.slice(1, e.code.indexOf("E")));
  return { key: `season:${n}`, label: `Season ${n}` };
}

/** The highlighted ids that are still on the chart, deduped, at most three (the latest win). */
export function highlightIds(hl: number[], ids: number[]): number[] {
  const present = [...new Set(hl)].filter((id) => ids.includes(id));
  return present.slice(-SCATTER_SLOTS);
}

/** Toggle a film in the highlighted list; a fourth pushes the oldest out. */
export function toggleHighlight(hl: number[], id: number): number[] {
  if (hl.includes(id)) return hl.filter((v) => v !== id);
  return hl.length < SCATTER_SLOTS ? [...hl, id] : [...hl.slice(1), id];
}

export interface OverlayGroup {
  key: string;
  label: string;
  count: number;
  /** Categorical slot (0 to 2), or null: the neutral "other" color. */
  slot: number | null;
  members: number[];
  median: (number | null)[];
}

export interface OverlayPlan {
  mode: LinesMode;
  /** More titles than color slots (film mode), so nothing is colored unless highlighted. */
  crowded: boolean;
  /** Per item: the slot of its own line (film mode), null = neutral. */
  slot: (number | null)[];
  /** Per item: the slot of its group's tint (group mode), null = other. */
  tint: (number | null)[];
  groups: OverlayGroup[];
  /** Median of all titles, dashed (film mode with more titles than slots). */
  median: (number | null)[] | null;
  /** Highlighted ids in slot order. */
  highlighted: number[];
}

export function planOverlay(
  items: OverlayItem[],
  opts: { mode: LinesMode; grouping?: Grouping | null; highlighted?: number[]; transient?: number | null },
): OverlayPlan {
  const ids = items.map((f) => f.id);
  const smooth = items.map((f) => smoothSeries(f.values));
  const grouping = opts.grouping ?? groupingOf(items);
  const mode: LinesMode = opts.mode === "group" && grouping ? "group" : "film";
  const crowded = mode === "film" && items.length > SCATTER_SLOTS;
  const highlighted = highlightIds(opts.highlighted ?? [], ids);

  if (mode === "group" && grouping) {
    const order: string[] = [];
    const byKey = new Map<string, { label: string; members: number[] }>();
    items.forEach((f, i) => {
      const g = groupOf(f.title, grouping);
      if (!byKey.has(g.key)) {
        byKey.set(g.key, { label: g.label, members: [] });
        order.push(g.key);
      }
      byKey.get(g.key)!.members.push(i);
    });
    const groups: OverlayGroup[] = order.map((key, gi) => {
      const g = byKey.get(key)!;
      return {
        key,
        label: g.label,
        count: g.members.length,
        slot: gi < SCATTER_SLOTS ? gi : null,
        members: g.members,
        median: medianSeries(g.members.map((i) => smooth[i] as (number | null)[]), 120),
      };
    });
    const tint: (number | null)[] = items.map(() => null);
    for (const g of groups) for (const i of g.members) tint[i] = g.slot;
    return { mode, crowded: false, slot: items.map(() => null), tint, groups, median: null, highlighted };
  }

  let slotted = highlighted;
  const t = opts.transient;
  if (crowded && t != null && ids.includes(t) && !highlighted.includes(t) && highlighted.length < SCATTER_SLOTS) slotted = [...highlighted, t];
  const slot = items.map((f, i) => (crowded ? (slotted.includes(f.id) ? slotted.indexOf(f.id) : null) : i < SCATTER_SLOTS ? i : null));
  return {
    mode,
    crowded,
    slot,
    tint: items.map(() => null),
    groups: [],
    median: crowded ? medianSeries(smooth, 120) : null,
    highlighted,
  };
}

/** Legend rows for a group plan: one per colored group, and a single "Seasons 4 to 6" row for the ones sharing "other". */
export function groupLegend(groups: OverlayGroup[], grouping: Grouping): { label: string; slot: number | null }[] {
  const noun = "episode";
  const text = (label: string, n: number) => `${label} · ${n} ${noun}${n === 1 ? "" : "s"}`;
  const colored = groups.filter((g) => g.slot != null).map((g) => ({ label: text(g.label, g.count), slot: g.slot }));
  const rest = groups.filter((g) => g.slot == null);
  if (rest.length === 0) return colored;
  const n = rest.reduce((a, g) => a + g.count, 0);
  const first = rest[0]!;
  const name = rest.length === 1 ? first.label : grouping === "show" ? `${rest.length} other shows` : `${first.label.replace("Season ", "Seasons ")} to ${rest[rest.length - 1]!.label.replace("Season ", "")}`;
  return [...colored, { label: text(name, n), slot: null }];
}
