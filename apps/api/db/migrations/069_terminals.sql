-- 3.64.0: card terminals behind the point of sale — any provider, chosen in the settings

CREATE TABLE IF NOT EXISTS pos_terminals (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  provider    text NOT NULL DEFAULT 'OTHER',
  driver      text NOT NULL CHECK (driver IN ('MANUAL','SIMULATOR','HTTP_LOCAL','HTTP_CLOUD')),
  config      jsonb NOT NULL DEFAULT '{}',
  secret      text,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);

-- every request sent to a terminal and what came back
CREATE TABLE IF NOT EXISTS terminal_payments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  terminal_id  uuid REFERENCES pos_terminals(id) ON DELETE SET NULL,
  terminal_name text,
  amount       numeric(18,2) NOT NULL CHECK (amount > 0),
  reference    text NOT NULL,
  status       text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','DECLINED','CANCELLED','ERROR')),
  rrn          text,
  auth_code    text,
  card_scheme  text,
  masked_pan   text,
  message      text,
  raw          jsonb,
  is_test      boolean NOT NULL DEFAULT false,
  invoice_id   uuid,
  user_id      uuid,
  user_name    text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz
);
CREATE INDEX IF NOT EXISTS terminal_payments_company ON terminal_payments(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS terminal_payments_invoice ON terminal_payments(invoice_id) WHERE invoice_id IS NOT NULL;
