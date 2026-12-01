-- 3.71.0: cancelling the last posted progress certificate, the warranty period of a contract (retention falls due at
-- its end), and a rotation of work shifts for an employee.
ALTER TABLE proj_certificates ADD COLUMN IF NOT EXISTS recovery_applied numeric(18,2);
ALTER TABLE proj_certificates ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE proj_certificates ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE proj_certificates ADD COLUMN IF NOT EXISTS cancel_note_id uuid;
ALTER TABLE proj_certificates ADD COLUMN IF NOT EXISTS cancel_debit_id uuid;
ALTER TABLE proj_contracts ADD COLUMN IF NOT EXISTS warranty_months int;
ALTER TABLE proj_contracts ADD COLUMN IF NOT EXISTS handover_date date;
-- {shifts: [shift id …], weeks: n, from: 'YYYY-MM-DD'} — the shift in force changes every n weeks counted from «from»
ALTER TABLE employees ADD COLUMN IF NOT EXISTS shift_rotation jsonb;
