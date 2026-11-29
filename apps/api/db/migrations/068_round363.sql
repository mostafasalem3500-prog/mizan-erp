-- 3.63.0: password reset and invitation links, approval limits by amount, sales representatives and their commission

-- one-use links: a forgotten password, or the invitation of a user the establishment added
CREATE TABLE IF NOT EXISTS user_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('RESET','INVITE')),
  token_hash  text NOT NULL UNIQUE,
  company_id  uuid REFERENCES companies(id) ON DELETE CASCADE,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
CREATE INDEX IF NOT EXISTS user_tokens_user ON user_tokens(user_id, created_at DESC);

-- what a member may post on his own, per kind of document; above it the document waits for someone who may approve it
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS amount_limits jsonb;
CREATE TABLE IF NOT EXISTS approval_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('SALE','PURCHASE','EXPENSE','PAYMENT')),
  amount         numeric(18,2) NOT NULL,
  label          text NOT NULL,
  entity_id      uuid,
  payload        jsonb,
  requested_by   uuid NOT NULL,
  requested_name text,
  status         text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  decided_by     uuid,
  decided_name   text,
  decided_at     timestamptz,
  note           text,
  result         jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS approval_requests_open ON approval_requests(company_id, status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS approval_requests_one_open ON approval_requests(entity_id) WHERE status='PENDING' AND entity_id IS NOT NULL;

-- sales representatives
CREATE TABLE IF NOT EXISTS sales_reps (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  code           text,
  name           text NOT NULL,
  phone          text,
  user_id        uuid,
  commission_pct numeric(7,3) NOT NULL DEFAULT 0,
  basis          text NOT NULL DEFAULT 'SALES' CHECK (basis IN ('SALES','COLLECTED','PROFIT')),
  target_monthly numeric(18,2) NOT NULL DEFAULT 0,
  is_active      boolean NOT NULL DEFAULT true,
  is_demo        boolean NOT NULL DEFAULT false,
  notes          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
CREATE UNIQUE INDEX IF NOT EXISTS sales_reps_user ON sales_reps(company_id, user_id) WHERE user_id IS NOT NULL;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS sales_rep_id uuid;
ALTER TABLE partners ADD COLUMN IF NOT EXISTS sales_rep_id uuid;
CREATE INDEX IF NOT EXISTS invoices_rep ON invoices(company_id, sales_rep_id, date) WHERE sales_rep_id IS NOT NULL;

-- a commission settled for a representative over a period: accrued by a journal, then paid
CREATE TABLE IF NOT EXISTS commission_runs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  number       text NOT NULL,
  rep_id       uuid NOT NULL REFERENCES sales_reps(id),
  period_from  date NOT NULL,
  period_to    date NOT NULL,
  basis        text NOT NULL,
  pct          numeric(7,3) NOT NULL,
  base_amount  numeric(18,2) NOT NULL,
  amount       numeric(18,2) NOT NULL,
  detail       jsonb,
  status       text NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED','PAID','CANCELLED')),
  entry_id     uuid,
  pay_entry_id uuid,
  paid_at      date,
  is_demo      boolean NOT NULL DEFAULT false,
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, number)
);
CREATE INDEX IF NOT EXISTS commission_runs_rep ON commission_runs(company_id, rep_id, period_from);

-- the representative used to be a name typed on the customer and the invoice: each name becomes a record
INSERT INTO sales_reps (company_id, name)
  SELECT DISTINCT company_id, btrim(salesperson) FROM (SELECT company_id, salesperson FROM partners WHERE salesperson IS NOT NULL AND btrim(salesperson) <> ''
    UNION SELECT company_id, salesperson FROM invoices WHERE salesperson IS NOT NULL AND btrim(salesperson) <> '') x
  ON CONFLICT (company_id, name) DO NOTHING;
UPDATE partners p SET sales_rep_id = r.id FROM sales_reps r WHERE r.company_id=p.company_id AND r.name=btrim(p.salesperson) AND p.sales_rep_id IS NULL AND p.salesperson IS NOT NULL;
UPDATE invoices i SET sales_rep_id = r.id FROM sales_reps r WHERE r.company_id=i.company_id AND r.name=btrim(i.salesperson) AND i.sales_rep_id IS NULL AND i.salesperson IS NOT NULL;
