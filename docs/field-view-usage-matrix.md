# Field View Usage Matrix

This reference lists the fields captured for components and flows and whether each field is used directly by one of the four current diagram views. These views are customisable and extensible:

- `Default (topology)`
- `Security posture`
- `Data flow & classification`
- `Protocol / integration type`

Notes:

- `Used` means the field affects diagram rendering in that view: node/edge color, edge label, dash style, arrow direction, or whether a component/flow appears connected.
- Fields that are only shown in the right-hand detail panel or edit forms are marked as not used by the view.
- `Yes*` means conditional usage (fallback or secondary rule).
- Flow connectivity is view-agnostic (`source_id`/`target_id` in all views), while arrow direction in Security view now prefers process semantics (`process_flow_direction` or `process_initiator_id`) and falls back to `data_flow_direction`.
- Fields with **styled values** drive node/edge colour in the relevant view.  Unrecognised values fall back to a neutral grey style.  The authoritative value→style mappings are the named constants at the top of `static/views.js` (`AUTH_NODE_STYLES`, `CLASSIFICATION_NODE_STYLES`, `NODE_TYPE_STYLES`, `PROTOCOL_EDGE_STYLES`, etc.).  Form dropdown lists live in the matching arrays in `static/index.html` (`PROTOCOLS`, `PATTERNS`, `COUPLINGS`, `ENCRYPTIONS`, `FLOW_DIRS`, `NET_CTRL`, `COMPLIANCE`).  **Adding a new recognised value requires updating both.**

## Components

| Field | Captured | Default | Security posture | Data flow & classification | Protocol / integration type | Notes |
|---|---|---|---|---|---|---|
| `node_id` | Yes |  |  |  |  | Identifier only |
| `name` | Yes | Yes | Yes | Yes | Yes |  |
| `node_type` | Yes |  |  |  | Yes | Styled values: `broker`, `datastore`, `gateway`; others → grey fallback. Defined in `NODE_TYPE_STYLES` in `views.js` |
| `platform` | Yes |  |  |  |  | Detail/edit only |
| `team` | Yes |  |  |  |  | Detail/edit only |
| `tier` | Yes |  |  |  |  | Detail/edit only |
| `classification` | Yes |  |  | Yes |  | Data classification of the component (based on most sensitive data it stores/processes). Values: `public`, `private`, `confidential`, `highly confidential`. Styled by `CLASSIFICATION_NODE_STYLES` in `views.js` |
| `pii_classification` | Yes |  |  |  |  | Captured but not used in current views |
| `auth_n` | Yes |  | Yes |  |  | Values: `mTLS`, `IAM`, `JWT`, `API-key`. Styled by `AUTH_NODE_STYLES` in `views.js` |
| `state_flag` | Yes | Yes |  |  |  | Values: `new`, `amend`, `existing`, `decomission`, `future`. Normalised and styled by `normalizeStateFlag()` / `stateNodeStyle()` in `views.js` |
| `slo_ms` | Yes |  |  |  |  | Detail/edit only |
| `cmdb_code` | Yes | Yes | Yes | Yes | Yes |  |
| `description` | Yes |  |  |  |  | Detail/edit only |
| `created_at` | Auto |  |  |  |  | Audit/detail only |
| `updated_at` | Auto |  |  |  |  | Audit/detail only |

## Flows

| Field | Captured | Default | Security posture | Data flow & classification | Protocol / integration type | Notes |
|---|---|---|---|---|---|---|
| `edge_id` | Yes |  |  |  |  | Identifier only |
| `source_id` | Yes | Yes | Yes | Yes | Yes |  |
| `target_id` | Yes | Yes | Yes | Yes | Yes |  |
| `protocol` | Yes | Yes |  |  | Yes | Styled values: `HTTPS`, `gRPC`, `SQS/SNS`, `Kafka`, `JDBC`, `S3-API`; others → grey. Defined in `PROTOCOL_EDGE_STYLES` in `views.js`; form list in `PROTOCOLS` in `index.html` |
| `integration_pattern` | Yes | Yes* |  |  |  | Used as default-view label fallback when protocol is empty. Values: `request-reply`, `pub-sub`, `batch`, `stream`, `fire-and-forget`. Defined in `PATTERNS` in `index.html` |
| `coupling` | Yes |  |  |  |  | Values: `sync`, `async`. Defined in `COUPLINGS` in `index.html`. Not used in current views |
| `auth_n` | Yes |  | Yes |  |  | Same values as component `auth_n`; styled by `AUTH_EDGE_STYLES` in `views.js` |
| `state_flag` | Yes | Yes |  |  |  | Same values as component `state_flag`; styled by `stateEdgeStyle()` in `views.js` |
| `encryption` | Yes |  | Yes |  |  | Values: `TLS1.3`, `TLS1.2`, `at-rest`, `none`. Defined in `ENCRYPTIONS` in `index.html` |
| `classification` | Yes |  |  | Yes |  | Data classification of the transmitted data across the flow. Same values as component `classification`; styled by `CLASSIFICATION_EDGE_STYLES` in `views.js` |
| `pii_classification` | Yes |  |  |  |  | Captured but not used in current views |
| `data_contract` | Yes |  |  |  |  | Detail/edit only |
| `process_flow_direction` | Yes |  | Yes |  |  | Values: `outbound`, `inbound`, `bidirectional`. Defined in `FLOW_DIRS` in `index.html` |
| `process_initiator_id` | Yes |  | Yes |  |  | Security view infers arrow direction when `process_flow_direction` is blank; value must equal `source_id` or `target_id` of the flow |
| `data_flow_direction` | Yes | Yes | Yes* | Yes | Yes | Values: `outbound`, `inbound`, `bidirectional`. Defined in `FLOW_DIRS` in `index.html` |
| `network_control` | Yes |  |  |  |  | Detail/edit only. Values: `SG`, `NACL`, `WAF`, `VPC-endpoint`, `none`. Defined in `NET_CTRL` in `index.html` |
| `compliance_tag` | Yes |  |  |  |  | Detail/edit only. Values: `PCI`, `HIPAA`, `SOC2`, `none`. Defined in `COMPLIANCE` in `index.html` |
| `owner_team` | Yes |  |  |  |  | Detail/edit only |
| `description` | Yes |  |  |  |  | Detail/edit only |
| `created_at` | Auto |  |  |  |  | Audit/detail only |
| `updated_at` | Auto |  |  |  |  | Audit/detail only |
