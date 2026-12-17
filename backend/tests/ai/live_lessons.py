"""Manual helper (not collected by pytest): print AI-generated lesson text stored by a live run.
Lesson text is model output about the catalog, not learner data. Usage: python -m tests.ai.live_lessons DB_PATH"""
from __future__ import annotations

import sqlite3
import sys

con = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
tables = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")]
for t in [x for x in tables if "remed" in x]:
    cols = [r[1] for r in con.execute(f"PRAGMA table_info({t})")]
    print(t, cols)
    for row in con.execute(f"SELECT * FROM {t}"):
        for col, v in zip(cols, row):
            if col == "lesson_md" or (isinstance(v, str) and len(v) > 300 and col not in ("reasoning",)):
                print("---", col, "mentions_gradient=", "gradient" in v.lower(), "mentions_P(A=", "P(A" in v)
                print(v[:1200])
