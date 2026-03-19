-- Architecture Graph Schema
-- Designed for SQLite; all types are STRING-compatible for Delta Lake migration.
-- To migrate: CREATE TABLE ... AS SELECT * FROM staging_parquet in Unity Catalog.

CREATE TABLE IF NOT EXISTS components_cmdb (
  node_id            TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  node_type          TEXT NOT NULL,  -- component | datastore | broker | gateway | client | external
  platform           TEXT,           -- ECS | Lambda | S3 | RDS | Kafka | etc.
  team               TEXT,
  tier               TEXT,           -- 1 | 2 | 3
  classification     TEXT,           -- public | private | confidential | highly confidential
  pii_classification TEXT,           -- none | PII | PCI
  auth_n             TEXT,           -- mTLS | JWT | IAM | API-key | none
  state_flag         TEXT,           -- new | amend | existing | decomission | future
  slo_ms             INTEGER,
  cmdb_code          TEXT,           -- Atlassian CMDB application code
  description        TEXT,
  created_at         TEXT DEFAULT (datetime('now')),
  updated_at         TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS components_custom (
  node_id            TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  node_type          TEXT NOT NULL,  -- component | datastore | broker | gateway | client | external
  platform           TEXT,           -- ECS | Lambda | S3 | RDS | Kafka | etc.
  team               TEXT,
  tier               TEXT,           -- 1 | 2 | 3
  classification     TEXT,           -- public | private | confidential | highly confidential
  pii_classification TEXT,           -- none | PII | PCI
  auth_n             TEXT,           -- mTLS | JWT | IAM | API-key | none
  state_flag         TEXT,           -- new | amend | existing | decomission | future
  slo_ms             INTEGER,
  cmdb_code          TEXT,           -- If populated, this component becomes read-only.
  description        TEXT,
  created_at         TEXT DEFAULT (datetime('now')),
  updated_at         TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS interfaces (
  interface_id       TEXT PRIMARY KEY,
  component_id       TEXT NOT NULL,          -- FK to component (validated in app code)
  name               TEXT NOT NULL,          -- e.g. "POST /orders", "orders-topic"
  direction          TEXT NOT NULL,          -- inbound | outbound | bidirectional (metadata, not layout)
  role               TEXT NOT NULL DEFAULT 'provider', -- provider | consumer
  protocol           TEXT,                   -- HTTPS | gRPC | SQS/SNS | Kafka | JDBC | S3-API | etc.
  auth_n             TEXT,                   -- mTLS | JWT | IAM | API-key | none
  classification     TEXT,                   -- public | private | confidential | highly confidential
  pii_classification TEXT,                   -- none | PII | PCI
  data_contract      TEXT,
  description        TEXT,
  state_flag         TEXT,                   -- new | amend | existing | decomission | future
  created_at         TEXT DEFAULT (datetime('now')),
  updated_at         TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS flows (
  edge_id                TEXT PRIMARY KEY,
  source_id              TEXT NOT NULL,
  target_id              TEXT NOT NULL,
  source_interface_id    TEXT,              -- FK to interfaces (nullable for backward compat)
  target_interface_id    TEXT,              -- FK to interfaces (nullable for backward compat)
  protocol               TEXT,           -- HTTPS | gRPC | SQS/SNS | Kafka | JDBC | S3-API | etc.
  integration_pattern    TEXT,           -- request-reply | pub-sub | batch | stream | fire-and-forget
  coupling               TEXT,           -- sync | async
  auth_n                 TEXT,           -- mTLS | JWT | IAM | API-key | none
  state_flag             TEXT,           -- new | amend | existing | decomission | future
  encryption             TEXT,           -- TLS1.3 | TLS1.2 | at-rest | none
  classification         TEXT,           -- public | private | confidential | highly confidential
  pii_classification     TEXT,           -- none | PII | PCI
  data_contract          TEXT,
  process_flow_direction TEXT,           -- outbound | inbound | bidirectional
  process_initiator_id   TEXT,           -- node_id of the component that initiates the process step
  data_flow_direction    TEXT,           -- outbound | inbound | bidirectional
  network_control        TEXT,           -- SG | NACL | WAF | VPC-endpoint | none
  compliance_tag         TEXT,           -- PCI | HIPAA | SOC2 | none
  owner_team             TEXT,
  description            TEXT,
  created_at             TEXT DEFAULT (datetime('now')),
  updated_at             TEXT DEFAULT (datetime('now'))
);
