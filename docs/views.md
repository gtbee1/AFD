# Diagram Views — Architecture and How-To

## Contents

1. [How the system works end-to-end](#1-how-the-system-works-end-to-end)
2. [The VIEWS registry — the single source of truth](#2-the-views-registry)
3. [The LabelPart system](#3-the-labelpart-system)
4. [Changing an existing view](#4-changing-an-existing-view)
5. [Adding a new view](#5-adding-a-new-view)
6. [Reference: available component and flow fields](#6-field-reference)

---

## 1. How the system works end-to-end

### Data stores

All persistent data lives in three SQLite tables (see `schema.sql`):

| Table | Key | Purpose |
|---|---|---|
| `components_cmdb` | `node_id` (TEXT PK) | Read-only components imported from CMDB. Editable becomes `false` once a `cmdb_code` is set in `components_custom`. |
| `components_custom` | `node_id` (TEXT PK) | User-created or user-managed components. Editable if `cmdb_code` is absent. |
| `flows` | `edge_id` (TEXT PK) | Directed edges between components. Carries all protocol, auth, classification, and state metadata. |

A fourth table, `layout`, persists named position maps (node x/y coordinates and edge route waypoints) keyed by a layout key such as `layout:full-graph` or `layout:center:<id>:depth:<n>`.

### Request / render flow

```
User selects view ──► onViewChange()
                          │
                          ▼
                     refreshDiagram()
                          │
                  ┌───────┴────────────────┐
                  │                        │
         GET /api/layout          GET /api/graph
         (saved positions)        (components + flows)
                  │                        │
                  └───────┬────────────────┘
                          │
                     buildDiagramXml(components, flows, center)
                          │
              For each component:          For each flow:
              ┌────────────────────┐       ┌───────────────────────┐
              │ nodeStyle(n, view) │       │ edgeStyle(e, view)    │
              │ nodeXmlLabel(n, v) │       │ edgeXmlLabel(e, view) │
              │                    │       │ resolveArrowDir(e, v)  │
              └────────────────────┘       └───────────────────────┘
              Both delegate to VIEWS[view].nodeStyle / .edgeLabel / etc.
                          │
                     mxGraphModel XML (draw.io format)
                          │
                   sendXmlToDrawio(xml)   ──► postMessage to iframe
                          │
                   draw.io re-renders the diagram
```

### API endpoints summary

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/components` | All components (union of cmdb + custom) |
| `GET` | `/api/flows` | All flows (with `source_name` / `target_name` denormalised) |
| `GET` | `/api/graph?center=<id>&depth=<n>` | Subgraph centred on a component, N hops. Omit params for full graph. |
| `GET` | `/api/layout?key=<k>` | Saved layout state (node positions + edge routes) for key `k` |
| `POST` | `/api/layout` | Persist a layout state |

The frontend fetches `/api/graph` (not `/api/components` + `/api/flows`) when building the diagram, so the subgraph filter is applied server-side before any XML is generated.

---

## 2. The VIEWS registry

All view logic lives in **`static/views.js`**, which is loaded as a plain `<script src>` before the main inline script in `index.html`. Each key in the `VIEWS` constant is the view's URL-safe identifier. Each value is an object with these properties:

```js
VIEWS = {
  '<view-key>': {
    label:      String,                   // text shown in the <select> dropdown
    nodeStyle:  (n) => String,            // draw.io style-string suffix for a component node
    edgeStyle:  (e) => String,            // draw.io style-string suffix for a flow edge
    nodeLabel:  (n) => LabelPart[],       // lines of text to show inside a component box
    edgeLabel:  (e) => LabelPart[],       // lines of text to show on a flow arrow
    arrowDir:   (e) => 'outbound'|'inbound'|'bidirectional'|null,
    legend:     { title, sections },      // legend box rendered top-left of the diagram
  },
}
```

The thin dispatcher functions (`nodeStyle`, `edgeStyle`, `nodeXmlLabel`, `resolveArrowDirectionForView`) are also in `views.js` and simply index `VIEWS[view]`. Everything view-specific is colocated in the registry.

The `<select>` dropdown in `index.html` is populated at page load by iterating `Object.entries(VIEWS)` — no HTML update is needed when adding a view.

---

## 3. The LabelPart system

`nodeLabel` and `edgeLabel` each return an array of **LabelPart** objects. This lets a label be composed from multiple data attributes with independent formatting.

### LabelPart shape

```ts
{
  text?:     string  // the value to display; falsy → part is silently omitted
  bold?:     boolean // wraps in <b>
  italic?:   boolean // wraps in <i>
  fontSize?: number  // px, renders as inline style
  color?:    string  // CSS color, renders as inline style
}
```

### How it renders

`labelPartsToHtml(parts)` filters out parts with falsy `text`, applies the formatting, then joins with `<br/>` so each part appears on its own line inside the draw.io cell. This HTML string is then XML-attribute-escaped by `encodeHtmlForXmlAttr` before being placed in the `UserObject label="..."` attribute.

### Example: showing three lines on a security-view node

```js
nodeLabel: n => [
  { text: n.name,     bold: true },                         // line 1 — bold name
  { text: n.auth_n,   fontSize: 9, color: '#6b7280' },      // line 2 — auth method, grey
  { text: n.cmdb_code ? `CMDB: ${n.cmdb_code}` : null,      // line 3 — CMDB ref, blue
                       fontSize: 9, color: '#2563eb' },
],
```

If `n.auth_n` is null the second line is dropped automatically — no conditional logic needed in the caller.

---

## 4. Changing an existing view

Open `static/index.html` and find the `VIEWS` object. Locate the key for the view you want to change (e.g. `security`). All aspects you can change are in one place:

### Change which field drives node colour

Edit the `nodeStyle` function inside the view definition:

```js
// Before: colour by auth_n
nodeStyle: n => {
  const m = { 'mTLS': 'fillColor=#d5e8d4;strokeColor=#82b366;', ... };
  return m[n.auth_n] || 'fillColor=#f8cecc;strokeColor=#b85450;';
},

// After: colour by tier instead
nodeStyle: n => {
  const m = { '1': 'fillColor=#fee2e2;strokeColor=#dc2626;',
              '2': 'fillColor=#fff2cc;strokeColor=#d6b656;',
              '3': 'fillColor=#d5e8d4;strokeColor=#82b366;' };
  return m[n.tier] || 'fillColor=#f5f5f5;strokeColor=#666666;';
},
```

All draw.io style key/value pairs are documented at
<https://www.drawio.com/doc/faq/shape-styles>.

### Add a second line to the edge label

Edit the `edgeLabel` array for the relevant view:

```js
// Before: protocol only
edgeLabel: e => [
  { text: e.protocol, fontSize: 10, color: '#2563eb' },
],

// After: protocol + SLO
edgeLabel: e => [
  { text: e.protocol,   fontSize: 10, color: '#2563eb' },
  { text: e.slo_ms ? `SLO ${e.slo_ms}ms` : null, fontSize: 9, color: '#6b7280' },
],
```

### Change arrow direction logic

Edit the `arrowDir` function. It must return `'outbound'`, `'inbound'`, `'bidirectional'`, or `null` (falls back to `data_flow_direction`):

```js
arrowDir: e => e.process_flow_direction || e.data_flow_direction,
```

### Update the legend

Edit the `legend.sections` array in the view. Each section has an optional `header` string and an `items` array where each item has `swatch` (a Unicode character), `color`, and `label`:

```js
legend: {
  title: 'My View',
  sections: [
    { header: 'Tier — components', items: [
      { swatch: '■', color: '#dc2626', label: 'Tier 1 (critical)' },
      { swatch: '■', color: '#d6b656', label: 'Tier 2' },
      { swatch: '■', color: '#82b366', label: 'Tier 3' },
    ]},
  ],
},
```

The legend box dimensions are computed automatically from the number of rows.

---

## 5. Adding a new view

Only one file needs to change: **`static/views.js`**. Add an entry to the `VIEWS` object. The dropdown, legend, and all dispatch functions pick it up automatically.

### Minimal example — "Tier" view

```js
const VIEWS = {
  // … existing views …

  tier: {
    label: 'Service tier',

    nodeStyle: n => {
      const m = {
        '1': 'fillColor=#fee2e2;strokeColor=#dc2626;fontColor=#7f1d1d;',
        '2': 'fillColor=#fff2cc;strokeColor=#d6b656;fontColor=#713f12;',
        '3': 'fillColor=#d5e8d4;strokeColor=#82b366;fontColor=#14532d;',
      };
      return m[n.tier] || 'fillColor=#f5f5f5;strokeColor=#666666;';
    },

    edgeStyle: _e => '',   // no per-edge colouring — inherits BASE_EDGE only

    nodeLabel: n => [
      { text: n.name,  bold: true },
      { text: n.tier ? `Tier ${n.tier}` : null, fontSize: 9, color: '#6b7280' },
    ],

    edgeLabel: e => [
      { text: e.coupling, fontSize: 9, color: '#6b7280' },
    ],

    arrowDir: e => e.data_flow_direction,

    legend: {
      title: 'Service Tier',
      sections: [
        { header: null, items: [
          { swatch: '■', color: '#dc2626', label: 'Tier 1 (critical path)' },
          { swatch: '■', color: '#d6b656', label: 'Tier 2' },
          { swatch: '■', color: '#82b366', label: 'Tier 3' },
          { swatch: '■', color: '#666666', label: 'Untiered' },
        ]},
      ],
    },
  },
};
```

That is the complete change. No HTML, no other JS function, no backend change is required.

### Checklist

- [ ] Key is unique, lowercase, URL-safe (no spaces)
- [ ] `label` is human-readable (shown in the dropdown)
- [ ] `nodeStyle` returns a draw.io style suffix string (appended to `BASE_NODE`)
- [ ] `edgeStyle` returns a draw.io style suffix string (appended to `BASE_EDGE`)
- [ ] `nodeLabel` returns an array of LabelParts — first part is typically `{ text: n.name, bold: true }`
- [ ] `edgeLabel` returns an array of LabelParts (may be `[]` for no edge labels)
- [ ] `arrowDir` returns `'outbound' | 'inbound' | 'bidirectional' | null`
- [ ] `legend` sections reflect every colour/style bucket used by `nodeStyle`/`edgeStyle`

---

## 6. Field reference

### Component fields (`n`)

| Field | Values | Used by built-in views |
|---|---|---|
| `node_id` | UUID string | — (identity only) |
| `name` | free text | all (`nodeLabel` line 1) |
| `node_type` | `component` \| `datastore` \| `broker` \| `gateway` \| `client` \| `external` | `protocol` |
| `platform` | `ECS` \| `Lambda` \| `S3` \| `RDS` \| `Kafka` \| … | — |
| `team` | free text | — |
| `tier` | `1` \| `2` \| `3` | — |
| `classification` | `public` \| `private` \| `confidential` \| `highly confidential` | `dataflow` |
| `pii_classification` | `none` \| `PII` \| `PCI` | — |
| `auth_n` | `mTLS` \| `JWT` \| `IAM` \| `API-key` \| `none` | `security` |
| `state_flag` | `new` \| `amend` \| `existing` \| `decomission` \| `future` | `topology` |
| `slo_ms` | integer ms | — |
| `cmdb_code` | free text | all (`nodeLabel` — CMDB badge) |
| `description` | free text | — |

### Flow fields (`e`)

| Field | Values | Used by built-in views |
|---|---|---|
| `edge_id` | UUID string | — (identity only) |
| `source_id` / `target_id` | component `node_id` | — |
| `protocol` | `HTTPS` \| `gRPC` \| `SQS/SNS` \| `Kafka` \| `JDBC` \| `S3-API` \| … | `topology`, `protocol` |
| `integration_pattern` | `request-reply` \| `pub-sub` \| `batch` \| `stream` \| `fire-and-forget` | `topology` |
| `coupling` | `sync` \| `async` | — |
| `auth_n` | same values as component | `security` |
| `state_flag` | same values as component | `topology` |
| `encryption` | `TLS1.3` \| `TLS1.2` \| `at-rest` \| `none` | `security` |
| `classification` | same values as component | `dataflow` |
| `pii_classification` | `none` \| `PII` \| `PCI` | — |
| `data_flow_direction` | `outbound` \| `inbound` \| `bidirectional` | all (default arrowhead) |
| `process_flow_direction` | `outbound` \| `inbound` \| `bidirectional` | `security` (overrides data dir) |
| `process_initiator_id` | component `node_id` | `security` (derived arrow direction) |
| `network_control` | `SG` \| `NACL` \| `WAF` \| `VPC-endpoint` \| `none` | — |
| `compliance_tag` | `PCI` \| `HIPAA` \| `SOC2` \| `none` | — |
| `owner_team` | free text | — |
| `description` | free text | — |
