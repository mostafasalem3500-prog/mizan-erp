-- 3.68.0 — depreciation by policy (methods, classes, prospective changes), warehouse settings, the maintenance
-- department (equipment, buildings, devices: breakdowns, preventive and periodic work) and the fleet.

-- ───────────── fixed assets ─────────────
-- an asset class carries the policy its assets start from: method, life, residual share and the three accounts
CREATE TABLE IF NOT EXISTS asset_categories (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id          uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name                text NOT NULL,
  method              text NOT NULL DEFAULT 'SL',      -- SL | DB | DDB | SYD | UOP | NONE
  life_months         int  NOT NULL DEFAULT 60,
  salvage_pct         numeric(7,4) NOT NULL DEFAULT 0,
  db_rate             numeric(7,4),                    -- yearly % of the carrying amount (DB)
  asset_account_id    uuid REFERENCES accounts(id) ON DELETE SET NULL,
  acc_dep_account_id  uuid REFERENCES accounts(id) ON DELETE SET NULL,
  dep_exp_account_id  uuid REFERENCES accounts(id) ON DELETE SET NULL,
  is_active           boolean NOT NULL DEFAULT true,
  is_demo             boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES asset_categories(id) ON DELETE SET NULL;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS method text NOT NULL DEFAULT 'SL';
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS db_rate numeric(7,4);
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS convention text NOT NULL DEFAULT 'FULL_MONTH';   -- FULL_MONTH | NEXT_MONTH | MID_MONTH | DAYS
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS dep_start date;                                    -- the first month that carries depreciation
-- what depreciation is computed from, since the last change of estimate / addition / impairment:
-- {start, ff, carrying, salvage, months, method, dbRate, switchToSl}
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS basis jsonb;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS opening_accumulated numeric(18,2) NOT NULL DEFAULT 0;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS opening_date date;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS total_units numeric(18,3);
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS units_used numeric(18,3) NOT NULL DEFAULT 0;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS unit_name text;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS impairment numeric(18,2) NOT NULL DEFAULT 0;      -- part of `accumulated`
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS cost_center_id uuid REFERENCES cost_centers(id) ON DELETE SET NULL;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS location text;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS custodian text;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS serial_no text;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS tag text;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS warranty_end date;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS disposed_at date;
ALTER TABLE fixed_assets ADD COLUMN IF NOT EXISTS disposal_proceeds numeric(18,2);
UPDATE fixed_assets f SET disposed_at = COALESCE((SELECT MAX(e.date) FROM journal_entries e WHERE e.company_id=f.company_id AND e.source_type='ASSET' AND e.source_id=f.id AND e.type='ASSET' AND e.memo LIKE 'استبعاد%'), f.last_depreciation, f.acquisition_date)
 WHERE f.status='DISPOSED' AND f.disposed_at IS NULL;
-- what each asset was recorded with (assets entered with depreciation already taken): the register's total less the months posted here
UPDATE fixed_assets f SET opening_accumulated = GREATEST(0, f.accumulated - COALESCE((SELECT SUM(d.amount) FROM asset_depreciations d WHERE d.asset_id=f.id), 0))
 WHERE f.opening_accumulated = 0 AND f.basis IS NULL;

-- additions, changes of estimate, impairment, moves between places, disposal — what happened to an asset after it was bought
CREATE TABLE IF NOT EXISTS asset_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  asset_id    uuid NOT NULL REFERENCES fixed_assets(id) ON DELETE CASCADE,
  date        date NOT NULL,
  kind        text NOT NULL,          -- ADDITION | ESTIMATE | IMPAIRMENT | TRANSFER | DISPOSAL
  amount      numeric(18,2) NOT NULL DEFAULT 0,
  data        jsonb,
  note        text,
  journal_id  uuid,
  created_by  text,
  is_demo     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS asset_events_idx ON asset_events (asset_id, date);
-- units produced / hours run / kilometres in a month, for assets depreciated by use
CREATE TABLE IF NOT EXISTS asset_usage (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  asset_id    uuid NOT NULL REFERENCES fixed_assets(id) ON DELETE CASCADE,
  period_end  date NOT NULL,
  units       numeric(18,3) NOT NULL CHECK (units >= 0),
  note        text,
  UNIQUE (asset_id, period_end)
);

-- ───────────── warehouses ─────────────
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'MAIN';        -- MAIN | RETAIL | RAW | FINISHED | SPARE | TRANSIT | DAMAGED | CONSIGNMENT
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS keeper text;
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS negative text NOT NULL DEFAULT 'INHERIT'; -- INHERIT | BLOCK : BLOCK refuses any issue beyond the balance
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS sellable boolean NOT NULL DEFAULT true;   -- sales and the point of sale may issue from it
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS frozen boolean NOT NULL DEFAULT false;    -- closed for a stock count: nothing moves but the count itself
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS frozen_at timestamptz;
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS frozen_by text;
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS notes text;
CREATE TABLE IF NOT EXISTS warehouse_levels (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  warehouse_id  uuid NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  product_id    uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  min_qty       numeric(18,3),
  max_qty       numeric(18,3),
  bin           text,                    -- aisle / shelf / bin
  UNIQUE (warehouse_id, product_id)
);

-- ───────────── maintenance ─────────────
CREATE TABLE IF NOT EXISTS maint_assets (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  code            text NOT NULL,
  name            text NOT NULL,
  kind            text NOT NULL DEFAULT 'EQUIPMENT',   -- EQUIPMENT | BUILDING | DEVICE | VEHICLE | FACILITY
  category        text,
  parent_id       uuid REFERENCES maint_assets(id) ON DELETE SET NULL,
  location        text,
  branch_id       uuid REFERENCES branches(id) ON DELETE SET NULL,
  cost_center_id  uuid REFERENCES cost_centers(id) ON DELETE SET NULL,
  manufacturer    text,
  model           text,
  serial_no       text,
  purchase_date   date,
  warranty_end    date,
  criticality     text NOT NULL DEFAULT 'B',           -- A (stops the business) | B | C
  status          text NOT NULL DEFAULT 'ACTIVE',      -- ACTIVE | DOWN | RETIRED
  meter_unit      text,                                -- HOURS | KM | CYCLES
  meter           numeric(18,1) NOT NULL DEFAULT 0,
  fixed_asset_id  uuid REFERENCES fixed_assets(id) ON DELETE SET NULL,
  work_center_id  uuid REFERENCES mfg_work_centers(id) ON DELETE SET NULL,
  vehicle_id      uuid,
  notes           text,
  is_demo         boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);
CREATE TABLE IF NOT EXISTS maint_plans (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  asset_id        uuid NOT NULL REFERENCES maint_assets(id) ON DELETE CASCADE,
  title           text NOT NULL,
  kind            text NOT NULL DEFAULT 'PREVENTIVE',  -- PREVENTIVE | PERIODIC | INSPECTION | CALIBRATION | LUBRICATION | CLEANING
  basis           text NOT NULL DEFAULT 'TIME',        -- TIME | METER
  every_days      int,
  every_meter     numeric(18,1),
  lead_days       int NOT NULL DEFAULT 7,              -- the order is raised this many days before it is due
  lead_meter      numeric(18,1) NOT NULL DEFAULT 0,
  last_done_date  date,
  last_done_meter numeric(18,1),
  next_due_date   date,
  next_due_meter  numeric(18,1),
  checklist       jsonb NOT NULL DEFAULT '[]',
  est_minutes     int,
  est_cost        numeric(18,2),
  assigned_to     text,
  is_active       boolean NOT NULL DEFAULT true,
  is_demo         boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS maint_orders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  number           text NOT NULL,
  asset_id         uuid NOT NULL REFERENCES maint_assets(id) ON DELETE CASCADE,
  plan_id          uuid REFERENCES maint_plans(id) ON DELETE SET NULL,
  type             text NOT NULL DEFAULT 'CORRECTIVE',  -- CORRECTIVE | EMERGENCY | PREVENTIVE | PERIODIC | INSPECTION | IMPROVEMENT
  priority         text NOT NULL DEFAULT 'NORMAL',      -- LOW | NORMAL | HIGH | URGENT
  status           text NOT NULL DEFAULT 'OPEN',        -- REQUESTED | OPEN | IN_PROGRESS | ON_HOLD | DONE | CANCELLED
  title            text NOT NULL,
  description      text,
  reported_by      text,
  reported_at      timestamptz NOT NULL DEFAULT now(),
  due_date         date,
  stopped          boolean NOT NULL DEFAULT false,      -- the asset stood still because of it
  failure_at       timestamptz,
  started_at       timestamptz,
  finished_at      timestamptz,
  downtime_minutes numeric(14,1) NOT NULL DEFAULT 0,
  failure_code     text,                                -- MECHANICAL | ELECTRICAL | WEAR | MISUSE | NO_PM | POWER | SOFTWARE | ACCIDENT | OTHER
  root_cause       text,
  resolution       text,
  assigned_to      text,
  checklist        jsonb NOT NULL DEFAULT '[]',
  parts            jsonb NOT NULL DEFAULT '[]',
  labor            jsonb NOT NULL DEFAULT '[]',
  external         jsonb NOT NULL DEFAULT '[]',
  parts_cost       numeric(18,2) NOT NULL DEFAULT 0,
  labor_cost       numeric(18,2) NOT NULL DEFAULT 0,
  external_cost    numeric(18,2) NOT NULL DEFAULT 0,
  meter_at         numeric(18,1),
  cost_center_id   uuid REFERENCES cost_centers(id) ON DELETE SET NULL,
  created_by       text,
  is_demo          boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, number)
);
CREATE INDEX IF NOT EXISTS maint_orders_idx ON maint_orders (company_id, status, asset_id);
CREATE TABLE IF NOT EXISTS maint_meter_logs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  asset_id    uuid NOT NULL REFERENCES maint_assets(id) ON DELETE CASCADE,
  date        date NOT NULL,
  reading     numeric(18,1) NOT NULL,
  source      text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS maint_meter_idx ON maint_meter_logs (asset_id, date);

-- ───────────── fleet ─────────────
CREATE TABLE IF NOT EXISTS fleet_vehicles (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  code            text NOT NULL,
  plate           text NOT NULL,
  name            text NOT NULL,                       -- «تويوتا هايلكس 2023»
  type            text NOT NULL DEFAULT 'CAR',         -- CAR | PICKUP | VAN | TRUCK | BUS | MOTORCYCLE | EQUIPMENT
  make            text,
  model           text,
  year            int,
  color           text,
  vin             text,
  engine_no       text,
  fuel_type       text NOT NULL DEFAULT 'PETROL_91',   -- PETROL_91 | PETROL_95 | DIESEL | ELECTRIC | HYBRID | GAS
  tank_liters     numeric(8,1),
  seats           int,
  payload_kg      numeric(10,1),
  ownership       text NOT NULL DEFAULT 'OWNED',       -- OWNED | LEASED | RENTED
  purchase_date   date,
  purchase_price  numeric(18,2),
  odometer        numeric(12,1) NOT NULL DEFAULT 0,
  status          text NOT NULL DEFAULT 'ACTIVE',      -- ACTIVE | IN_MAINTENANCE | OUT_OF_SERVICE | SOLD
  driver_name     text,
  driver_phone    text,
  driver_license  text,
  driver_license_end date,
  employee_id     uuid REFERENCES employees(id) ON DELETE SET NULL,
  branch_id       uuid REFERENCES branches(id) ON DELETE SET NULL,
  cost_center_id  uuid REFERENCES cost_centers(id) ON DELETE SET NULL,
  fixed_asset_id  uuid REFERENCES fixed_assets(id) ON DELETE SET NULL,
  maint_asset_id  uuid REFERENCES maint_assets(id) ON DELETE SET NULL,
  notes           text,
  is_demo         boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);
CREATE UNIQUE INDEX IF NOT EXISTS fleet_plate_idx ON fleet_vehicles (company_id, plate);
-- registration, insurance, periodic inspection, operating card: each renewal is a row, the newest of a kind is the one in force
CREATE TABLE IF NOT EXISTS fleet_documents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  vehicle_id  uuid NOT NULL REFERENCES fleet_vehicles(id) ON DELETE CASCADE,
  kind        text NOT NULL,              -- REGISTRATION | INSURANCE | INSPECTION | OPERATING_CARD | LEASE | OTHER
  number      text,
  issuer      text,
  issue_date  date,
  expiry_date date NOT NULL,
  cost        numeric(18,2) NOT NULL DEFAULT 0,
  expense_id  uuid,
  notes       text,
  is_demo     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fleet_documents_idx ON fleet_documents (company_id, expiry_date);
CREATE TABLE IF NOT EXISTS fleet_fuel (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  vehicle_id  uuid NOT NULL REFERENCES fleet_vehicles(id) ON DELETE CASCADE,
  date        date NOT NULL,
  odometer    numeric(12,1) NOT NULL,
  liters      numeric(10,2) NOT NULL CHECK (liters > 0),
  amount      numeric(18,2) NOT NULL DEFAULT 0,       -- what was paid, VAT included
  full_tank   boolean NOT NULL DEFAULT true,
  station     text,
  driver_name text,
  expense_id  uuid,
  notes       text,
  is_demo     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fleet_fuel_idx ON fleet_fuel (vehicle_id, odometer);
CREATE TABLE IF NOT EXISTS fleet_trips (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  number      text NOT NULL,
  vehicle_id  uuid NOT NULL REFERENCES fleet_vehicles(id) ON DELETE CASCADE,
  driver_name text,
  date        date NOT NULL,
  return_date date,
  origin      text,
  destination text,
  purpose     text,
  odo_start   numeric(12,1),
  odo_end     numeric(12,1),
  status      text NOT NULL DEFAULT 'OPEN',           -- OPEN | DONE | CANCELLED
  cost_center_id uuid REFERENCES cost_centers(id) ON DELETE SET NULL,
  notes       text,
  is_demo     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, number)
);
CREATE TABLE IF NOT EXISTS fleet_incidents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  vehicle_id  uuid NOT NULL REFERENCES fleet_vehicles(id) ON DELETE CASCADE,
  kind        text NOT NULL,              -- VIOLATION | ACCIDENT
  date        date NOT NULL,
  reference   text,                       -- violation number / accident report number
  description text,
  place       text,
  driver_name text,
  amount      numeric(18,2) NOT NULL DEFAULT 0,       -- the fine, or the repair the establishment bears
  borne_by    text NOT NULL DEFAULT 'COMPANY',        -- COMPANY | DRIVER | INSURANCE
  status      text NOT NULL DEFAULT 'OPEN',           -- OPEN | PAID | OBJECTED | CLOSED
  paid_date   date,
  expense_id  uuid,
  notes       text,
  is_demo     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- who drove which vehicle and when: the history behind «driver_name»
CREATE TABLE IF NOT EXISTS fleet_assignments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  vehicle_id  uuid NOT NULL REFERENCES fleet_vehicles(id) ON DELETE CASCADE,
  driver_name text NOT NULL,
  employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
  from_date   date NOT NULL,
  to_date     date,
  odo_from    numeric(12,1),
  odo_to      numeric(12,1),
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
