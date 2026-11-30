-- 3.69.0 — customer relationship management, and incentive schemes with targets.

-- ───────────────────────── CRM ─────────────────────────
-- The stages an opportunity moves through. Each carries the chance of winning it, which weighs the forecast.
CREATE TABLE IF NOT EXISTS crm_stages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  sort        integer NOT NULL DEFAULT 0,
  probability numeric(5,2) NOT NULL DEFAULT 0,
  kind        text NOT NULL DEFAULT 'OPEN' CHECK (kind IN ('OPEN','WON','LOST')),
  on_quote    boolean NOT NULL DEFAULT false,              -- an opportunity that gets a quotation moves up to this stage
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);

-- Someone who showed interest and is not a customer yet.
CREATE TABLE IF NOT EXISTS crm_leads (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  number         text NOT NULL,
  name           text NOT NULL,
  company_name   text,
  job_title      text,
  phone          text,
  email          text,
  city           text,
  source         text NOT NULL DEFAULT 'OTHER',
  campaign       text,
  status         text NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','CONTACTED','QUALIFIED','UNQUALIFIED','CONVERTED')),
  rating         text NOT NULL DEFAULT 'WARM' CHECK (rating IN ('COLD','WARM','HOT')),
  interest       text,
  expected_value numeric(18,2) NOT NULL DEFAULT 0,
  sales_rep_id   uuid REFERENCES sales_reps(id) ON DELETE SET NULL,
  partner_id     uuid REFERENCES partners(id) ON DELETE SET NULL,
  opportunity_id uuid,
  converted_at   timestamptz,
  lost_reason    text,
  notes          text,
  via            text NOT NULL DEFAULT 'MANUAL',          -- MANUAL | FORM (the public form) | IMPORT
  created_by     text,
  is_demo        boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_leads_co ON crm_leads(company_id, status, created_at DESC);

-- A sale being worked on: who, how much, how likely, and when it should close.
CREATE TABLE IF NOT EXISTS crm_opportunities (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  number         text NOT NULL,
  title          text NOT NULL,
  partner_id     uuid REFERENCES partners(id) ON DELETE SET NULL,
  lead_id        uuid REFERENCES crm_leads(id) ON DELETE SET NULL,
  contact_name   text,
  contact_phone  text,
  contact_email  text,
  stage_id       uuid NOT NULL REFERENCES crm_stages(id),
  status         text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','WON','LOST')),
  sales_rep_id   uuid REFERENCES sales_reps(id) ON DELETE SET NULL,
  amount         numeric(18,2) NOT NULL DEFAULT 0,
  probability    numeric(5,2),                             -- null: the stage's
  expected_close date,
  source         text,
  next_step      text,
  quotation_id   uuid,
  invoice_id     uuid,
  won_amount     numeric(18,2),
  closed_at      date,
  lost_reason    text,
  lost_note      text,
  competitor     text,
  stage_since    timestamptz NOT NULL DEFAULT now(),
  history        jsonb NOT NULL DEFAULT '[]'::jsonb,       -- [{at, by, from, to}]
  notes          text,
  created_by     text,
  is_demo        boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_opps_co ON crm_opportunities(company_id, status, stage_id);
CREATE INDEX IF NOT EXISTS crm_opps_partner ON crm_opportunities(partner_id) WHERE partner_id IS NOT NULL;

-- A quotation made from an opportunity carries it; so does the invoice the quotation becomes, and posting it wins the opportunity.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS crm_opp_id uuid;
CREATE INDEX IF NOT EXISTS invoices_crm_opp ON invoices(crm_opp_id) WHERE crm_opp_id IS NOT NULL;
-- The public «contact us» form finds its establishment by a token kept in the settings.
CREATE INDEX IF NOT EXISTS companies_crm_form ON companies ((accounting->'crm'->>'formToken')) WHERE accounting->'crm'->>'formToken' IS NOT NULL;

-- ───────────────────────── incentive schemes ─────────────────────────
-- A scheme: who takes part, what is measured (each with a weight), what a period is worth at 100%, and how achievement turns into pay.
CREATE TABLE IF NOT EXISTS incentive_schemes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  description text,
  period      text NOT NULL DEFAULT 'MONTH' CHECK (period IN ('MONTH','QUARTER','HALF','YEAR')),
  basis       text NOT NULL DEFAULT 'FIXED' CHECK (basis IN ('FIXED','BASIC','GROSS')),
  basis_value numeric(18,3) NOT NULL DEFAULT 0,            -- an amount per period, or a percentage of the salary of the period
  kpis        jsonb NOT NULL DEFAULT '[]'::jsonb,           -- [{key, label, source, weight, direction, capPct, floorPct}]
  curve       jsonb NOT NULL DEFAULT '{}'::jsonb,           -- {mode, gatePct, capPct, accelerator, steps:[{from, pay}]}
  prorate     boolean NOT NULL DEFAULT true,
  is_active   boolean NOT NULL DEFAULT true,
  is_demo     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS incentive_members (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  scheme_id   uuid NOT NULL REFERENCES incentive_schemes(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  basis_value numeric(18,3),                                -- this member's own amount or percentage, when it differs
  is_active   boolean NOT NULL DEFAULT true,
  UNIQUE (scheme_id, employee_id)
);
-- The target of one measure for one member in one period — and, for a measure entered by hand, what was achieved.
CREATE TABLE IF NOT EXISTS incentive_targets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  scheme_id   uuid NOT NULL REFERENCES incentive_schemes(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  period_from date NOT NULL,
  kpi         text NOT NULL,
  target      numeric(18,3) NOT NULL DEFAULT 0,
  actual      numeric(18,3),
  note        text,
  UNIQUE (scheme_id, employee_id, period_from, kpi)
);
-- A period settled: every member's measures, score and pay as they were that day.
CREATE TABLE IF NOT EXISTS incentive_runs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  number         text NOT NULL,
  scheme_id      uuid NOT NULL REFERENCES incentive_schemes(id),
  scheme_name    text,
  period_from    date NOT NULL,
  period_to      date NOT NULL,
  status         text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','APPROVED','POSTED','PAYROLL','PAID','CANCELLED')),
  lines          jsonb NOT NULL DEFAULT '[]'::jsonb,
  total          numeric(18,2) NOT NULL DEFAULT 0,
  entry_id       uuid,
  pay_entry_id   uuid,
  payroll_period text,
  created_by     text,
  created_by_id  uuid,
  approved_by    text,
  approved_at    timestamptz,
  paid_at        date,
  is_demo        boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS incentive_runs_one ON incentive_runs(scheme_id, period_from) WHERE status <> 'CANCELLED';
