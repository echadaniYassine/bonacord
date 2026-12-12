-- Up Migration

-- Bonacord core schema.
-- Money is stored as integer minor units (MAD centimes): 48,600.00 MAD = 4860000.
-- Ids are bigint identity; pages address requests by their number (DA-2026-0142), never by raw id.

CREATE TABLE departments (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
  manager_id  bigint,            -- FK added below (users <-> departments are circular)
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT departments_name_unique UNIQUE (name)
);

CREATE TABLE users (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  email          text NOT NULL CHECK (email ~ '^[^@\s]+@[^@\s]+$'),
  password_hash  text,          -- set in milestone 3 (auth); NULL = cannot log in
  role           text NOT NULL CHECK (role IN ('EMPLOYEE', 'MANAGER', 'FINANCE', 'ADMIN')),
  department_id  bigint REFERENCES departments (id),
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  -- employees and managers always belong to a department
  CONSTRAINT users_department_required
    CHECK (role IN ('FINANCE', 'ADMIN') OR department_id IS NOT NULL)
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

ALTER TABLE departments
  ADD CONSTRAINT departments_manager_fk FOREIGN KEY (manager_id) REFERENCES users (id);

CREATE TABLE budgets (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  department_id    bigint NOT NULL REFERENCES departments (id),
  fiscal_year      integer NOT NULL CHECK (fiscal_year BETWEEN 2000 AND 2100),
  amount_minor     bigint NOT NULL CHECK (amount_minor >= 0),
  committed_minor  bigint NOT NULL DEFAULT 0,
  CONSTRAINT budgets_one_per_year UNIQUE (department_id, fiscal_year),
  -- the database itself refuses a negative available amount
  CONSTRAINT budgets_committed_range CHECK (committed_minor >= 0 AND committed_minor <= amount_minor)
);

CREATE TABLE requests (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  number         text NOT NULL,
  requester_id   bigint NOT NULL REFERENCES users (id),
  department_id  bigint NOT NULL REFERENCES departments (id),
  fiscal_year    integer NOT NULL CHECK (fiscal_year BETWEEN 2000 AND 2100),
  title          text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  justification  text NOT NULL DEFAULT '' CHECK (length(justification) <= 4000),
  needed_by      date,
  status         text NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
                   'DRAFT', 'SUBMITTED', 'MANAGER_APPROVED', 'FINANCE_APPROVED',
                   'ORDERED', 'REJECTED', 'RETURNED', 'CANCELLED')),
  total_minor    bigint NOT NULL DEFAULT 0 CHECK (total_minor >= 0),
  version        integer NOT NULL DEFAULT 1 CHECK (version >= 1),  -- optimistic locking
  submitted_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT requests_number_unique UNIQUE (number),
  CONSTRAINT requests_number_format CHECK (number ~ '^DA-[0-9]{4}-[0-9]{4,}$'),
  -- anything past DRAFT must have been submitted with a justification
  CONSTRAINT requests_submitted_fields CHECK (
    status = 'DRAFT' OR (submitted_at IS NOT NULL AND length(trim(justification)) > 0)
  )
);
CREATE INDEX requests_department_status_idx ON requests (department_id, status);
CREATE INDEX requests_requester_idx ON requests (requester_id);
CREATE INDEX requests_status_submitted_idx ON requests (status, submitted_at);

CREATE TABLE request_items (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id        bigint NOT NULL REFERENCES requests (id) ON DELETE CASCADE,
  position          integer NOT NULL CHECK (position >= 1),
  description       text NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 300),
  quantity          integer NOT NULL CHECK (quantity BETWEEN 1 AND 100000),
  unit_price_minor  bigint NOT NULL CHECK (unit_price_minor >= 0),
  line_total_minor  bigint GENERATED ALWAYS AS (quantity * unit_price_minor) STORED,
  CONSTRAINT request_items_position_unique UNIQUE (request_id, position)
);

CREATE TABLE approvals (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id   bigint NOT NULL REFERENCES requests (id),
  step         text NOT NULL CHECK (step IN ('MANAGER', 'FINANCE')),
  approver_id  bigint NOT NULL REFERENCES users (id),
  decision     text NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED', 'RETURNED')),
  comment      text NOT NULL DEFAULT '' CHECK (length(comment) <= 2000),
  decided_at   timestamptz NOT NULL DEFAULT now(),
  -- rejecting or returning always needs a reason
  CONSTRAINT approvals_comment_required CHECK (decision = 'APPROVED' OR length(trim(comment)) > 0)
);
CREATE INDEX approvals_request_idx ON approvals (request_id, decided_at);
CREATE INDEX approvals_approver_idx ON approvals (approver_id, decided_at);

CREATE TABLE purchase_orders (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id  bigint NOT NULL REFERENCES requests (id),
  po_number   text NOT NULL,
  issued_by   bigint NOT NULL REFERENCES users (id),
  issued_at   timestamptz NOT NULL DEFAULT now(),
  pdf_path    text,
  CONSTRAINT purchase_orders_one_per_request UNIQUE (request_id),
  CONSTRAINT purchase_orders_number_unique UNIQUE (po_number),
  CONSTRAINT purchase_orders_number_format CHECK (po_number ~ '^BC-[0-9]{4}-[0-9]{4,}$')
);

CREATE TABLE notifications (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recipient_id  bigint NOT NULL REFERENCES users (id),
  type          text NOT NULL CHECK (type IN (
                  'REQUEST_SUBMITTED', 'REQUEST_APPROVED', 'REQUEST_REJECTED',
                  'REQUEST_RETURNED', 'REQUEST_CANCELLED', 'PO_ISSUED')),
  request_id    bigint REFERENCES requests (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  read_at       timestamptz
);
CREATE INDEX notifications_unread_idx ON notifications (recipient_id, created_at DESC) WHERE read_at IS NULL;

-- keep updated_at honest on requests
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER requests_set_updated_at
  BEFORE UPDATE ON requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Down Migration

DROP TABLE notifications;
DROP TABLE purchase_orders;
DROP TABLE approvals;
DROP TABLE request_items;
DROP TABLE requests;
DROP FUNCTION set_updated_at();
DROP TABLE budgets;
ALTER TABLE departments DROP CONSTRAINT departments_manager_fk;
DROP TABLE users;
DROP TABLE departments;
