"""Backend API route registration."""

import json
import uuid

from flask import jsonify, request

_layout_table_ok = False
_component_tables_ok = False
_interfaces_table_ok = False

_COMPONENT_COLS = (
    "node_id, name, node_type, platform, team, tier, classification, "
    "pii_classification, auth_n, state_flag, slo_ms, cmdb_code, description, created_at, updated_at"
)

_COMPONENTS_UNION_SQL = f"""
    SELECT {_COMPONENT_COLS}, 'cmdb' AS component_source, 0 AS editable
      FROM components_cmdb
    UNION ALL
    SELECT {_COMPONENT_COLS},
           'custom' AS component_source,
           CASE WHEN cmdb_code IS NULL OR TRIM(cmdb_code) = '' THEN 1 ELSE 0 END AS editable
      FROM components_custom
"""


def _normalize_cmdb_code(value):
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _component_from_row(row):
    if not row:
        return None
    d = dict(row)
    d["editable"] = bool(d.get("editable"))
    return d


def register_backend_routes(app, get_db, rows_to_list, row_to_dict, now_utc):
    def ensure_column(db, table_name, column_name, column_type):
        cols = db.execute(f"PRAGMA table_info({table_name})").fetchall()
        existing = {c[1] for c in cols}
        if column_name not in existing:
            db.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {column_type}")

    def ensure_component_tables(db):
        """Create split component tables and backfill from legacy table when needed."""
        global _component_tables_ok
        if _component_tables_ok:
            return

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS components_cmdb (
              node_id            TEXT PRIMARY KEY,
              name               TEXT NOT NULL,
              node_type          TEXT NOT NULL,
              platform           TEXT,
              team               TEXT,
              tier               TEXT,
              classification     TEXT,
              pii_classification TEXT,
              auth_n             TEXT,
              state_flag         TEXT,
              slo_ms             INTEGER,
              cmdb_code          TEXT,
              description        TEXT,
              created_at         TEXT DEFAULT (datetime('now')),
              updated_at         TEXT DEFAULT (datetime('now'))
            )
            """
        )
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS components_custom (
              node_id            TEXT PRIMARY KEY,
              name               TEXT NOT NULL,
              node_type          TEXT NOT NULL,
              platform           TEXT,
              team               TEXT,
              tier               TEXT,
              classification     TEXT,
              pii_classification TEXT,
              auth_n             TEXT,
              state_flag         TEXT,
              slo_ms             INTEGER,
              cmdb_code          TEXT,
              description        TEXT,
              created_at         TEXT DEFAULT (datetime('now')),
              updated_at         TEXT DEFAULT (datetime('now'))
            )
            """
        )

        legacy_exists = db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='components'"
        ).fetchone()
        if legacy_exists:
            populated = db.execute(
                "SELECT (SELECT COUNT(*) FROM components_cmdb) + (SELECT COUNT(*) FROM components_custom)"
            ).fetchone()[0]
            if populated == 0:
                db.execute(
                    """
                    INSERT INTO components_cmdb ({cols})
                    SELECT {cols} FROM components
                    WHERE cmdb_code IS NOT NULL AND TRIM(cmdb_code) <> ''
                    """.format(cols=_COMPONENT_COLS)
                )
                db.execute(
                    """
                    INSERT INTO components_custom ({cols})
                    SELECT {cols} FROM components
                    WHERE cmdb_code IS NULL OR TRIM(cmdb_code) = ''
                    """.format(cols=_COMPONENT_COLS)
                )

            # Forward-compatible dev migrations for existing DBs.
            ensure_column(db, "components_cmdb", "state_flag", "TEXT")
            ensure_column(db, "components_custom", "state_flag", "TEXT")
            ensure_column(db, "flows", "state_flag", "TEXT")
            ensure_column(db, "flows", "process_initiator_id", "TEXT")

        db.commit()
        _component_tables_ok = True
        ensure_interfaces_table(db)

    def ensure_interfaces_table(db):
        """Create interfaces table and add interface FK columns to flows."""
        global _interfaces_table_ok
        if _interfaces_table_ok:
            return

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS interfaces (
              interface_id       TEXT PRIMARY KEY,
              component_id       TEXT NOT NULL,
              name               TEXT NOT NULL,
              direction          TEXT NOT NULL,
              role               TEXT NOT NULL DEFAULT 'provider',
              protocol           TEXT,
              auth_n             TEXT,
              classification     TEXT,
              pii_classification TEXT,
              data_contract      TEXT,
              description        TEXT,
              state_flag         TEXT,
              created_at         TEXT DEFAULT (datetime('now')),
              updated_at         TEXT DEFAULT (datetime('now'))
            )
            """
        )
        ensure_column(db, "interfaces", "role", "TEXT DEFAULT 'provider'")
        ensure_column(db, "flows", "source_interface_id", "TEXT")
        ensure_column(db, "flows", "target_interface_id", "TEXT")
        db.commit()
        _interfaces_table_ok = True

    def interface_rows_with_component_name(db, where_clause="", params=()):
        ensure_interfaces_table(db)
        return db.execute(
            f"""
            WITH components_all AS ({_COMPONENTS_UNION_SQL})
            SELECT i.*, cn.name AS component_name
              FROM interfaces i
              JOIN components_all cn ON cn.node_id = i.component_id
              {where_clause}
            """,
            params,
        ).fetchall()

    def get_component(db, node_id):
        ensure_component_tables(db)
        row = db.execute(
            f"""
            WITH components_all AS ({_COMPONENTS_UNION_SQL})
            SELECT * FROM components_all WHERE node_id = ?
            """,
            (node_id,),
        ).fetchone()
        return _component_from_row(row)

    def component_exists(db, node_id):
        return get_component(db, node_id) is not None

    def list_component_rows(db):
        ensure_component_tables(db)
        return db.execute(
            f"""
            WITH components_all AS ({_COMPONENTS_UNION_SQL})
            SELECT * FROM components_all ORDER BY name
            """
        ).fetchall()

    def flow_rows_with_names(db, where_clause="", params=()):
        ensure_component_tables(db)
        return db.execute(
            f"""
            WITH components_all AS ({_COMPONENTS_UNION_SQL})
            SELECT e.*,
                   sn.name AS source_name,
                   tn.name AS target_name,
                   pin.name AS process_initiator_name,
                   si.name AS source_interface_name,
                   ti.name AS target_interface_name
              FROM flows e
              JOIN components_all sn ON sn.node_id = e.source_id
              JOIN components_all tn ON tn.node_id = e.target_id
              LEFT JOIN components_all pin ON pin.node_id = e.process_initiator_id
              LEFT JOIN interfaces si ON si.interface_id = e.source_interface_id
              LEFT JOIN interfaces ti ON ti.interface_id = e.target_interface_id
              {where_clause}
            """,
            params,
        ).fetchall()

    # -----------------------------------------------------------------------
    # Components API
    # -----------------------------------------------------------------------
    @app.route("/api/components", methods=["GET"])
    def list_components():
        db = get_db()
        rows = list_component_rows(db)
        return jsonify(rows_to_list(rows))

    @app.route("/api/components/<node_id>", methods=["GET"])
    def get_node(node_id):
        db = get_db()
        node = get_component(db, node_id)
        if not node:
            return jsonify({"error": "Component not found"}), 404

        flows = flow_rows_with_names(
            db,
            "WHERE e.source_id = ? OR e.target_id = ?",
            (node_id, node_id),
        )

        ifaces = interface_rows_with_component_name(
            db,
            "WHERE i.component_id = ? ORDER BY i.name",
            (node_id,),
        )

        node["flows"] = rows_to_list(flows)
        node["interfaces"] = rows_to_list(ifaces)
        return jsonify(node)

    @app.route("/api/components", methods=["POST"])
    def create_node():
        data = request.get_json(silent=True) or {}
        if not data.get("name") or not data.get("node_type"):
            return jsonify({"error": "name and node_type are required"}), 400

        node_id = str(uuid.uuid4())
        ts = now_utc()
        cmdb_code = _normalize_cmdb_code(data.get("cmdb_code"))
        table = "components_cmdb" if cmdb_code else "components_custom"

        db = get_db()
        ensure_component_tables(db)
        db.execute(
            f"""
            INSERT INTO {table}
              (node_id, name, node_type, platform, team, tier, classification,
               pii_classification, auth_n, state_flag, slo_ms, cmdb_code, description,
               created_at, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            """,
            (
                node_id,
                data["name"],
                data["node_type"],
                data.get("platform"),
                data.get("team"),
                data.get("tier"),
                data.get("classification"),
                data.get("pii_classification"),
                data.get("auth_n"),
                data.get("state_flag"),
                data.get("slo_ms"),
                cmdb_code,
                data.get("description"),
                ts,
                ts,
            ),
        )
        db.commit()
        return jsonify(get_component(db, node_id)), 201

    @app.route("/api/components/<node_id>", methods=["PUT"])
    def update_node(node_id):
        db = get_db()
        existing = get_component(db, node_id)
        if not existing:
            return jsonify({"error": "Component not found"}), 404
        if not existing["editable"]:
            return jsonify({"error": "CMDB-backed components are read-only"}), 403

        data = request.get_json(silent=True) or {}
        ts = now_utc()

        merged = {k: existing.get(k) for k in [
            "name",
            "node_type",
            "platform",
            "team",
            "tier",
            "classification",
            "pii_classification",
            "auth_n",
            "state_flag",
            "slo_ms",
            "cmdb_code",
            "description",
        ]}
        merged.update(data)
        merged["cmdb_code"] = _normalize_cmdb_code(merged.get("cmdb_code"))

        if not merged.get("name") or not merged.get("node_type"):
            return jsonify({"error": "name and node_type are required"}), 400

        if merged["cmdb_code"]:
            # Promoting a custom component with CMDB key makes it read-only.
            db.execute(
                """
                INSERT OR REPLACE INTO components_cmdb
                  (node_id, name, node_type, platform, team, tier, classification,
                   pii_classification, auth_n, state_flag, slo_ms, cmdb_code, description,
                   created_at, updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                (
                    node_id,
                    merged["name"],
                    merged["node_type"],
                    merged.get("platform"),
                    merged.get("team"),
                    merged.get("tier"),
                    merged.get("classification"),
                    merged.get("pii_classification"),
                    merged.get("auth_n"),
                    merged.get("state_flag"),
                    merged.get("slo_ms"),
                    merged.get("cmdb_code"),
                    merged.get("description"),
                    existing.get("created_at") or ts,
                    ts,
                ),
            )
            db.execute("DELETE FROM components_custom WHERE node_id = ?", (node_id,))
        else:
            db.execute(
                """
                UPDATE components_custom SET
                  name = ?,
                  node_type = ?,
                  platform = ?,
                  team = ?,
                  tier = ?,
                  classification = ?,
                  pii_classification = ?,
                  auth_n = ?,
                  state_flag = ?,
                  slo_ms = ?,
                  cmdb_code = ?,
                  description = ?,
                  updated_at = ?
                WHERE node_id = ?
                """,
                (
                    merged["name"],
                    merged["node_type"],
                    merged.get("platform"),
                    merged.get("team"),
                    merged.get("tier"),
                    merged.get("classification"),
                    merged.get("pii_classification"),
                    merged.get("auth_n"),
                    merged.get("state_flag"),
                    merged.get("slo_ms"),
                    None,
                    merged.get("description"),
                    ts,
                    node_id,
                ),
            )
        db.commit()
        return jsonify(get_component(db, node_id))

    @app.route("/api/components/<node_id>", methods=["PATCH"])
    def patch_node(node_id):
        """Lightweight patch — only state_flag is supported.
        Works for both CMDB-backed and custom components.
        """
        db = get_db()
        existing = get_component(db, node_id)
        if not existing:
            return jsonify({"error": "Component not found"}), 404

        data = request.get_json(silent=True) or {}
        disallowed = set(data.keys()) - {"state_flag"}
        if disallowed:
            return jsonify({"error": f"PATCH only supports state_flag; unexpected fields: {sorted(disallowed)}"}), 400

        state_flag = data.get("state_flag")
        ts = now_utc()
        table = "components_cmdb" if existing.get("component_source") == "cmdb" else "components_custom"
        db.execute(
            f"UPDATE {table} SET state_flag = ?, updated_at = ? WHERE node_id = ?",
            (state_flag, ts, node_id),
        )
        db.commit()
        return jsonify(get_component(db, node_id))

    @app.route("/api/components/<node_id>", methods=["DELETE"])
    def delete_node(node_id):
        db = get_db()
        existing = get_component(db, node_id)
        if not existing:
            return jsonify({"error": "Component not found"}), 404
        if not existing["editable"]:
            return jsonify({"error": "CMDB-backed components are read-only"}), 403

        flow_count = db.execute(
            "SELECT COUNT(*) FROM flows WHERE source_id = ? OR target_id = ?",
            (node_id, node_id),
        ).fetchone()[0]
        if flow_count > 0:
            return jsonify(
                {
                    "error": (
                        f"Cannot delete component: {flow_count} flow(s) reference it. "
                        "Delete flows first."
                    )
                }
            ), 409

        db.execute("DELETE FROM interfaces WHERE component_id = ?", (node_id,))
        db.execute("DELETE FROM components_custom WHERE node_id = ?", (node_id,))
        db.commit()
        return jsonify({"deleted": node_id})

    # -----------------------------------------------------------------------
    # Flows API
    # -----------------------------------------------------------------------
    @app.route("/api/flows", methods=["GET"])
    def list_flows():
        db = get_db()
        rows = flow_rows_with_names(db, "ORDER BY sn.name, tn.name")
        return jsonify(rows_to_list(rows))

    @app.route("/api/flows/<edge_id>", methods=["GET"])
    def get_edge(edge_id):
        db = get_db()
        rows = flow_rows_with_names(db, "WHERE e.edge_id = ?", (edge_id,))
        if not rows:
            return jsonify({"error": "Flow not found"}), 404
        return jsonify(row_to_dict(rows[0]))

    @app.route("/api/flows", methods=["POST"])
    def create_edge():
        data = request.get_json(silent=True) or {}
        if not data.get("source_id") or not data.get("target_id"):
            return jsonify({"error": "source_id and target_id are required"}), 400
        if not data.get("coupling"):
            return jsonify({"error": "coupling is required"}), 400

        db = get_db()
        ensure_component_tables(db)
        for fk_field, fk_id in [
            ("source_id", data["source_id"]),
            ("target_id", data["target_id"]),
        ]:
            if not component_exists(db, fk_id):
                return jsonify({"error": f"{fk_field} '{fk_id}' does not exist"}), 400

        process_initiator_id = data.get("process_initiator_id")
        if process_initiator_id is not None:
            if not component_exists(db, process_initiator_id):
                return jsonify({"error": f"process_initiator_id '{process_initiator_id}' does not exist"}), 400
            if process_initiator_id not in {data["source_id"], data["target_id"]}:
                return jsonify({"error": "process_initiator_id must be either source_id or target_id"}), 400

        source_interface_id = data.get("source_interface_id")
        target_interface_id = data.get("target_interface_id")
        if source_interface_id:
            si = db.execute("SELECT component_id FROM interfaces WHERE interface_id = ?", (source_interface_id,)).fetchone()
            if not si:
                return jsonify({"error": f"source_interface_id '{source_interface_id}' does not exist"}), 400
            if si["component_id"] != data["source_id"]:
                return jsonify({"error": "source_interface_id must belong to the source component"}), 400
        if target_interface_id:
            ti = db.execute("SELECT component_id FROM interfaces WHERE interface_id = ?", (target_interface_id,)).fetchone()
            if not ti:
                return jsonify({"error": f"target_interface_id '{target_interface_id}' does not exist"}), 400
            if ti["component_id"] != data["target_id"]:
                return jsonify({"error": "target_interface_id must belong to the target component"}), 400

        edge_id = str(uuid.uuid4())
        ts = now_utc()
        db.execute(
            """
            INSERT INTO flows
              (edge_id, source_id, target_id,
               source_interface_id, target_interface_id,
               protocol, integration_pattern, coupling,
               auth_n, state_flag, encryption, classification, pii_classification, data_contract,
               process_flow_direction, process_initiator_id, data_flow_direction,
               network_control, compliance_tag, owner_team, description,
               created_at, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            """,
            (
                edge_id,
                data["source_id"],
                data["target_id"],
                source_interface_id,
                target_interface_id,
                data.get("protocol"),
                data.get("integration_pattern"),
                data["coupling"],
                data.get("auth_n"),
                data.get("state_flag"),
                data.get("encryption"),
                data.get("classification"),
                data.get("pii_classification"),
                data.get("data_contract"),
                data.get("process_flow_direction"),
                process_initiator_id,
                data.get("data_flow_direction"),
                data.get("network_control"),
                data.get("compliance_tag"),
                data.get("owner_team"),
                data.get("description"),
                ts,
                ts,
            ),
        )
        db.commit()
        return get_edge(edge_id)

    @app.route("/api/flows/<edge_id>", methods=["PUT"])
    def update_edge(edge_id):
        db = get_db()
        ensure_component_tables(db)
        existing = db.execute("SELECT * FROM flows WHERE edge_id = ?", (edge_id,)).fetchone()
        if not existing:
            return jsonify({"error": "Flow not found"}), 404

        data = request.get_json(silent=True) or {}
        ts = now_utc()

        for fk_field, key in [("source_id", "source_id"), ("target_id", "target_id")]:
            fk_id = data.get(key)
            if fk_id and not component_exists(db, fk_id):
                return jsonify({"error": f"{fk_field} '{fk_id}' does not exist"}), 400

        source_id = data.get("source_id") or existing["source_id"]
        target_id = data.get("target_id") or existing["target_id"]
        process_initiator_id = data.get("process_initiator_id") if "process_initiator_id" in data else existing["process_initiator_id"]

        if process_initiator_id is not None:
            if not component_exists(db, process_initiator_id):
                return jsonify({"error": f"process_initiator_id '{process_initiator_id}' does not exist"}), 400
            if process_initiator_id not in {source_id, target_id}:
                return jsonify({"error": "process_initiator_id must be either source_id or target_id"}), 400

        source_interface_id = data.get("source_interface_id") if "source_interface_id" in data else existing["source_interface_id"]
        target_interface_id = data.get("target_interface_id") if "target_interface_id" in data else existing["target_interface_id"]
        if source_interface_id:
            si = db.execute("SELECT component_id FROM interfaces WHERE interface_id = ?", (source_interface_id,)).fetchone()
            if not si:
                return jsonify({"error": f"source_interface_id '{source_interface_id}' does not exist"}), 400
            if si["component_id"] != source_id:
                return jsonify({"error": "source_interface_id must belong to the source component"}), 400
        if target_interface_id:
            ti = db.execute("SELECT component_id FROM interfaces WHERE interface_id = ?", (target_interface_id,)).fetchone()
            if not ti:
                return jsonify({"error": f"target_interface_id '{target_interface_id}' does not exist"}), 400
            if ti["component_id"] != target_id:
                return jsonify({"error": "target_interface_id must belong to the target component"}), 400

        db.execute(
            """
            UPDATE flows SET
              source_id = COALESCE(?, source_id),
              target_id = COALESCE(?, target_id),
              source_interface_id = ?,
              target_interface_id = ?,
              protocol = ?,
              integration_pattern = ?,
              coupling = COALESCE(?, coupling),
              auth_n = ?,
              state_flag = ?,
              encryption = ?,
              classification = ?,
              pii_classification = ?,
              data_contract = ?,
              process_flow_direction = ?,
              process_initiator_id = ?,
              data_flow_direction = ?,
              network_control = ?,
              compliance_tag = ?,
              owner_team = ?,
              description = ?,
              updated_at = ?
            WHERE edge_id = ?
            """,
            (
                data.get("source_id"),
                data.get("target_id"),
                source_interface_id,
                target_interface_id,
                data.get("protocol"),
                data.get("integration_pattern"),
                data.get("coupling"),
                data.get("auth_n"),
                data.get("state_flag"),
                data.get("encryption"),
                data.get("classification"),
                data.get("pii_classification"),
                data.get("data_contract"),
                data.get("process_flow_direction"),
                process_initiator_id,
                data.get("data_flow_direction"),
                data.get("network_control"),
                data.get("compliance_tag"),
                data.get("owner_team"),
                data.get("description"),
                ts,
                edge_id,
            ),
        )
        db.commit()
        return get_edge(edge_id)

    @app.route("/api/flows/<edge_id>", methods=["DELETE"])
    def delete_edge(edge_id):
        db = get_db()
        if not db.execute("SELECT 1 FROM flows WHERE edge_id = ?", (edge_id,)).fetchone():
            return jsonify({"error": "Flow not found"}), 404
        db.execute("DELETE FROM flows WHERE edge_id = ?", (edge_id,))
        db.commit()
        return jsonify({"deleted": edge_id})

    # -----------------------------------------------------------------------
    # Interfaces API
    # -----------------------------------------------------------------------
    @app.route("/api/interfaces", methods=["GET"])
    def list_interfaces():
        db = get_db()
        component_id = request.args.get("component_id")
        if component_id:
            rows = interface_rows_with_component_name(
                db, "WHERE i.component_id = ? ORDER BY i.name", (component_id,)
            )
        else:
            rows = interface_rows_with_component_name(db, "ORDER BY cn.name, i.name")
        return jsonify(rows_to_list(rows))

    @app.route("/api/interfaces/<interface_id>", methods=["GET"])
    def get_interface(interface_id):
        db = get_db()
        rows = interface_rows_with_component_name(
            db, "WHERE i.interface_id = ?", (interface_id,)
        )
        if not rows:
            return jsonify({"error": "Interface not found"}), 404
        return jsonify(row_to_dict(rows[0]))

    @app.route("/api/interfaces", methods=["POST"])
    def create_interface():
        data = request.get_json(silent=True) or {}
        if not data.get("component_id"):
            return jsonify({"error": "component_id is required"}), 400
        if not data.get("name"):
            return jsonify({"error": "name is required"}), 400
        if not data.get("direction"):
            return jsonify({"error": "direction is required"}), 400

        db = get_db()
        ensure_interfaces_table(db)
        if not component_exists(db, data["component_id"]):
            return jsonify({"error": f"component_id '{data['component_id']}' does not exist"}), 400

        interface_id = str(uuid.uuid4())
        ts = now_utc()
        db.execute(
            """
            INSERT INTO interfaces
              (interface_id, component_id, name, direction, role, protocol, auth_n,
               classification, pii_classification, data_contract, description,
               state_flag, created_at, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            """,
            (
                interface_id,
                data["component_id"],
                data["name"],
                data["direction"],
                data.get("role", "provider"),
                data.get("protocol"),
                data.get("auth_n"),
                data.get("classification"),
                data.get("pii_classification"),
                data.get("data_contract"),
                data.get("description"),
                data.get("state_flag"),
                ts,
                ts,
            ),
        )
        db.commit()
        return get_interface(interface_id)

    @app.route("/api/interfaces/<interface_id>", methods=["PUT"])
    def update_interface(interface_id):
        db = get_db()
        ensure_interfaces_table(db)
        existing = db.execute(
            "SELECT * FROM interfaces WHERE interface_id = ?", (interface_id,)
        ).fetchone()
        if not existing:
            return jsonify({"error": "Interface not found"}), 404

        data = request.get_json(silent=True) or {}
        ts = now_utc()

        component_id = data.get("component_id") or existing["component_id"]
        if component_id != existing["component_id"]:
            if not component_exists(db, component_id):
                return jsonify({"error": f"component_id '{component_id}' does not exist"}), 400

        db.execute(
            """
            UPDATE interfaces SET
              component_id = ?,
              name = COALESCE(?, name),
              direction = COALESCE(?, direction),
              role = COALESCE(?, role),
              protocol = ?,
              auth_n = ?,
              classification = ?,
              pii_classification = ?,
              data_contract = ?,
              description = ?,
              state_flag = ?,
              updated_at = ?
            WHERE interface_id = ?
            """,
            (
                component_id,
                data.get("name"),
                data.get("direction"),
                data.get("role"),
                data.get("protocol"),
                data.get("auth_n"),
                data.get("classification"),
                data.get("pii_classification"),
                data.get("data_contract"),
                data.get("description"),
                data.get("state_flag"),
                ts,
                interface_id,
            ),
        )
        db.commit()
        return get_interface(interface_id)

    @app.route("/api/interfaces/<interface_id>", methods=["DELETE"])
    def delete_interface(interface_id):
        db = get_db()
        ensure_interfaces_table(db)
        if not db.execute("SELECT 1 FROM interfaces WHERE interface_id = ?", (interface_id,)).fetchone():
            return jsonify({"error": "Interface not found"}), 404

        flow_count = db.execute(
            "SELECT COUNT(*) FROM flows WHERE source_interface_id = ? OR target_interface_id = ?",
            (interface_id, interface_id),
        ).fetchone()[0]
        if flow_count > 0:
            return jsonify(
                {"error": f"Cannot delete interface: {flow_count} flow(s) reference it. Remove interface from flows first."}
            ), 409

        db.execute("DELETE FROM interfaces WHERE interface_id = ?", (interface_id,))
        db.commit()
        return jsonify({"deleted": interface_id})

    # -----------------------------------------------------------------------
    # Layout persistence API
    # -----------------------------------------------------------------------
    def ensure_layout_table(db):
        """Create diagram_layouts if it does not exist. Safe on every request."""
        global _layout_table_ok
        if not _layout_table_ok:
            db.execute(
                """
                CREATE TABLE IF NOT EXISTS diagram_layouts (
                    key        TEXT PRIMARY KEY,
                    positions  TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            db.commit()
            _layout_table_ok = True

    @app.route("/api/layout", methods=["GET"])
    def get_layout():
        key = request.args.get("key", "default")
        db = get_db()
        ensure_layout_table(db)
        row = db.execute(
            "SELECT positions FROM diagram_layouts WHERE key = ?", (key,)
        ).fetchone()
        if not row:
            return jsonify({"positions": {}})
        try:
            positions = json.loads(row["positions"])
        except Exception:
            positions = {}
        return jsonify({"positions": positions})

    @app.route("/api/layout", methods=["POST"])
    def save_layout_api():
        data = request.get_json(silent=True) or {}
        key = data.get("key", "default")
        positions = data.get("positions", {})
        if not isinstance(positions, dict):
            return jsonify({"error": "positions must be an object"}), 400

        ts = now_utc()
        db = get_db()
        ensure_layout_table(db)
        db.execute(
            """
            INSERT INTO diagram_layouts (key, positions, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET positions = excluded.positions,
                                           updated_at = excluded.updated_at
            """,
            (key, json.dumps(positions), ts),
        )
        db.commit()
        return jsonify({"key": key, "updated_at": ts})

    @app.route("/api/layout", methods=["DELETE"])
    def delete_layout_api():
        key = request.args.get("key", "default")
        db = get_db()
        ensure_layout_table(db)
        db.execute("DELETE FROM diagram_layouts WHERE key = ?", (key,))
        db.commit()
        return jsonify({"deleted": key})

    # -----------------------------------------------------------------------
    # Graph API
    # -----------------------------------------------------------------------
    @app.route("/api/graph", methods=["GET"])
    def get_graph():
        """
        Return a subgraph centred on a node up to N hops.
        If no center specified, return the entire graph.
        """
        center_id = request.args.get("center")
        depth = int(request.args.get("depth", 1))
        db = get_db()
        ensure_component_tables(db)

        if not center_id:
            components = rows_to_list(list_component_rows(db))
            flows = rows_to_list(flow_rows_with_names(db))
            ifaces = rows_to_list(interface_rows_with_component_name(db, "ORDER BY i.name"))
            return jsonify({"components": components, "flows": flows, "interfaces": ifaces})

        if not component_exists(db, center_id):
            return jsonify({"error": "Center component not found"}), 404

        visited_components = {center_id}
        frontier = {center_id}
        collected_flows = []

        for _ in range(depth):
            if not frontier:
                break
            placeholders = ",".join("?" * len(frontier))
            rows = flow_rows_with_names(
                db,
                f"WHERE e.source_id IN ({placeholders}) OR e.target_id IN ({placeholders})",
                list(frontier) * 2,
            )

            new_frontier = set()
            for row in rows:
                d = dict(row)
                collected_flows.append(d)
                for nid in (d["source_id"], d["target_id"]):
                    if nid not in visited_components:
                        visited_components.add(nid)
                        new_frontier.add(nid)
            frontier = new_frontier

        seen_edge_ids = set()
        unique_flows = []
        for e in collected_flows:
            if e["edge_id"] not in seen_edge_ids:
                seen_edge_ids.add(e["edge_id"])
                unique_flows.append(e)

        placeholders = ",".join("?" * len(visited_components))
        rows = db.execute(
            f"""
            WITH components_all AS ({_COMPONENTS_UNION_SQL})
            SELECT * FROM components_all WHERE node_id IN ({placeholders})
            """,
            list(visited_components),
        ).fetchall()
        components = rows_to_list(rows)

        iface_placeholders = ",".join("?" * len(visited_components))
        iface_rows = interface_rows_with_component_name(
            db,
            f"WHERE i.component_id IN ({iface_placeholders}) ORDER BY i.name",
            list(visited_components),
        )
        ifaces = rows_to_list(iface_rows)

        return jsonify({"components": components, "flows": unique_flows, "interfaces": ifaces, "center": center_id})
