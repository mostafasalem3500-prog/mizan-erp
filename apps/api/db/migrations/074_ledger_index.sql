-- The index every financial report leans on (accounts → their journal lines) was created in 031. It is asserted again
-- here: a database that has lost it — one was found so in testing — reads every establishment's lines for each report,
-- and a report that takes half a second takes several. Where the index exists this does nothing.
CREATE INDEX IF NOT EXISTS jl_account_idx ON journal_lines(account_id) INCLUDE (entry_id, debit, credit);
