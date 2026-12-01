-- 3.70.0 — contracting and progress certificates, purchase requisitions with supplier quote comparison, foreign-currency
-- revaluation, impairment reversal and partial disposal of fixed assets, work shifts, and smaller additions.

-- ───────────────────────── contracting ─────────────────────────
-- A contract on a project: with the owner (CLIENT, billed by sales tax invoices) or with a subcontractor (SUBCONTRACT,
-- billed by purchase invoices). Its value is the bill of quantities; advance, retention and recovery are percentages.
CREATE TABLE IF NOT EXISTS proj_contracts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  number           text NOT NULL,
  side             text NOT NULL DEFAULT 'CLIENT' CHECK (side IN ('CLIENT','SUBCONTRACT')),
  project_id       uuid REFERENCES cost_centers(id) ON DELETE SET NULL,
  partner_id       uuid NOT NULL REFERENCES partners(id),
  title            text NOT NULL,
  reference        text,                                  -- the owner's contract number
  contract_date    date NOT NULL,
  start_date       date,
  end_date         date,
  advance_pct      numeric(6,3) NOT NULL DEFAULT 0,
  recovery_pct     numeric(6,3) NOT NULL DEFAULT 0,      -- of each certificate's work, until the advance is recovered
  retention_pct    numeric(6,3) NOT NULL DEFAULT 0,
  tax_code         text NOT NULL DEFAULT 'S',
  status           text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','COMPLETED','CLOSED','CANCELLED')),
  advance_invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL,
  advance_net      numeric(18,2) NOT NULL DEFAULT 0,      -- the advance invoiced, before tax
  recovered_net    numeric(18,2) NOT NULL DEFAULT 0,      -- recovered so far, before tax
  retention_held   numeric(18,2) NOT NULL DEFAULT 0,
  retention_released numeric(18,2) NOT NULL DEFAULT 0,
  notes            text,
  is_demo          boolean NOT NULL DEFAULT false,
  created_by       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, number)
);
CREATE INDEX IF NOT EXISTS proj_contracts_idx ON proj_contracts (company_id, status);

-- The bill of quantities. Items added by a variation order carry it.
CREATE TABLE IF NOT EXISTS proj_boq_items (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contract_id  uuid NOT NULL REFERENCES proj_contracts(id) ON DELETE CASCADE,
  code         text NOT NULL,
  description  text NOT NULL,
  unit         text,
  qty          numeric(18,3) NOT NULL CHECK (qty >= 0),
  rate         numeric(18,4) NOT NULL CHECK (rate >= 0),
  variation_id uuid,
  sort         int NOT NULL DEFAULT 0,
  UNIQUE (contract_id, code)
);

-- Variation (change) orders: quantities added or taken off existing items, and new items.
CREATE TABLE IF NOT EXISTS proj_variations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contract_id  uuid NOT NULL REFERENCES proj_contracts(id) ON DELETE CASCADE,
  number       text NOT NULL,
  date         date NOT NULL,
  title        text NOT NULL,
  reason       text,
  lines        jsonb NOT NULL DEFAULT '[]',   -- [{itemId?, code, description, unit, qtyDelta, rate}]
  amount       numeric(18,2) NOT NULL DEFAULT 0,
  status       text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','APPROVED','REJECTED')),
  decided_by   text,
  decided_at   timestamptz,
  is_demo      boolean NOT NULL DEFAULT false,
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Progress certificates (مستخلصات): cumulative quantities per item; this period = cumulative − the previous certificate.
CREATE TABLE IF NOT EXISTS proj_certificates (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contract_id      uuid NOT NULL REFERENCES proj_contracts(id) ON DELETE CASCADE,
  number           text NOT NULL,
  seq              int NOT NULL,
  date             date NOT NULL,
  period_from      date,
  period_to        date,
  is_final         boolean NOT NULL DEFAULT false,
  status           text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','POSTED','CANCELLED')),
  lines            jsonb NOT NULL DEFAULT '[]',   -- [{itemId, code, description, unit, qty, rate, prevQty, cumQty, thisQty, thisValue, cumValue}]
  work_value       numeric(18,2) NOT NULL DEFAULT 0,   -- this period, before tax
  cum_value        numeric(18,2) NOT NULL DEFAULT 0,
  retention        numeric(18,2) NOT NULL DEFAULT 0,
  recovery_net     numeric(18,2) NOT NULL DEFAULT 0,
  vat              numeric(18,2) NOT NULL DEFAULT 0,
  net_due          numeric(18,2) NOT NULL DEFAULT 0,
  invoice_id       uuid REFERENCES invoices(id) ON DELETE SET NULL,
  recovery_note_id uuid REFERENCES invoices(id) ON DELETE SET NULL,
  retention_entry_id uuid,
  approved_ref     text,                                -- the engineer's / owner's approval reference
  notes            text,
  is_demo          boolean NOT NULL DEFAULT false,
  created_by       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  posted_at        timestamptz,
  UNIQUE (contract_id, seq)
);

-- What happened to retention: held by a certificate, collected (or paid to a subcontractor) later.
CREATE TABLE IF NOT EXISTS proj_retention_moves (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contract_id    uuid NOT NULL REFERENCES proj_contracts(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('HELD','RELEASED')),
  date           date NOT NULL,
  amount         numeric(18,2) NOT NULL,
  certificate_id uuid REFERENCES proj_certificates(id) ON DELETE SET NULL,
  entry_id       uuid,
  notes          text,
  is_demo        boolean NOT NULL DEFAULT false,
  created_by     text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ───────────────────────── purchase requisitions ─────────────────────────
CREATE TABLE IF NOT EXISTS purchase_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  number         text NOT NULL,
  date           date NOT NULL,
  needed_by      date,
  requested_by   text,
  requester_id   uuid,
  department     text,
  cost_center_id uuid REFERENCES cost_centers(id) ON DELETE SET NULL,
  warehouse_id   uuid REFERENCES warehouses(id) ON DELETE SET NULL,
  priority       text NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  status         text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SUBMITTED','APPROVED','REJECTED','RFQ','ORDERED','CANCELLED')),
  lines          jsonb NOT NULL DEFAULT '[]',   -- [{key, productId, description, unit, qty, estPrice}]
  notes          text,
  decided_by     text,
  decided_at     timestamptz,
  decision_note  text,
  award          jsonb,                          -- {by, at, choice: {lineKey: supplierId}, orders: [ids]}
  is_demo        boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, number)
);
CREATE INDEX IF NOT EXISTS purchase_requests_idx ON purchase_requests (company_id, status);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS request_id uuid;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS lead_days int;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS contract_id uuid;
CREATE INDEX IF NOT EXISTS invoices_request_idx ON invoices (request_id) WHERE request_id IS NOT NULL;

-- ───────────────────────── foreign-currency revaluation ─────────────────────────
CREATE TABLE IF NOT EXISTS fx_revaluations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  date             date NOT NULL,
  reverse_on       date NOT NULL,
  lines            jsonb NOT NULL DEFAULT '[]',
  gain             numeric(18,2) NOT NULL DEFAULT 0,
  loss             numeric(18,2) NOT NULL DEFAULT 0,
  entry_id         uuid,
  reverse_entry_id uuid,
  status           text NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED','REVERSED','CANCELLED')),
  is_demo          boolean NOT NULL DEFAULT false,
  created_by       text,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fx_revaluations_idx ON fx_revaluations (company_id, date);

-- ───────────────────────── fixed assets ─────────────────────────
-- accumulated depreciation taken out with the part of an asset sold or scrapped
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS partial_out numeric(18,2) NOT NULL DEFAULT 0;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS quantity numeric(18,3);

-- ───────────────────────── work shifts ─────────────────────────
CREATE TABLE IF NOT EXISTS hr_shifts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name          text NOT NULL,
  work_start    text NOT NULL DEFAULT '08:00',
  work_hours    numeric(4,2) NOT NULL DEFAULT 8,
  grace_minutes int NOT NULL DEFAULT 10,
  ot_threshold  numeric(4,2) NOT NULL DEFAULT 0.5,
  weekend       int[] NOT NULL DEFAULT '{5}',
  color         text,
  is_active     boolean NOT NULL DEFAULT true,
  is_demo       boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
ALTER TABLE employees ADD COLUMN IF NOT EXISTS shift_id uuid REFERENCES hr_shifts(id) ON DELETE SET NULL;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS shift_id uuid;

-- fleet: a fine the driver bears goes to his payroll
ALTER TABLE fleet_incidents ADD COLUMN IF NOT EXISTS employee_id uuid REFERENCES employees(id) ON DELETE SET NULL;
ALTER TABLE fleet_incidents ADD COLUMN IF NOT EXISTS loan_id uuid;   -- the employee advance the fine became, recovered from payroll

-- subscriptions: a coupon may take a fixed amount off instead of a percentage
ALTER TABLE sub_coupons ADD COLUMN IF NOT EXISTS amount numeric(18,2);
ALTER TABLE sub_coupons ALTER COLUMN pct DROP NOT NULL;
ALTER TABLE sub_coupons DROP CONSTRAINT IF EXISTS sub_coupons_pct_check;
ALTER TABLE sub_coupons ADD CONSTRAINT sub_coupons_pct_check CHECK ((pct IS NULL OR (pct > 0 AND pct <= 100)) AND (pct IS NOT NULL OR amount > 0));
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS coupon_amount numeric(18,2);

-- rentals: the damage found at return, charged on the contract
ALTER TABLE rental_inspections ADD COLUMN IF NOT EXISTS damage_amount numeric(18,2) NOT NULL DEFAULT 0;
ALTER TABLE rental_inspections ADD COLUMN IF NOT EXISTS charged boolean NOT NULL DEFAULT false;
