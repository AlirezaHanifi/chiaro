-- Initial schema. See specs/001-film-visual-atlas/data-model.md for field semantics.

CREATE TABLE libraries (
    id            INTEGER PRIMARY KEY,
    path          TEXT NOT NULL UNIQUE,
    enabled       INTEGER NOT NULL DEFAULT 1,
    added_at      TEXT NOT NULL,
    last_scan_at  TEXT,
    -- A library can be one film file as well as a folder; removing one keeps its films (enabled = 0).
    kind          TEXT NOT NULL DEFAULT 'folder'
);

CREATE TABLE films (
    id                INTEGER PRIMARY KEY,
    title             TEXT NOT NULL,
    original_title    TEXT,
    sort_title        TEXT NOT NULL,
    year              INTEGER,
    genres            TEXT NOT NULL DEFAULT '[]',
    provenance        TEXT NOT NULL DEFAULT '{}',
    primary_media_id  INTEGER REFERENCES media_files(id) ON DELETE SET NULL,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL,
    -- Episodes of a series, and the online record a film was matched to (e.g. "wikidata:Q123").
    season            INTEGER,
    episode           INTEGER,
    external_id       TEXT,
    -- An episode's own name ("Hello, Ms. Cobel"); films.title stays "Show S01E01".
    episode_title     TEXT
);
CREATE INDEX films_title ON films(sort_title);
CREATE INDEX films_year ON films(year);

CREATE TABLE media_files (
    id                   INTEGER PRIMARY KEY,
    library_id           INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    fingerprint          TEXT NOT NULL UNIQUE,
    path                 TEXT NOT NULL UNIQUE,
    size                 INTEGER NOT NULL,
    mtime                REAL NOT NULL,
    film_id              INTEGER REFERENCES films(id) ON DELETE SET NULL,
    present              INTEGER NOT NULL DEFAULT 1,
    ignored_reason       TEXT,
    force_include        INTEGER NOT NULL DEFAULT 0,
    probe_json           TEXT,
    current_analysis_id  INTEGER REFERENCES analyses(id) ON DELETE SET NULL,
    first_seen_at        TEXT NOT NULL,
    last_seen_at         TEXT NOT NULL
);
CREATE INDEX media_film ON media_files(film_id);

CREATE TABLE groups (
    id          INTEGER PRIMARY KEY,
    kind        TEXT NOT NULL CHECK (kind IN ('franchise', 'director', 'custom')),
    name        TEXT NOT NULL,
    source      TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    -- A series group's online record (e.g. "wikidata:Q101096725"; '' = tried, no clear match).
    external_id TEXT
);
CREATE UNIQUE INDEX groups_kind_name ON groups(kind, name COLLATE NOCASE);

CREATE TABLE group_members (
    group_id  INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    film_id   INTEGER NOT NULL REFERENCES films(id) ON DELETE CASCADE,
    source    TEXT NOT NULL,
    position  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (group_id, film_id)
);
CREATE INDEX group_members_film ON group_members(film_id);

CREATE TABLE analyses (
    id            INTEGER PRIMARY KEY,
    media_id      INTEGER NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
    tier          TEXT NOT NULL CHECK (tier IN ('survey', 'deep')),
    version       INTEGER NOT NULL,
    status        TEXT NOT NULL CHECK (status IN ('done', 'failed')),
    started_at    TEXT NOT NULL,
    finished_at   TEXT,
    elapsed_s     REAL,
    samples       INTEGER,
    crop          TEXT,
    flags         TEXT NOT NULL DEFAULT '[]',
    excluded      TEXT NOT NULL DEFAULT '{}',
    summary_json  TEXT,
    -- Compact float32 vectors for collection-wide insights (see analysis/profile.py):
    hist          BLOB,  -- 200 vocabulary shares
    cell_lab      BLOB,  -- 200 × 3 mean OKLab per cell
    arc           BLOB,  -- 12 brightness values over normalized runtime
    artifact_dir  TEXT,
    error         TEXT,
    UNIQUE (media_id, tier, version)
);

CREATE TABLE measurements (
    analysis_id  INTEGER NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
    metric       TEXT NOT NULL,
    value        REAL,
    p10          REAL,
    p50          REAL,
    p90          REAL,
    PRIMARY KEY (analysis_id, metric)
);

CREATE TABLE jobs (
    id           INTEGER PRIMARY KEY,
    kind         TEXT NOT NULL CHECK (kind IN ('survey', 'deep')),
    media_id     INTEGER NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
    priority     INTEGER NOT NULL DEFAULT 0,
    state        TEXT NOT NULL CHECK (state IN ('queued', 'running', 'done', 'failed', 'cancelled')),
    attempts     INTEGER NOT NULL DEFAULT 0,
    progress     REAL NOT NULL DEFAULT 0,
    lease_until  TEXT,
    error        TEXT,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
);
CREATE INDEX jobs_claim ON jobs(state, priority DESC, id);
-- At most one active (queued/running) job per (kind, media file).
CREATE UNIQUE INDEX jobs_one_active ON jobs(kind, media_id) WHERE state IN ('queued', 'running');

CREATE TABLE settings (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
);
