-- 3.73.0: an invoice made from a quotation or an order keeps a link to it (until now only "(من رقم)" in the notes),
-- so a supplier's delivery time can be measured: from the order's date to the date of the invoice that received it.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS converted_from uuid;
CREATE INDEX IF NOT EXISTS invoices_converted_from_idx ON invoices(converted_from) WHERE converted_from IS NOT NULL;

-- the documents converted before: the note carries the source's number, unique within the establishment
UPDATE invoices i SET converted_from = o.id
  FROM invoices o
 WHERE i.converted_from IS NULL AND i.notes LIKE '%(من %'
   AND o.company_id = i.company_id AND o.status = 'CONVERTED' AND o.kind IN ('QUOTATION','ORDER')
   AND o.number = substring(i.notes from '\(من ([^)]+)\)\s*$');
