# Architecture Flow Diagram

Enterprise architecture metadata tool with:
- Flask backend
- SQLite persistence
- Vanilla JS frontend
- Embedded draw.io canvas (`embed.diagrams.net`) for diagram rendering/editing

## 1. Build And Deploy

### Prerequisites

- Python: `3.10+` recommended (`3.8+` minimum for Flask 3)
- OS: Windows/macOS/Linux
- Browser access to `https://embed.diagrams.net` (required for draw.io iframe)
- VS Code (recommended)

### VS Code setup (recommended)

Install:
- `ms-python.python` (Python extension)

Optional but useful:
- `ms-python.vscode-pylance`

Then in VS Code:
1. Open folder `Architecture Flow Diagram`.
2. Create virtual env: `python -m venv .venv`.
3. Select interpreter: `.venv` in the Command Palette (`Python: Select Interpreter`).
4. Install dependencies: `pip install -r requirements.txt`.

### Local run

```bash
# from repo root
python -m venv .venv

# Windows PowerShell
.venv\Scripts\Activate.ps1

# macOS/Linux
source .venv/bin/activate

pip install -r requirements.txt
python app.py
```

Open `http://localhost:5000`.

### What is created on first run

- `arch.db` in repo root (if missing)
- schema from `schema.sql`
- seed data from `seed.sql` (if present)

To reset local data, stop app, delete `arch.db`, start app again.

### Dependencies

Python packages (`requirements.txt`):
- `requirements.txt` is the Python dependency manifest for this project. `pip install -r requirements.txt` reads this file and installs the exact package set needed by the app.
- `flask`
- `flask-cors`

External runtime dependency:
- draw.io embed service: `https://embed.diagrams.net`

Notes:
- There is no separate draw.io npm package in this app. The diagram is loaded through an iframe URL.
- If your network blocks `embed.diagrams.net`, the app will fall back to text mode (limited diagram UX).

### Production deployment notes

Current `app.py` runs Flask with `debug=True` for development. For production:
1. Run with a production WSGI server (for example `waitress` on Windows or `gunicorn` on Linux).
2. Set `debug=False`.
3. Place app behind HTTPS reverse proxy.
4. Persist/backup `arch.db` or replace SQLite with managed DB.

## 2. Code Structure And Flow

### Repository structure

```text
.
|- app.py
|- backend_routes.py
|- ui_routes.py
|- schema.sql
|- seed.sql
|- requirements.txt
|- static/
|  |- index.html
|  |- custom.css
|  |- form-constants.js
|  |- form-utils.js
|  |- views.js
`- docs/
```

### Backend module responsibilities

- `app.py`
   - Creates Flask app and DB connection helpers.
   - Registers route modules.
   - Initializes DB and seed data if DB file is missing.
- `ui_routes.py`
   - Serves `static/index.html` at `/`.
- `backend_routes.py`
   - All JSON APIs under `/api/*`.
   - Component split model (`components_cmdb`, `components_custom`) and `editable` behavior.
   - Flow CRUD, graph projection, and layout persistence.

### Frontend module responsibilities

- `static/index.html`
   - Main shell and diagram controls.
   - draw.io postMessage integration.
   - Graph loading, layout mode/browse mode switching.
   - Edge attachment and routing logic for auto-reattach.
- `static/custom.css`
   - App layout and component styling.
- `static/form-constants.js`
   - Dropdown options and field enums.
- `static/form-utils.js`
   - Create/edit/delete forms for components and flows.
- `static/views.js`
   - View registry (topology/security/data/protocol) and style mappings.

### Runtime flow (end-to-end)

1. Browser requests `/`.
2. `ui_routes.py` returns `static/index.html`.
3. Frontend boots and loads:
    - `form-constants.js`
    - `form-utils.js`
    - `views.js`
4. Frontend calls:
    - `GET /api/layout` (saved positions/routes)
    - `GET /api/graph` (components + flows)
5. Frontend builds mxGraph XML and sends it to draw.io iframe.
6. User actions:
    - select nodes/flows -> detail panel via API calls
    - edit forms -> `POST`/`PUT`/`PATCH`/`DELETE` APIs
    - layout actions -> export XML from draw.io, recompute routes, persist via `/api/layout`

### Diagram layout persistence

Layouts (component positions and edge routes) are saved to the `diagram_layouts` table in `arch.db` via `/api/layout`. Each layout is keyed by a combination of view context (full graph, or center node + hop depth), so different subgraph views maintain independent layouts.

**How it works:**
1. Switch to **Layout mode** using the toggle button.
2. Drag components to desired positions in the draw.io canvas.
3. Click **Save Layout** to persist positions to the database.
4. Click **Reset Layout** to clear saved positions and revert to the auto-computed circular layout.

**Multi-user behaviour:** Layouts are stored in `arch.db` (SQLite). If multiple users share the same `arch.db` file (e.g. on a shared drive or central server), layout changes are visible to all users on their next reload. If each user runs a local copy, layouts are isolated per user. `arch.db` is excluded from git (`.gitignore`), so layouts are not version-controlled.

### Data model flow

- Components can exist in:
   - `components_cmdb` (CMDB-backed)
   - `components_custom` (user-managed)
- Unified component reads are done with a SQL `UNION ALL` (`components_all`) in `backend_routes.py`.
- `flows` reference component `node_id` values.
- Interfaces define named endpoints on components (e.g. `POST /orders`, `order-events-consumer`). Flows connect to interfaces rather than directly to components.
- `/api/graph` returns either:
   - full graph, or
   - center/depth subgraph using hop expansion.

### API surface summary

Components:
- `GET /api/components`
- `GET /api/components/<node_id>`
- `POST /api/components`
- `PUT /api/components/<node_id>`
- `PATCH /api/components/<node_id>` (currently `state_flag` patch)
- `DELETE /api/components/<node_id>`

Flows:
- `GET /api/flows`
- `GET /api/flows/<edge_id>`
- `POST /api/flows`
- `PUT /api/flows/<edge_id>`
- `DELETE /api/flows/<edge_id>`

Layout:
- `GET /api/layout?key=<layout-key>`
- `POST /api/layout`
- `DELETE /api/layout?key=<layout-key>`

Graph:
- `GET /api/graph`
- `GET /api/graph?center=<node_id>&depth=<n>`

## Databricks migration note

There are migration notes in comments in `app.py` and `static/index.html`.
They outline replacing SQLite connection/auth/deployment for Databricks-hosted scenarios.
