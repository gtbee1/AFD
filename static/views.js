/* -------------------------------------------------------
   views.js — Diagram view registry and label rendering.

   Everything here is deliberately free of DOM / fetch / draw.io
   concerns so it can be read, tested, and extended in isolation.

   Dependencies on the host page (index.html):
     esc(s) — HTML-escape utility defined in the main script block.
              Called only at render time so load order does not matter.

   To add a new view: add one entry to the VIEWS object below.
   See docs/views.md for the full how-to.
------------------------------------------------------- */

/* -------------------------------------------------------
   Base draw.io style prefixes
------------------------------------------------------- */
const BASE_NODE = 'rounded=1;whiteSpace=wrap;html=1;fontSize=11;';
const BASE_EDGE = 'edgeStyle=orthogonalEdgeStyle;html=1;fontSize=10;';
const BASE_IFACE_PROVIDER = 'rounded=0;whiteSpace=nowrap;html=1;fontSize=7;overflow=hidden;';
const BASE_IFACE_CONSUMER = 'rounded=1;arcSize=50;whiteSpace=nowrap;html=1;fontSize=7;overflow=hidden;dashed=1;';

/* -------------------------------------------------------
   Canonical field-value → draw.io style maps.
   Keys must match values stored in the database exactly.
   Adding a new recognised value means adding one row here;
   the VIEWS functions reference these maps so the legend
   colours and edge/node styles can never drift apart.
------------------------------------------------------- */

// components.auth_n  /  flows.auth_n
const AUTH_NODE_STYLES = {
  'mTLS':    'fillColor=#d5e8d4;strokeColor=#82b366;',
  'IAM':     'fillColor=#d1fae5;strokeColor=#059669;',
  'JWT':     'fillColor=#fff2cc;strokeColor=#d6b656;',
  'API-key': 'fillColor=#ffe6cc;strokeColor=#f97316;',
  'none':    'fillColor=#f8cecc;strokeColor=#b85450;',
};
const AUTH_EDGE_STYLES = {
  'mTLS':    'strokeColor=#82b366;',
  'IAM':     'strokeColor=#059669;',
  'JWT':     'strokeColor=#d6b656;',
  'API-key': 'strokeColor=#f97316;',
  'none':    'strokeColor=#b85450;',
};

// components.classification  /  flows.classification
const CLASSIFICATION_NODE_STYLES = {
  'public':              'fillColor=#d5e8d4;strokeColor=#82b366;',
  'private':             'fillColor=#dae8fc;strokeColor=#6c8ebf;',
  'confidential':        'fillColor=#fff2cc;strokeColor=#d6b656;',
  'highly confidential': 'fillColor=#f8cecc;strokeColor=#b85450;',
};
const CLASSIFICATION_EDGE_STYLES = {
  'public':              'strokeColor=#82b366;strokeWidth=1;',
  'private':             'strokeColor=#6c8ebf;strokeWidth=1.5;',
  'confidential':        'strokeColor=#d6b656;strokeWidth=2;',
  'highly confidential': 'strokeColor=#b85450;strokeWidth=3;',
};

// components.node_type
const NODE_TYPE_STYLES = {
  'broker':    'fillColor=#e1d5e7;strokeColor=#9673a6;',
  'datastore': 'fillColor=#d5e8d4;strokeColor=#82b366;',
  'gateway':   'fillColor=#dae8fc;strokeColor=#6c8ebf;',
  // component / client / external fall through to default grey
};

// flows.protocol — add one row when a new protocol is introduced in the DB
const PROTOCOL_EDGE_STYLES = {
  'HTTPS':   'strokeColor=#2563eb;',
  'gRPC':    'strokeColor=#0891b2;',
  'SQS/SNS': 'strokeColor=#e05d0a;',
  'Kafka':   'strokeColor=#7c3aed;',
  'JDBC':    'strokeColor=#16a34a;',
  'S3-API':  'strokeColor=#0369a1;',
};

/* -------------------------------------------------------
   State-flag style helpers (used by the topology view)
------------------------------------------------------- */
function normalizeStateFlag(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'new' || v === 'amend' || v === 'existing' || v === 'future') return v;
  if (v === 'decomission' || v === 'decommission') return 'decomission';
  return 'existing';
}

function stateNodeStyle(stateFlag) {
  const s = normalizeStateFlag(stateFlag);
  const map = {
    new:         'fillColor=#fee2e2;strokeColor=#dc2626;fontColor=#7f1d1d;',
    amend:       'fillColor=#fef9c3;strokeColor=#ca8a04;fontColor=#713f12;',
    existing:    'fillColor=#ffffff;strokeColor=#111111;fontColor=#111111;',
    decomission: 'fillColor=#f3e8ff;strokeColor=#7e22ce;fontColor=#581c87;',
    future:      'fillColor=#f3f4f6;strokeColor=#374151;fontColor=#111827;dashed=1;',
  };
  return map[s] || map.existing;
}

function stateEdgeStyle(stateFlag) {
  const s = normalizeStateFlag(stateFlag);
  const map = {
    new:         'strokeColor=#dc2626;fontColor=#7f1d1d;',
    amend:       'strokeColor=#ca8a04;fontColor=#713f12;',
    existing:    'strokeColor=#111111;fontColor=#111111;',
    decomission: 'strokeColor=#7e22ce;fontColor=#581c87;',
    future:      'strokeColor=#374151;fontColor=#111827;dashed=1;',
  };
  return map[s] || map.existing;
}

/* -------------------------------------------------------
   Process-direction resolver (used by the security view)
------------------------------------------------------- */
function resolveProcessDirection(e) {
  if (e.process_flow_direction === 'outbound' ||
      e.process_flow_direction === 'inbound'  ||
      e.process_flow_direction === 'bidirectional') {
    return e.process_flow_direction;
  }
  if (e.process_initiator_id && e.source_id && e.target_id) {
    if (e.process_initiator_id === e.source_id) return 'outbound';
    if (e.process_initiator_id === e.target_id) return 'inbound';
  }
  return null;
}

function formatPiiClassification(raw) {
  const text = String(raw || '').trim();
  if (!text || text.toLowerCase() === 'none') return null;

  const tags = [...new Set(
    text
      .split(/[,+/&|]/)
      .map(v => v.trim().toUpperCase())
      .filter(v => v === 'PII' || v === 'PCI')
  )];

  if (!tags.length) return null;
  return tags.join('/');
}

/* -------------------------------------------------------
   View registry — add a new view by adding one entry here.

   Each view defines:
     label         — display string for the <select> dropdown
     nodeStyle(n)  — draw.io style suffix for a component node
     edgeStyle(e)  — draw.io style suffix for a flow edge
     nodeLabel(n)  — Array<LabelPart> rendered inside the component box
     edgeLabel(e)  — Array<LabelPart> rendered on the flow arrow
     arrowDir(e)   — 'outbound' | 'inbound' | 'bidirectional' | null
     legend        — { title, sections } for the in-diagram legend box

   LabelPart: { text?, bold?, italic?, fontSize?, color? }
   A part whose text is falsy is silently omitted by labelPartsToHtml.

   See docs/views.md for a worked example and field reference.
------------------------------------------------------- */
const VIEWS = {
  topology: {
    label: 'Default (topology)',
    nodeStyle: n => stateNodeStyle(n.state_flag),
    edgeStyle:  e => stateEdgeStyle(e.state_flag),
    nodeLabel: n => [
      { text: n.name,                                                    bold: true },
      { text: n.cmdb_code ? `CMDB: ${n.cmdb_code}` : null, fontSize: 9, color: '#2563eb' },
    ],
    edgeLabel: e => [
      { text: e._resolved_protocol || e.protocol || e.integration_pattern, fontSize: 10, color: '#2563eb' },
    ],
    interfaceStyle: iface => stateNodeStyle(iface.state_flag),
    interfaceLabel: iface => [{ text: iface.name }],
    arrowDir: e => e.data_flow_direction,
    legend: {
      title: 'Topology',
      sections: [
        { header: null, items: [
          { swatch: '■', color: '#666666', label: 'Node (all services)' },
          { swatch: '□', color: '#666666', label: 'Interface / endpoint' },
          { swatch: '─', color: '#666666', label: 'Synchronous edge' },
          { swatch: '╌', color: '#666666', label: 'Asynchronous edge (dashed)' },
        ]},
      ],
    },
  },

  security: {
    label: 'Security posture',
    nodeStyle: n => AUTH_NODE_STYLES[n.auth_n] || 'fillColor=#f8cecc;strokeColor=#b85450;',
    edgeStyle: e => AUTH_EDGE_STYLES[e.auth_n] || 'strokeColor=#b85450;',
    nodeLabel: n => [
      { text: n.name,                                                    bold: true },
      { text: n.auth_n,                                     fontSize: 9, color: '#6b7280' },
      { text: n.cmdb_code ? `CMDB: ${n.cmdb_code}` : null, fontSize: 9, color: '#2563eb' },
    ],
    edgeLabel: e => [
      { text: e.auth_n,     fontSize: 10, color: '#374151' },
      { text: e.encryption, fontSize: 9,  color: '#6b7280' },
    ],
    interfaceStyle: iface => AUTH_NODE_STYLES[iface.auth_n] || 'fillColor=#f8cecc;strokeColor=#b85450;',
    interfaceLabel: iface => [
      { text: iface.name },
      { text: iface.auth_n, color: '#6b7280' },
    ],
    arrowDir: e => resolveProcessDirection(e) || e.data_flow_direction,
    legend: {
      title: 'Security',
      sections: [
        { header: 'Auth — components, interfaces &amp; flows', items: [
          { swatch: '■', color: '#82b366', label: 'mTLS' },
          { swatch: '■', color: '#059669', label: 'IAM' },
          { swatch: '■', color: '#d6b656', label: 'JWT' },
          { swatch: '■', color: '#f97316', label: 'API-key' },
          { swatch: '■', color: '#b85450', label: 'none / unknown' },
        ]},
      ],
    },
  },

  dataflow: {
    label: 'Data flow & classification',
    nodeStyle: n => CLASSIFICATION_NODE_STYLES[n.classification] || 'fillColor=#f5f5f5;strokeColor=#666666;',
    edgeStyle: e => CLASSIFICATION_EDGE_STYLES[e.classification] || 'strokeColor=#666666;',
    nodeLabel: n => [
      { text: n.name,                                                    bold: true },
      { text: n.classification,                             fontSize: 9, color: '#6b7280' },
      { text: n.cmdb_code ? `CMDB: ${n.cmdb_code}` : null, fontSize: 9, color: '#2563eb' },
    ],
    edgeLabel: e => [
      { text: formatPiiClassification(e.pii_classification), fontSize: 10, color: '#111111' },
    ],
    interfaceStyle: iface => CLASSIFICATION_NODE_STYLES[iface.classification] || 'fillColor=#f5f5f5;strokeColor=#666666;',
    interfaceLabel: iface => [
      { text: iface.name },
      { text: iface.classification, color: '#6b7280' },
    ],
    arrowDir: e => e.data_flow_direction,
    legend: {
      title: 'Information Classification',
      sections: [
        { header: 'Classification colour (separate from PII/PCI edge tag)', items: [
          { swatch: '■', color: '#82b366', label: 'Public' },
          { swatch: '■', color: '#6c8ebf', label: 'Private' },
          { swatch: '■', color: '#d6b656', label: 'Confidential' },
          { swatch: '■', color: '#b85450', label: 'Highly Confidential' },
          { swatch: '■', color: '#999999', label: 'Unclassified' },
        ]},
      ],
    },
  },

  protocol: {
    label: 'Protocol / integration type',
    nodeStyle: n => NODE_TYPE_STYLES[n.node_type] || 'fillColor=#f5f5f5;strokeColor=#666666;',
    edgeStyle: e => PROTOCOL_EDGE_STYLES[e._resolved_protocol || e.protocol] || 'strokeColor=#666666;',
    nodeLabel: n => [
      { text: n.name,                                                    bold: true },
      { text: n.node_type,                                  fontSize: 9, color: '#6b7280' },
      { text: n.cmdb_code ? `CMDB: ${n.cmdb_code}` : null, fontSize: 9, color: '#2563eb' },
    ],
    edgeLabel: e => [
      { text: e._resolved_protocol || e.protocol, fontSize: 10, color: '#2563eb' },
      { text: e.integration_pattern,              fontSize: 9,  color: '#6b7280' },
    ],
    interfaceStyle: iface => {
      const ps = PROTOCOL_EDGE_STYLES[iface.protocol];
      // Convert strokeColor from edge palette to fillColor for the interface box
      if (ps) {
        const color = ps.match(/strokeColor=([^;]+)/)?.[1] || '#666666';
        return `fillColor=${color}20;strokeColor=${color};fontColor=#111;`;
      }
      return 'fillColor=#f5f5f5;strokeColor=#666666;';
    },
    interfaceLabel: iface => [
      { text: iface.name },
      { text: iface.protocol, color: '#6b7280' },
    ],
    arrowDir: e => e.data_flow_direction,
    legend: {
      title: 'Protocol',
      sections: [
        { header: 'Component type (components)', items: [
          { swatch: '■', color: '#9673a6', label: 'Broker' },
          { swatch: '■', color: '#82b366', label: 'Datastore' },
          { swatch: '■', color: '#6c8ebf', label: 'Gateway' },
          { swatch: '■', color: '#666666', label: 'Other' },
        ]},
        { header: 'Protocol (flows)', items: [
          { swatch: '─', color: '#2563eb', label: 'HTTPS' },
          { swatch: '─', color: '#0891b2', label: 'gRPC' },
          { swatch: '─', color: '#e05d0a', label: 'SQS / SNS' },
          { swatch: '─', color: '#7c3aed', label: 'Kafka' },
          { swatch: '─', color: '#16a34a', label: 'JDBC' },
          { swatch: '─', color: '#0369a1', label: 'S3 API' },
          { swatch: '─', color: '#666666', label: 'Other' },
        ]},
      ],
    },
  },
};

/* -------------------------------------------------------
   Thin dispatchers — called by buildDiagramXml in index.html
------------------------------------------------------- */
function nodeStyle(n, view) {
  return BASE_NODE + (VIEWS[view]?.nodeStyle(n) ?? '');
}

function edgeStyle(e, view) {
  return BASE_EDGE + (VIEWS[view]?.edgeStyle(e) ?? '');
}

function ifaceStyle(iface, view) {
  const base = iface.role === 'consumer' ? BASE_IFACE_CONSUMER : BASE_IFACE_PROVIDER;
  return base + (VIEWS[view]?.interfaceStyle(iface) ?? 'fillColor=#f5f5f5;strokeColor=#666666;');
}

function ifaceXmlLabel(iface, view) {
  const parts = VIEWS[view]?.interfaceLabel(iface) ?? [{ text: iface.name }];
  return encodeHtmlForXmlAttr(labelPartsToHtml(parts));
}

function resolveArrowDirectionForView(e, view) {
  return VIEWS[view]?.arrowDir(e) ?? e.data_flow_direction;
}

function arrowAttrs(dir) {
  if (dir === 'bidirectional') return 'startArrow=block;startFill=1;endArrow=block;endFill=1;';
  if (dir === 'inbound')       return 'startArrow=block;startFill=1;endArrow=none;';
  return 'endArrow=block;endFill=1;startArrow=none;';  // outbound / default
}

/* -------------------------------------------------------
   Label rendering
   encodeHtmlForXmlAttr — double-escapes HTML for placement
   inside a draw.io UserObject label="..." XML attribute.
------------------------------------------------------- */
function encodeHtmlForXmlAttr(html) {
  return String(html)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Converts an array of LabelParts into an HTML string suitable for a
 * draw.io cell label (html=1 style).  Parts with falsy .text are dropped.
 * Remaining parts are joined with <br/> so each appears on its own line.
 * Calls esc() which is defined in the host page's inline script.
 */
function labelPartsToHtml(parts) {
  return parts
    .filter(p => p.text)
    .map(p => {
      let inner = esc(String(p.text));
      if (p.bold)   inner = `<b>${inner}</b>`;
      if (p.italic) inner = `<i>${inner}</i>`;
      const styles = [];
      if (p.fontSize) styles.push(`font-size:${p.fontSize}px`);
      if (p.color)    styles.push(`color:${p.color}`);
      if (styles.length) inner = `<span style="${styles.join(';')}">${inner}</span>`;
      return inner;
    })
    .join('<br/>');
}

function nodeXmlLabel(n, view) {
  const parts = VIEWS[view]?.nodeLabel(n) ?? [{ text: n.name, bold: true }];
  return encodeHtmlForXmlAttr(labelPartsToHtml(parts));
}

function edgeXmlLabel(e, view) {
  const parts = VIEWS[view]?.edgeLabel(e) ?? [];
  return encodeHtmlForXmlAttr(labelPartsToHtml(parts));
}
