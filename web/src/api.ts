// Typed client for the Chiaro HTTP API (specs/001-film-visual-atlas/contracts/http-api.md).
import { useQuery, type UseQueryOptions } from "@tanstack/react-query";

export type Tier = "survey" | "deep";
/** "analyzing" (first analysis running) or "<tier>+<tier>" (a further tier running on an analyzed film). */
export type FilmStatus = "pending" | "queued" | "analyzing" | Tier | `${Tier}+${Tier}` | "failed" | "offline";

export function isAnalyzing(status: FilmStatus): boolean {
  return status === "analyzing" || status.includes("+");
}

export interface Swatch {
  hex: string;
  share: number;
  name: string;
  lab?: [number, number, number];
}

export interface MetricValue {
  value: number;
  p10: number | null;
  p50: number | null;
  p90: number | null;
}

export interface MetricDef {
  key: string;
  name: string;
  short: string;
  definition: string;
  unit: string;
  direction: string;
  range: [number, number];
  scale: number;
  tier: Tier;
  signed: boolean;
  similarity: boolean;
}

export interface FilmCard {
  id: number;
  title: string;
  original_title: string | null;
  year: number | null;
  /** Set for an episode of a series ("Show S01E02" is still the title). */
  season: number | null;
  episode: number | null;
  /** The episode's own name once the series is matched online. */
  episode_title: string | null;
  directors: string[];
  franchises: { id: number; name: string }[];
  status: FilmStatus;
  progress: number | null;
  error: string | null;
  tier: Tier | null;
  stale: boolean;
  palette: Swatch[];
  strip: (string | null)[];
  metrics: Record<string, number>;
  flags: string[];
  still: string | null;
  duration: number | null;
  added_at: string;
  analyzed_at: string | null;
}

export interface Exclusions {
  black_share: number;
  credits_share: number;
  credits_start: number | null;
  kept_samples: number;
  total_samples: number;
}

export interface Sprite {
  url: string;
  cols: number;
  rows: number;
  tile_w: number;
  tile_h: number;
  times: number[];
}

export interface Still {
  url: string;
  t: number;
  /** Up to 5 swatches of the stretch of film this still stands for (absent on stale analyses). */
  palette?: MoodSwatch[];
}

export interface MoodSwatch {
  hex: string;
  name: string;
  share: number;
}

/** A recurring color mood: a palette the film keeps coming back to (per-film NMF over the vocabulary). */
export interface Mood {
  name: string;
  palette: MoodSwatch[];
  /** Percent (0-100) of the picture time where this mood is the strongest; moods sum to about 100. */
  share: number;
  /** Weight per bin, 0..1, summing to 1 over moods in each bin (all 0 where the bin is excluded). */
  series: number[];
  /** Seconds where the mood dominates most; a good time to show a frame. */
  peak: number;
}

export interface VocabularyUse {
  cell: number;
  hex: string;
  name: string;
  share: number;
}

export interface AnalysisInfo {
  id: number;
  tier: Tier;
  version: number;
  status: string;
  finished_at: string;
  elapsed_s: number;
  samples: number;
  flags: string[];
  excluded: Exclusions;
  error: string | null;
  current: boolean;
}

export interface MediaInfo {
  id: number;
  path: string;
  present: boolean;
  size: number;
  ignored_reason: string | null;
  primary: boolean;
  info: {
    duration: number;
    width: number;
    height: number;
    fps: number;
    codec: string;
    bit_depth: number;
    hdr: string | null;
  } | null;
}

export interface FilmDetail extends FilmCard {
  original_title: string | null;
  external: { id: string; url: string } | null;
  genres: string[];
  provenance: Record<string, string>;
  groups: { id: number; kind: GroupKind; name: string }[];
  metrics_full: Record<string, MetricValue>;
  hue: number[];
  exclusions: Exclusions | null;
  cuts: number[] | null;
  stills: Still[];
  /** Empty before the film is analyzed at the current version. Bins span the whole runtime. */
  moods: Mood[];
  mood_bins: number | null;
  /** Cells of the fixed vocabulary with at least 0.2% of the picture, dark to light. */
  vocabulary: VocabularyUse[];
  sprite: Sprite | null;
  analysis: AnalysisInfo | null;
  analyses: AnalysisInfo[];
  media: MediaInfo[];
}

export interface Series {
  bins: number;
  duration: number;
  tier: Tier;
  metrics: Record<string, (number | null)[]>;
  strip: [number, number][][];
  cells: Record<string, string>;
  excluded: number[];
  credits: { start: number; end: number } | null;
}

export interface Difference {
  metric: string;
  delta: number;
  scaled: number;
}

export interface Similar {
  film: FilmCard;
  similarity: number;
  differences: Difference[];
}

export type CompareFilm = Pick<
  FilmCard,
  "id" | "title" | "year" | "directors" | "franchises" | "status" | "tier" | "flags" | "palette" | "metrics" | "strip" | "still" | "duration"
> & {
  metrics_full: Record<string, MetricValue>;
  hue: number[];
  stills: Still[];
  sprite: Sprite | null;
  exclusions: Exclusions | null;
  series: Series;
};

export interface Compare {
  films: CompareFilm[];
  similarity: number[][];
  pairs: { a: number; b: number; similarity: number; differences: Difference[] }[];
  bins: number;
}

export type GroupKind = "franchise" | "director" | "custom";

export interface GroupSummary {
  id: number;
  kind: GroupKind;
  name: string;
  source: string;
  /** Online record of a series ("wikidata:Q…"; "" = tried without a clear match; null = not tried). */
  external_id: string | null;
  series: boolean;
  /** Every member is an episode (a director's episodes are not a series). */
  episodes: boolean;
  /** Distinct seasons of a series, 0 for other groups. */
  seasons: number;
  count: number;
  analyzed: number;
  years: [number, number] | [];
  palette: Swatch[];
  film_ids: number[];
  strips: (string | null)[][];
}

/** GET /groups/{id}/seasons (series groups only), one entry per season, computed at query time. */
export interface Season {
  season: number;
  count: number;
  analyzed: number;
  /** All episodes of the season in episode order. */
  film_ids: number[];
  palette: Swatch[];
  /** One strip per analyzed episode, in episode order. */
  strips: (string | null)[][];
  /** Median of each measure over the analyzed episodes. */
  metrics: Record<string, number>;
  years: [number, number] | [];
}

/** GET /groups/{id}/matches: Wikidata series candidates; PUT /groups/{id}/match applies one. */
export interface SeriesMatches {
  query: string;
  candidates: MatchCandidate[];
}

export interface SeriesMatchResult {
  external_id: string;
  /** Episodes of the show that Wikidata had a record for. */
  episodes: number;
}

export interface Group {
  id: number;
  kind: GroupKind;
  name: string;
  source: string;
  /** Online record of a series, as on the list items (null = not tried). */
  external_id: string | null;
  /** A franchise whose members are all episodes. */
  series: boolean;
  /** Every member is an episode. */
  episodes: boolean;
  films: FilmCard[];
}

export interface Shift {
  from_id: number;
  to_id: number;
  metric: string;
  from_value: number;
  to_value: number;
  delta: number;
  scaled: number;
  text: string;
}

export interface Era {
  directors: string[];
  film_ids: number[];
  traits: { metric: string; value: number; others: number; scaled: number; text: string }[];
  summary: string;
}

export interface Evolution {
  group: { id: number; kind: GroupKind; name: string; source: string };
  films: (FilmCard & { metrics_full: Record<string, MetricValue> })[];
  pending: FilmCard[];
  series: Record<string, number[]>;
  shifts: Shift[];
  eras: Era[];
  typical: { values: Record<string, { mean: number; min: number; max: number }>; palette: Swatch[] };
}

export interface AtlasPoint {
  key: string;
  kind: "film" | "series";
  /** Film id; for a series, its first episode. */
  id: number;
  label: string;
  year: number | null;
  x: number;
  y: number;
  distinctiveness: number;
  /** Episode count (series only). */
  episodes: number | null;
  /** The show's franchise group, to open its page (series only). */
  group_id: number | null;
  directors: string[];
  franchise: string | null;
  palette: Swatch[];
  nearest: { key: string; similarity: number }[];
}

export interface Atlas {
  points: AtlasPoint[];
  /** Cards of the film-kind points only. */
  films: FilmCard[];
  episodes: { id: number; series: string; title: string; x: number; y: number }[];
  axes: { x: { metric: string; r: number }[]; y: { metric: string; r: number }[] };
  count: number;
  /** Analyzed films and episodes in all. */
  items: number;
  /** "episodes": too few titles for a map, so every episode is placed and a series sits at their centroid. */
  layout: "titles" | "episodes";
}

/** One title (or episode) on the Patterns scatter. `value` is the y measure, `x` the x value (the
 * release year when the chart's x is "year", else the x measure's value). */
export interface TrendPoint {
  id: number;
  title: string;
  year: number | null;
  value: number;
  p10: number | null;
  p90: number | null;
  x: number;
  show: string | null;
  season: number | null;
  episode: number | null;
  episode_title: string | null;
  group_id: number | null;
  directors: string[];
}

export interface Trends {
  metric: string;
  /** "year" or a measure key. */
  x: string;
  points: TrendPoint[];
  /** Only when x is "year"; empty otherwise. */
  decades: { decade: number; n: number; median: number; p25: number; p75: number }[];
  /** Least-squares line of value on x over `n` points; null when there are too few. */
  fit: { n: number; r: number; slope: number; intercept: number } | null;
}

export interface DistinctiveEntry {
  film: FilmCard;
  distinctiveness: number;
  nearest: { id: number; title: string; similarity: number } | null;
}

export interface Distinctive {
  most: DistinctiveEntry[];
  least: DistinctiveEntry[];
  count: number;
}

export interface Library {
  id: number;
  path: string;
  kind: "folder" | "file";
  enabled: boolean;
  reachable: boolean;
  added_at: string;
  last_scan_at: string | null;
  files: number;
  ignored: number;
  offline: number;
}

export interface JobFilm {
  id: number;
  title: string;
  year: number | null;
}

export interface Jobs {
  paused: boolean;
  workers: number;
  scanning: boolean;
  last_scan: {
    finished_at: string;
    libraries: number;
    files: number;
    added: number;
    changed: number;
    moved: number;
    missing: number;
    ignored: number;
    films: number;
    enqueued: number;
    errors: string[];
  } | null;
  now: string;
  films: number;
  counts: { queued: number; running: number; done: number; failed: number; cancelled: number };
  coverage: Partial<Record<Tier, number>>;
  running: { id: number; kind: Tier; film: JobFilm; progress: number | null; attempts: number; updated_at: string }[];
  queued: { id: number; kind: Tier; film: JobFilm; priority: number }[];
  failed: { id: number; kind: Tier; film: JobFilm; error: string; attempts: number; updated_at: string }[];
  throughput: Partial<Record<Tier, { last_hour: number; avg_seconds: number | null }>>;
}

export interface Settings {
  workers: number;
  effective_workers: number;
  deep_auto: boolean;
  min_duration_s: number;
  paused: boolean;
  rescan_minutes: number;
  match_online: boolean;
}

export interface MatchProgress {
  running: boolean;
  total: number;
  done: number;
  matched: number;
  unsure: number;
  error: string | null;
}

export interface MatchCandidate {
  id: string;
  title: string;
  original_title: string | null;
  year: number | null;
  directors: string[];
  description: string;
  kind: string;
  score: number;
  /** Series candidates only: wiki pages naming the show (how well known it is). */
  sitelinks?: number;
  url: string;
}

export interface ReviewRow {
  media_id: number;
  file: string;
  path: string;
  duration: number | null;
  ignored: string | null;
  explanation: string | null;
  film_id: number | null;
  title: string | null;
  year: number | null;
  season: number | null;
  episode: number | null;
  directors: string[];
  provenance: Record<string, string>;
  match: null | { state: "unsure" } | { state: "matched"; id: string; url: string };
}

export interface IgnoredFile {
  id: number;
  path: string;
  name: string;
  reason: string;
  explanation: string;
  duration: number | null;
}

export interface Health {
  version: string;
  ffmpeg: { found: boolean; version: string | null };
  data_dir: string;
  films: number;
  workers: number;
  /** Whether the web app may list folders, and open the system folder dialog, on this computer. */
  folders: { browse: boolean; dialog: boolean };
}

export interface StoragePart {
  key: "database" | "analyses" | "stills" | "other";
  name: string;
  /** Relative to the data folder. */
  path: string;
  bytes: number;
  description: string;
  /** True when deleting it only costs time: Chiaro makes it again. */
  recreatable: boolean;
}

export interface Storage {
  data_dir: string;
  /** How the folder was chosen: the --data-dir flag, CHIARO_DATA_DIR, or the system default. */
  source: "flag" | "env" | "default";
  default_dir: string;
  total_bytes: number;
  parts: StoragePart[];
  libraries: { path: string; kind: "folder" | "file" }[];
  libraries_note: string;
  reveal: { available: boolean; label: string };
  platform: string;
}

export interface FolderListing {
  path: string;
  parent: string | null;
  videos: number;
  folders: { name: string; path: string }[];
  files: { name: string; path: string; size: number }[];
  truncated: boolean;
  places: { name: string; path: string; drive?: boolean }[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(`/api${path}`, {
    ...rest,
    headers: json === undefined ? rest.headers : { "Content-Type": "application/json", ...rest.headers },
    body: json === undefined ? rest.body : JSON.stringify(json),
  });
  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = await res.json();
      message = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

type Opts<T> = Omit<UseQueryOptions<T, Error>, "queryKey" | "queryFn">;

export function useApi<T>(path: string | null, opts?: Opts<T>) {
  return useQuery<T, Error>({
    queryKey: [path],
    queryFn: () => api<T>(path as string),
    enabled: path !== null && (opts?.enabled ?? true),
    ...opts,
  });
}

/** Metric definitions never change while the app runs. */
export function useMetrics() {
  const q = useApi<MetricDef[]>("/metrics", { staleTime: Infinity });
  const byKey: Record<string, MetricDef> = {};
  for (const m of q.data ?? []) byKey[m.key] = m;
  return { list: q.data ?? [], byKey, ready: q.isSuccess };
}

/** Jobs poll quickly while work is happening, slowly when idle. */
export function useJobs() {
  return useApi<Jobs>("/jobs", {
    refetchInterval: (q) => {
      const d = q.state.data;
      return d && (d.counts.running > 0 || d.counts.queued > 0 || d.scanning) ? 2000 : 15000;
    },
  });
}
