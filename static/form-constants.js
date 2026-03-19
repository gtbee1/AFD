/*
 * Form field option arrays for Architecture Flow Diagram.
 *
 * These values drive the dropdown menus in the node and edge forms.
 * See docs/field-view-usage-matrix.md for full field documentation.
 * Note: style rendering uses the same values via canonical maps in views.js.
 */

/* -------------------------------------------------------
   Node field options
------------------------------------------------------- */
const NODE_TYPES        = ['component','datastore','broker','gateway','client','external'];
const STATE_FLAGS       = ['new','amend','existing','decomission','future'];
const TIERS             = ['1','2','3'];
const CLASSIFICATIONS   = ['public','private','confidential','highly confidential'];
const PII_CLASS_TAGS    = ['PII','PCI'];
const AUTH_N_OPTS       = ['mTLS','JWT','IAM','API-key','none'];

// CMDB: set this to your Atlassian instance root.
// Node CMDB codes will be appended as: CMDB_ROOT + '/' + cmdb_code
const CMDB_ROOT = 'https://your-company.atlassian.net/wiki/spaces/CMDB/pages';

/* -------------------------------------------------------
   Interface field options
------------------------------------------------------- */
const INTERFACE_DIRS  = ['inbound','outbound','bidirectional'];
const INTERFACE_ROLES = ['provider','consumer'];

/* -------------------------------------------------------
   Edge (flow) field options
------------------------------------------------------- */
const PROTOCOLS    = ['HTTPS','gRPC','SQS/SNS','Kafka','JDBC','S3-API','other'];
const PATTERNS     = ['request-reply','pub-sub','batch','stream','fire-and-forget'];
const COUPLINGS    = ['sync','async'];
const ENCRYPTIONS  = ['TLS1.3','TLS1.2','at-rest','none'];
const FLOW_DIRS    = ['outbound','inbound','bidirectional'];
const NET_CTRL     = ['SG','NACL','WAF','VPC-endpoint','none'];
const COMPLIANCE   = ['PCI','HIPAA','SOC2','none'];
