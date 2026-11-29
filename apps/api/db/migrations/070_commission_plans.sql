-- 3.65.0: commission plans — how a representative's commission is computed, by one rule or several

CREATE TABLE IF NOT EXISTS commission_plans (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  description text,
  rules       jsonb NOT NULL DEFAULT '[]',
  gate_pct    numeric(7,2),          -- nothing is earned below this share of the target
  cap         numeric(18,2),         -- the most a period may pay
  is_active   boolean NOT NULL DEFAULT true,
  is_demo     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
ALTER TABLE sales_reps ADD COLUMN IF NOT EXISTS plan_id uuid;
ALTER TABLE sales_reps ADD COLUMN IF NOT EXISTS employee_id uuid;
ALTER TABLE sales_reps ADD COLUMN IF NOT EXISTS team text;
ALTER TABLE commission_runs ADD COLUMN IF NOT EXISTS plan_name text;
ALTER TABLE commission_runs ADD COLUMN IF NOT EXISTS payroll_item_id uuid;
-- a settlement may be handed to the payroll instead of being accrued and paid in cash
ALTER TABLE commission_runs DROP CONSTRAINT IF EXISTS commission_runs_status_check;
ALTER TABLE commission_runs ADD CONSTRAINT commission_runs_status_check CHECK (status IN ('POSTED','PAID','CANCELLED','PAYROLL'));

-- 3.65.0: letters issued to employees (salary certificate, employment letter, experience certificate) — numbered and kept
CREATE TABLE IF NOT EXISTS hr_letters (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id  uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  number       text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('SALARY','EMPLOYMENT','EXPERIENCE')),
  date         date NOT NULL,
  addressed_to text,
  data         jsonb NOT NULL,
  created_by   text,
  is_demo      boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, number)
);
CREATE INDEX IF NOT EXISTS hr_letters_emp_idx ON hr_letters (company_id, employee_id, date DESC);
