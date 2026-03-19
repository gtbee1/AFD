"""Core app entrypoint that wires UI and backend route modules."""

import os
import sqlite3
from datetime import datetime, timezone

from flask import Flask, g
from flask_cors import CORS

from backend_routes import register_backend_routes
from ui_routes import register_ui_routes

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "arch.db")
STATIC_DIR = os.path.join(BASE_DIR, "static")


def get_db():
    """Return a per-request SQLite connection with dict rows."""
    if "db" not in g:
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        g.db = conn
    return g.db


def close_db(exc=None):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    """Initialise schema in the SQLite DB."""
    db = sqlite3.connect(DB_PATH)
    db.execute("PRAGMA foreign_keys = ON")
    with open(os.path.join(BASE_DIR, "schema.sql"), "r", encoding="utf-8") as f:
        db.executescript(f.read())
    db.commit()
    db.close()


def rows_to_list(rows):
    return [dict(r) for r in rows]


def row_to_dict(row):
    return dict(row) if row else None


def now_utc():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def create_app():
    app = Flask(__name__, static_folder=STATIC_DIR)
    CORS(app)

    app.teardown_appcontext(close_db)
    register_ui_routes(app, static_dir=STATIC_DIR)
    register_backend_routes(
        app,
        get_db=get_db,
        rows_to_list=rows_to_list,
        row_to_dict=row_to_dict,
        now_utc=now_utc,
    )
    return app


def initialize_database_if_missing():
    if os.path.exists(DB_PATH):
        return

    print("Initialising database from schema.sql ...")
    init_db()

    seed_path = os.path.join(BASE_DIR, "seed.sql")
    if os.path.exists(seed_path):
        print("Loading seed data ...")
        conn = sqlite3.connect(DB_PATH)
        conn.execute("PRAGMA foreign_keys = ON")
        with open(seed_path, "r", encoding="utf-8") as f:
            conn.executescript(f.read())
        conn.commit()
        conn.close()
        print("Seed data loaded.")


app = create_app()


if __name__ == "__main__":
    initialize_database_if_missing()
    print("Starting Flask on http://localhost:5000")
    app.run(debug=True, port=5000)
