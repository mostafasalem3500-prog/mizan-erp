-- 3.67.0 — the demo edition needs no table. This migration serves: temporary access and sign-in hours for members,
-- work-centre stoppages (for OEE) and their maintenance interval, subscription coupons and cancellation codes,
-- rental hand-over inspections and the assets' maintenance interval.

-- a member whose access ends on a date (an outside auditor), and the days and hours he may sign in
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS expires_at date;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS access_hours jsonb;   -- {days:[0..6] (0 = Sunday), from:"08:00", to:"18:00"}

-- manufacturing: time a work centre stood still, and why — availability in OEE comes from it
CREATE TABLE IF NOT EXISTS mfg_downtime (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  work_center_id uuid NOT NULL REFERENCES mfg_work_centers(id) ON DELETE CASCADE,
  order_id       uuid REFERENCES mfg_orders(id) ON DELETE SET NULL,
  date           date NOT NULL,
  minutes        numeric(12,2) NOT NULL CHECK (minutes > 0),
  reason         text NOT NULL,          -- BREAKDOWN | MAINTENANCE | SETUP | NO_MATERIAL | NO_OPERATOR | QUALITY | POWER | OTHER
  notes          text,
  created_by     text,
  is_demo        boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mfg_downtime_idx ON mfg_downtime (company_id, date);
ALTER TABLE mfg_work_centers ADD COLUMN IF NOT EXISTS maint_every_days int;
ALTER TABLE mfg_work_centers ADD COLUMN IF NOT EXISTS last_maint_date date;

-- subscriptions: discount coupons (a percentage for a number of billing periods) and why a subscriber left
CREATE TABLE IF NOT EXISTS sub_coupons (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  code        text NOT NULL,
  name        text,
  pct         numeric(5,2) NOT NULL CHECK (pct > 0 AND pct <= 100),
  periods     int NOT NULL DEFAULT 1 CHECK (periods BETWEEN 1 AND 60),
  max_uses    int,
  used        int NOT NULL DEFAULT 0,
  valid_until date,
  plan_id     uuid REFERENCES sub_plans(id) ON DELETE SET NULL,
  is_active   boolean NOT NULL DEFAULT true,
  is_demo     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS coupon_id uuid REFERENCES sub_coupons(id) ON DELETE SET NULL;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS coupon_pct numeric(5,2);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS coupon_left int NOT NULL DEFAULT 0;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS cancel_code text;   -- PRICE | NOT_USING | MOVED | COMPETITOR | SERVICE | PAYMENT | OTHER

-- rentals: the hand-over record at delivery and at return, and how often an asset is serviced
CREATE TABLE IF NOT EXISTS rental_inspections (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contract_id uuid NOT NULL REFERENCES rental_contracts(id) ON DELETE CASCADE,
  asset_id    uuid NOT NULL REFERENCES rental_assets(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('OUT','IN')),
  date        date NOT NULL,
  meter       numeric(14,2),
  fuel_pct    int,
  items       jsonb NOT NULL DEFAULT '[]',   -- [{name, ok, note}]
  notes       text,
  by_name     text,
  receiver    text,
  is_demo     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rental_inspections_idx ON rental_inspections (company_id, contract_id);
ALTER TABLE rental_assets ADD COLUMN IF NOT EXISTS maint_every_days int;
