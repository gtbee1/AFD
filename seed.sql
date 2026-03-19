-- Seed data: Order Management microservices system
-- 8 components, 18 interfaces, 11 flows — mix of sync/async, multi-level classification, mTLS/JWT auth

INSERT OR IGNORE INTO components_cmdb
  (node_id, name, node_type, platform, team, tier, classification, pii_classification, auth_n, state_flag, slo_ms, cmdb_code, description)
VALUES
  ('node-client',       'Mobile App',          'client',    'iOS/Android',  'Frontend', '3', 'confidential',        'PII',  'JWT',  'existing', NULL, 'MOB-001', 'End-user mobile application for placing orders'),
  ('node-gateway',      'API Gateway',          'gateway',   'AWS ALB',      'Platform', '1', 'private',             'none', 'JWT',  'existing', 200,  'GW-001',  'Public-facing HTTPS ingress; terminates JWT, rate-limits, routes to services'),
  ('node-order',        'Order Service',        'component', 'ECS',          'Orders',   '1', 'confidential',        'PII',  'mTLS', 'existing', 300,  'SVC-001', 'Core order lifecycle: create, update, cancel, status'),
  ('node-payment',      'Payment Service',      'component', 'ECS',          'Payments', '1', 'highly confidential', 'PCI',  'mTLS', 'existing', 500,  'SVC-002', 'Handles charge, refund, and ledger via third-party PSP'),
  ('node-notification', 'Notification Service', 'component', 'Lambda',       'Comms',    '2', 'confidential',        'PII',  'IAM',  'existing', 1000, 'SVC-003', 'Sends email/SMS confirmations via SES/SNS'),
  ('node-kafka',        'Event Bus',            'broker',    'Kafka (MSK)',   'Platform', '1', 'private',             'none', 'mTLS', 'existing', NULL, 'INF-001', 'Durable async event backbone; topics: orders, payments, notifications'),
  ('node-ordersdb',     'Orders DB',            'datastore', 'RDS Postgres',  'Orders',   '1', 'highly confidential', 'PCI',  'mTLS', 'existing', 50,   'DB-001',  'Transactional store for order entities'),
  ('node-s3archive',    'Order Archive (S3)',   'datastore', 'S3',            'Platform', '3', 'private',             'none', 'IAM',  'existing', NULL, 'INF-002', 'Long-term cold storage; Parquet files partitioned by date');

-- Interfaces — named contract points on components
INSERT OR IGNORE INTO interfaces
  (interface_id, component_id, name, direction, role, protocol, auth_n, classification, pii_classification, data_contract, state_flag, description)
VALUES
  -- API Gateway: exposes endpoints (provider), forwards downstream (consumer)
  ('iface-gw-orders',    'node-gateway',      'POST /orders',         'inbound',       'provider', 'HTTPS', 'JWT',  'confidential',        'PII',  'openapi-v2',     'existing', 'Order CRUD endpoint on the API Gateway'),
  ('iface-gw-payments',  'node-gateway',      'POST /payments',       'inbound',       'provider', 'HTTPS', 'JWT',  'highly confidential', 'PCI',  'openapi-v1',     'existing', 'Payment initiation endpoint on the API Gateway'),
  -- Order Service: exposes REST API (provider), publishes events (provider), consumes events (consumer), connects to DB/S3 (consumer)
  ('iface-order-api',    'node-order',         'orders-api',           'inbound',       'provider', 'HTTPS', 'mTLS', 'confidential',        'PII',  'openapi-v2',     'existing', 'Order Service REST API'),
  ('iface-order-pub',    'node-order',         'order-events-pub',     'outbound',      'provider', 'Kafka', 'mTLS', 'private',             'none', 'avro-order-v1',  'existing', 'Publishes OrderCreated / OrderUpdated events'),
  ('iface-order-sub',    'node-order',         'payment-events-sub',   'inbound',       'consumer', 'Kafka', 'mTLS', 'private',             'none', 'avro-pay-v2',    'existing', 'Consumes PaymentAuthorised events'),
  ('iface-order-dbr',    'node-order',         'orders-db-read',       'outbound',      'consumer', 'JDBC',  'mTLS', 'highly confidential', 'PCI',  'db-schema-v3-read',  'existing', 'Read connection to Orders DB'),
  ('iface-order-dbw',    'node-order',         'orders-db-write',      'outbound',      'consumer', 'JDBC',  'mTLS', 'highly confidential', 'PCI',  'db-schema-v3-write', 'existing', 'Write connection to Orders DB'),
  ('iface-order-s3',     'node-order',         'archive-export',       'outbound',      'consumer', 'S3-API','IAM',  'private',             'none', 'parquet-v1',     'existing', 'Batch export connection to S3'),
  -- Payment Service: exposes REST API (provider), publishes events (provider), connects to DB (consumer)
  ('iface-pay-api',      'node-payment',       'payments-api',         'inbound',       'provider', 'HTTPS', 'mTLS', 'highly confidential', 'PCI',  'openapi-v1',     'existing', 'Payment Service REST API'),
  ('iface-pay-pub',      'node-payment',       'payment-events-pub',   'outbound',      'provider', 'Kafka', 'mTLS', 'confidential',        'PCI',  'avro-pay-v2',    'existing', 'Publishes PaymentAuthorised / PaymentFailed events'),
  ('iface-pay-dbr',      'node-payment',       'orders-db-read',       'outbound',      'consumer', 'JDBC',  'mTLS', 'highly confidential', 'PCI',  'db-schema-v3',   'existing', 'Read connection to Orders DB'),
  -- Notification Service: consumes events (consumer)
  ('iface-notif-sub',    'node-notification',  'event-consumer',       'inbound',       'consumer', 'Kafka', 'mTLS', 'confidential',        'PII',  'avro-order-v1',  'existing', 'Consumes order + payment events'),
  -- Kafka: topics are providers (they expose the contract)
  ('iface-kafka-orders', 'node-kafka',         'orders-topic',         'bidirectional', 'provider', 'Kafka', 'mTLS', 'private',             'none', NULL,             'existing', 'Orders event topic'),
  ('iface-kafka-pay',    'node-kafka',         'payments-topic',       'bidirectional', 'provider', 'Kafka', 'mTLS', 'confidential',        'PCI',  NULL,             'existing', 'Payments event topic'),
  ('iface-kafka-notif',  'node-kafka',         'notifications-topic',  'bidirectional', 'provider', 'Kafka', 'mTLS', 'confidential',        'PII',  NULL,             'existing', 'Notifications event topic'),
  -- Orders DB: exposes read/write interfaces (provider)
  ('iface-db-read',      'node-ordersdb',      'read-replica',         'inbound',       'provider', 'JDBC',  'mTLS', 'highly confidential', 'PCI',  'db-schema-v3',   'existing', 'Read interface on Orders DB'),
  ('iface-db-write',     'node-ordersdb',      'primary-writer',       'inbound',       'provider', 'JDBC',  'mTLS', 'highly confidential', 'PCI',  'db-schema-v3',   'existing', 'Write interface on Orders DB'),
  -- S3 Archive: exposes PutObject (provider)
  ('iface-s3-put',       'node-s3archive',     'put-object',           'inbound',       'provider', 'S3-API','IAM',  'private',             'none', 'parquet-v1',     'existing', 'S3 PutObject interface');

INSERT OR IGNORE INTO flows
  (edge_id, source_id, target_id, source_interface_id, target_interface_id,
   protocol, integration_pattern, coupling, auth_n, encryption,
   state_flag, classification, pii_classification, data_contract, process_flow_direction, process_initiator_id, data_flow_direction,
   network_control, compliance_tag, owner_team, description)
VALUES
  ('edge-01', 'node-client',       'node-gateway',      NULL,              'iface-gw-orders',   'HTTPS', 'request-reply', 'sync',  'JWT',  'TLS1.3', 'existing', 'confidential',        'PII',  'openapi-v2',    'outbound',  'node-client',       'outbound',     'WAF',         'PCI',  'Frontend', 'User-facing HTTPS calls from mobile app to API Gateway'),
  ('edge-02', 'node-gateway',      'node-order',        'iface-gw-orders', 'iface-order-api',   'HTTPS', 'request-reply', 'sync',  'mTLS', 'TLS1.3', 'existing', 'confidential',        'PII',  'openapi-v2',    'outbound',  'node-gateway',      'outbound',     'SG',          'PCI',  'Platform', 'Gateway forwards order CRUD requests to Order Service'),
  ('edge-03', 'node-gateway',      'node-payment',      'iface-gw-payments','iface-pay-api',    'HTTPS', 'request-reply', 'sync',  'mTLS', 'TLS1.3', 'existing', 'highly confidential', 'PCI',  'openapi-v1',    'outbound',  'node-gateway',      'outbound',     'SG',          'PCI',  'Platform', 'Gateway forwards payment initiation requests to Payment Service'),
  ('edge-04', 'node-order',        'node-ordersdb',     'iface-order-dbr', 'iface-db-read',     'JDBC',  'request-reply', 'sync',  'mTLS', 'TLS1.2', 'existing', 'highly confidential', 'PCI',  'db-schema-v3-read',  'outbound',  'node-order',        'outbound',     'SG',          'PCI',  'Orders',   'Order Service reads order rows from Orders DB'),
  ('edge-11', 'node-order',        'node-ordersdb',     'iface-order-dbw', 'iface-db-write',    'JDBC',  'request-reply', 'sync',  'mTLS', 'TLS1.2', 'existing', 'highly confidential', 'PCI',  'db-schema-v3-write', 'outbound',  'node-order',        'outbound',     'SG',          'PCI',  'Orders',   'Order Service writes order rows to Orders DB'),
  ('edge-05', 'node-order',        'node-kafka',        'iface-order-pub', 'iface-kafka-orders','Kafka', 'pub-sub',       'async', 'mTLS', 'TLS1.3', 'existing', 'private',             'none', 'avro-order-v1', 'outbound',  'node-order',        'outbound',     'SG',          'none', 'Orders',   'Order Service publishes OrderCreated / OrderUpdated events'),
  ('edge-06', 'node-payment',      'node-kafka',        'iface-pay-pub',   'iface-kafka-pay',   'Kafka', 'pub-sub',       'async', 'mTLS', 'TLS1.3', 'existing', 'confidential',        'PCI',  'avro-pay-v2',   'outbound',  'node-payment',      'outbound',     'SG',          'PCI',  'Payments', 'Payment Service publishes PaymentAuthorised / PaymentFailed events'),
  ('edge-07', 'node-kafka',        'node-notification', 'iface-kafka-notif','iface-notif-sub',  'Kafka', 'pub-sub',       'async', 'mTLS', 'TLS1.3', 'existing', 'confidential',        'PII',  'avro-order-v1', 'outbound',  'node-kafka',        'outbound',     'SG',          'none', 'Comms',    'Notification Service consumes order + payment events to trigger comms'),
  ('edge-08', 'node-kafka',        'node-order',        'iface-kafka-pay', 'iface-order-sub',   'Kafka', 'pub-sub',       'async', 'mTLS', 'TLS1.3', 'existing', 'private',             'none', 'avro-pay-v2',   'inbound',   'node-kafka',        'inbound',      'SG',          'none', 'Orders',   'Order Service consumes PaymentAuthorised to advance order state'),
  ('edge-09', 'node-order',        'node-s3archive',    'iface-order-s3',  'iface-s3-put',      'S3-API','batch',         'async', 'IAM',  'at-rest', 'existing', 'private',             'none', 'parquet-v1',    'outbound',  'node-order',        'outbound',     'VPC-endpoint','none', 'Orders',   'Nightly batch exports closed orders to S3 archive'),
  ('edge-10', 'node-payment',      'node-ordersdb',     'iface-pay-dbr',   'iface-db-read',     'JDBC',  'request-reply', 'sync',  'mTLS', 'TLS1.2', 'existing', 'highly confidential', 'PCI',  'db-schema-v3',  'outbound',  'node-payment',      'outbound',     'SG',          'PCI',  'Payments', 'Payment Service reads order context before authorising charge');
