"""SQLite connection and schema. One connection per unit of work, never shared across threads."""
from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

BUSY_TIMEOUT_MS = 5000

SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    created_at REAL NOT NULL,
    last_active_at REAL NOT NULL,
    mode TEXT NOT NULL DEFAULT 'diagnose',
    llm_mode TEXT NOT NULL,
    state TEXT NOT NULL,
    target_concept_id TEXT,
    language TEXT NOT NULL DEFAULT 'en',
    persona TEXT,
    catalog_id TEXT
);
CREATE INDEX IF NOT EXISTS ix_sessions_last_active ON sessions(last_active_at);
CREATE TABLE IF NOT EXISTS chunks (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    page INTEGER NOT NULL,
    char_start INTEGER NOT NULL,
    char_end INTEGER NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (session_id, id)
);
CREATE TABLE IF NOT EXISTS concepts (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    definition TEXT NOT NULL,
    prerequisite_ids TEXT NOT NULL,
    source_refs TEXT NOT NULL,
    sourced INTEGER NOT NULL,
    origin TEXT NOT NULL,
    ai_generated INTEGER NOT NULL,
    PRIMARY KEY (session_id, id)
);
CREATE TABLE IF NOT EXISTS removed_edges (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    target TEXT NOT NULL,
    reason TEXT NOT NULL,
    PRIMARY KEY (session_id, source, target)
);
CREATE TABLE IF NOT EXISTS learner_concept_state (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    concept_id TEXT NOT NULL,
    self_rating INTEGER,
    mastery REAL NOT NULL,
    independent_observations INTEGER NOT NULL DEFAULT 0,
    confidence_mean REAL,
    last_independent_at REAL,
    independent_correct INTEGER NOT NULL DEFAULT 0,
    calibration TEXT,
    PRIMARY KEY (session_id, concept_id)
);
CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    concept_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    template_id TEXT,
    prompt TEXT NOT NULL,
    params TEXT NOT NULL,
    expected TEXT NOT NULL,
    independent INTEGER NOT NULL,
    hints TEXT NOT NULL,
    loop INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS responses (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    answer TEXT,
    dont_know INTEGER NOT NULL,
    reasoning TEXT NOT NULL,
    confidence INTEGER,
    step_fields TEXT NOT NULL,
    hints_used INTEGER NOT NULL DEFAULT 0,
    assistance TEXT NOT NULL,
    claims TEXT NOT NULL,
    graded TEXT NOT NULL,
    conflicts TEXT NOT NULL DEFAULT '[]',
    pattern TEXT,
    body TEXT,
    created_at REAL NOT NULL,
    UNIQUE (session_id, item_id)
);
CREATE TABLE IF NOT EXISTS diagnoses (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    status TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS instruction_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    concept_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    loop INTEGER NOT NULL,
    at REAL NOT NULL,
    transition_applied INTEGER NOT NULL DEFAULT 0,
    UNIQUE (session_id, concept_id, kind, loop)
);
CREATE TABLE IF NOT EXISTS remediations (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    loop INTEGER NOT NULL,
    data TEXT NOT NULL,
    created_at REAL NOT NULL,
    UNIQUE (session_id, loop)
);
CREATE TABLE IF NOT EXISTS mastery_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    concept_id TEXT NOT NULL,
    mastery REAL NOT NULL,
    observations INTEGER NOT NULL,
    at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS model_usage (
    scope TEXT PRIMARY KEY,
    count INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS concept_mappings (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    concept_id TEXT NOT NULL,
    status TEXT NOT NULL,
    catalog_id TEXT,
    canonical_concept_id TEXT,
    confidence REAL NOT NULL,
    candidates TEXT NOT NULL,
    evidence TEXT NOT NULL,
    reasons TEXT NOT NULL,
    confirmed INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (session_id, concept_id)
);
CREATE TABLE IF NOT EXISTS teachbacks (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    feedback TEXT NOT NULL,
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_teachbacks_session ON teachbacks(session_id);
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    stage TEXT,
    progress REAL NOT NULL DEFAULT 0,
    error_code TEXT,
    fallback_used INTEGER NOT NULL DEFAULT 0,
    truncated INTEGER NOT NULL DEFAULT 0,
    used_chars INTEGER NOT NULL DEFAULT 0,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL
);
"""


def connect(path: str | Path, busy_timeout_ms: int = BUSY_TIMEOUT_MS) -> sqlite3.Connection:
    conn = sqlite3.connect(str(path), timeout=busy_timeout_ms / 1000)
    conn.row_factory = sqlite3.Row
    conn.execute(f"PRAGMA busy_timeout = {int(busy_timeout_ms)}")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def unit_of_work(path: str | Path) -> Iterator[sqlite3.Connection]:
    """Open a connection, commit on success, roll back on error, always close."""
    conn = connect(path)
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def migrate(path: str | Path) -> None:
    p = Path(str(path))
    if p.parent and not p.parent.exists():
        p.parent.mkdir(parents=True, exist_ok=True)
    conn = connect(path)
    try:
        conn.executescript(SCHEMA)
        scols = {r["name"] for r in conn.execute("PRAGMA table_info(sessions)")}
        if "persona" not in scols:  # databases created before the demo personas existed
            conn.execute("ALTER TABLE sessions ADD COLUMN persona TEXT")
        if "catalog_id" not in scols:  # databases created before concept mapping existed
            conn.execute("ALTER TABLE sessions ADD COLUMN catalog_id TEXT")
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(items)")}
        if "loop" not in cols:  # databases created before the loop column existed
            conn.execute("ALTER TABLE items ADD COLUMN loop INTEGER NOT NULL DEFAULT 0")
        lcols = {r["name"] for r in conn.execute("PRAGMA table_info(learner_concept_state)")}
        for col, ddl in (("independent_correct", "INTEGER NOT NULL DEFAULT 0"), ("calibration", "TEXT")):
            if col not in lcols:
                conn.execute(f"ALTER TABLE learner_concept_state ADD COLUMN {col} {ddl}")
        jcols = {r["name"] for r in conn.execute("PRAGMA table_info(jobs)")}
        for col in ("truncated", "used_chars"):
            if col not in jcols:
                conn.execute(f"ALTER TABLE jobs ADD COLUMN {col} INTEGER NOT NULL DEFAULT 0")
        rcols = {r["name"] for r in conn.execute("PRAGMA table_info(responses)")}
        for col, ddl in (("conflicts", "TEXT NOT NULL DEFAULT '[]'"), ("pattern", "TEXT"), ("body", "TEXT")):
            if col not in rcols:
                conn.execute(f"ALTER TABLE responses ADD COLUMN {col} {ddl}")
        conn.commit()
    finally:
        conn.close()
