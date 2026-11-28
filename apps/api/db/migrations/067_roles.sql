-- 3.61.0: roles an establishment defines for itself — which sections a member reads and writes, the special powers
-- (approving, overriding, closing), what the member may not do to saved documents, and which screens are shown.
CREATE TABLE IF NOT EXISTS company_roles (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name           text NOT NULL,
  description    text,
  perms          text[] NOT NULL DEFAULT '{}',
  limits         text[] NOT NULL DEFAULT '{}',     -- no-delete | no-cancel | no-edit
  backdate_days  int,                              -- entries dated earlier than this many days back are refused; NULL = no limit
  hidden         text[] NOT NULL DEFAULT '{}',     -- menu addresses (or g:<group>) not shown to the role
  landing        text,                             -- screen opened after signing in
  pos_only       boolean NOT NULL DEFAULT false,   -- the member works in the point of sale screen only
  created_by     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
