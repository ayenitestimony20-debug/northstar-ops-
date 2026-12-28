CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  full_name text NOT NULL CHECK (length(trim(full_name)) BETWEEN 2 AND 120),
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('OWNER','ADMIN','MANAGER','OPERATOR','VIEWER')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id),
  UNIQUE (workspace_id, id)
);
CREATE INDEX memberships_user_idx ON memberships(user_id, status);

CREATE TABLE warehouses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9-]{2,20}$'),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
  is_transit boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, code)
);
CREATE UNIQUE INDEX one_transit_warehouse_per_workspace ON warehouses(workspace_id) WHERE is_transit;

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  sku text NOT NULL CHECK (sku ~ '^[A-Z0-9][A-Z0-9._/-]{1,63}$'),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 180),
  description text,
  unit text NOT NULL DEFAULT 'each' CHECK (unit IN ('each','kg','g','l','ml','m','box','pack')),
  reorder_point numeric(18,4) NOT NULL DEFAULT 0 CHECK (reorder_point >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, sku)
);
CREATE INDEX products_workspace_name_idx ON products(workspace_id, lower(name));

CREATE TABLE suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text,
  phone text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id)
);

CREATE TABLE stock_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  on_hand numeric(18,4) NOT NULL DEFAULT 0,
  reserved numeric(18,4) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, product_id) REFERENCES products(workspace_id, id),
  FOREIGN KEY (workspace_id, warehouse_id) REFERENCES warehouses(workspace_id, id),
  UNIQUE (workspace_id, product_id, warehouse_id),
  CHECK (on_hand >= 0),
  CHECK (reserved >= 0 AND reserved <= on_hand)
);
CREATE INDEX stock_balances_workspace_warehouse_idx ON stock_balances(workspace_id, warehouse_id);

-- Ledger rows are append-only and retained as the audit record. A workspace with
-- stock history cannot be hard-deleted; use a lifecycle/archive policy instead.
CREATE TABLE stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  movement_type text NOT NULL CHECK (movement_type IN ('OPENING','RECEIPT','ISSUE','ADJUSTMENT','RESERVE','RELEASE','CONSUME','TRANSFER_OUT','TRANSFER_IN')),
  on_hand_delta numeric(18,4) NOT NULL,
  reserved_delta numeric(18,4) NOT NULL,
  on_hand_after numeric(18,4) NOT NULL,
  reserved_after numeric(18,4) NOT NULL,
  reference_type text,
  reference_id uuid,
  actor_membership_id uuid,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, product_id) REFERENCES products(workspace_id, id),
  FOREIGN KEY (workspace_id, warehouse_id) REFERENCES warehouses(workspace_id, id),
  FOREIGN KEY (workspace_id, actor_membership_id) REFERENCES memberships(workspace_id, id)
);
CREATE INDEX stock_movements_lookup_idx ON stock_movements(workspace_id, product_id, warehouse_id, created_at DESC);

CREATE FUNCTION deny_stock_movement_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER stock_movements_immutable BEFORE UPDATE OR DELETE ON stock_movements
FOR EACH ROW EXECUTE FUNCTION deny_stock_movement_mutation();

CREATE FUNCTION deny_stock_movement_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER stock_movements_no_truncate BEFORE TRUNCATE ON stock_movements
FOR EACH STATEMENT EXECUTE FUNCTION deny_stock_movement_truncate();

CREATE TABLE idempotency_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  request_hash char(64) NOT NULL,
  response_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, idempotency_key),
  UNIQUE (workspace_id, id)
);

CREATE TABLE purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  supplier_id uuid NOT NULL,
  order_number text NOT NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','PARTIALLY_RECEIVED','RECEIVED','CANCELLED')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, supplier_id) REFERENCES suppliers(workspace_id, id),
  FOREIGN KEY (workspace_id, created_by) REFERENCES memberships(workspace_id, id),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, order_number)
);

CREATE TABLE purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  purchase_order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  ordered_quantity numeric(18,4) NOT NULL CHECK (ordered_quantity > 0),
  received_quantity numeric(18,4) NOT NULL DEFAULT 0 CHECK (received_quantity >= 0),
  unit_cost numeric(18,4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  FOREIGN KEY (workspace_id, purchase_order_id) REFERENCES purchase_orders(workspace_id, id),
  FOREIGN KEY (workspace_id, product_id) REFERENCES products(workspace_id, id),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, id, product_id),
  CHECK (received_quantity <= ordered_quantity)
);

CREATE TABLE goods_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  purchase_order_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  idempotency_record_id uuid NOT NULL,
  received_by uuid NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, purchase_order_id) REFERENCES purchase_orders(workspace_id, id),
  FOREIGN KEY (workspace_id, warehouse_id) REFERENCES warehouses(workspace_id, id),
  FOREIGN KEY (workspace_id, idempotency_record_id) REFERENCES idempotency_records(workspace_id, id),
  FOREIGN KEY (workspace_id, received_by) REFERENCES memberships(workspace_id, id),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, idempotency_record_id)
);

CREATE TABLE goods_receipt_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  receipt_id uuid NOT NULL,
  purchase_order_line_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity numeric(18,4) NOT NULL CHECK (quantity > 0),
  FOREIGN KEY (workspace_id, receipt_id) REFERENCES goods_receipts(workspace_id, id),
  FOREIGN KEY (workspace_id, purchase_order_line_id, product_id) REFERENCES purchase_order_lines(workspace_id, id, product_id),
  FOREIGN KEY (workspace_id, product_id) REFERENCES products(workspace_id, id)
);

CREATE TABLE reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  reference text NOT NULL CHECK (length(trim(reference)) BETWEEN 2 AND 120),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','RELEASED','CONSUMED')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, created_by) REFERENCES memberships(workspace_id, id),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, reference)
);
CREATE TABLE reservation_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  reservation_id uuid NOT NULL,
  product_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  quantity numeric(18,4) NOT NULL CHECK (quantity > 0),
  FOREIGN KEY (workspace_id, reservation_id) REFERENCES reservations(workspace_id, id),
  FOREIGN KEY (workspace_id, product_id) REFERENCES products(workspace_id, id),
  FOREIGN KEY (workspace_id, warehouse_id) REFERENCES warehouses(workspace_id, id),
  UNIQUE (workspace_id, reservation_id, product_id, warehouse_id)
);

CREATE TABLE transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  transfer_number text NOT NULL,
  from_warehouse_id uuid NOT NULL,
  to_warehouse_id uuid NOT NULL,
  transit_warehouse_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','IN_TRANSIT','RECEIVED','CANCELLED')),
  created_by uuid NOT NULL,
  dispatched_at timestamptz,
  received_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, from_warehouse_id) REFERENCES warehouses(workspace_id, id),
  FOREIGN KEY (workspace_id, to_warehouse_id) REFERENCES warehouses(workspace_id, id),
  FOREIGN KEY (workspace_id, transit_warehouse_id) REFERENCES warehouses(workspace_id, id),
  FOREIGN KEY (workspace_id, created_by) REFERENCES memberships(workspace_id, id),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, transfer_number),
  CHECK (from_warehouse_id <> to_warehouse_id),
  CHECK (from_warehouse_id <> transit_warehouse_id AND to_warehouse_id <> transit_warehouse_id)
);
CREATE TABLE transfer_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  transfer_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity numeric(18,4) NOT NULL CHECK (quantity > 0),
  FOREIGN KEY (workspace_id, transfer_id) REFERENCES transfers(workspace_id, id),
  FOREIGN KEY (workspace_id, product_id) REFERENCES products(workspace_id, id),
  UNIQUE (workspace_id, transfer_id, product_id)
);

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_membership_id uuid,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, actor_membership_id) REFERENCES memberships(workspace_id, id)
);
CREATE INDEX audit_logs_timeline_idx ON audit_logs(workspace_id, created_at DESC);
