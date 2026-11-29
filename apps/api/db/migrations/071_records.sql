-- 3.66.0: the record panel (notes, activities, attachments with thumbnails), archive folders, and the business calendar

-- a note written on a record (an invoice, a customer, an item, an employee…) by whoever works on it
CREATE TABLE IF NOT EXISTS record_notes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  entity       text NOT NULL,
  entity_id    uuid NOT NULL,
  body         text NOT NULL,
  pinned       boolean NOT NULL DEFAULT false,
  created_by   uuid,
  created_name text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS record_notes_idx ON record_notes (company_id, entity, entity_id, created_at DESC);

-- an activity is a task tied to a record: a call, a meeting, a follow-up, with a due date and whoever is to do it
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS entity text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS entity_id uuid;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'TODO';   -- TODO | CALL | MEETING | EMAIL | FOLLOWUP | DOCUMENT
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS record_label text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS result text;                          -- what came of it, written when it is done
CREATE INDEX IF NOT EXISTS tasks_record_idx ON tasks (company_id, entity, entity_id) WHERE entity IS NOT NULL;

-- attachments: a small picture of an image file (made in the browser at upload) so lists show it without fetching the file
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS thumb text;

-- the establishment's own documents are filed in folders
CREATE TABLE IF NOT EXISTS archive_folders (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name       text NOT NULL,
  parent_id  uuid REFERENCES archive_folders(id) ON DELETE SET NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS archive_folders_idx ON archive_folders (company_id, parent_id);
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS folder_id uuid;
CREATE INDEX IF NOT EXISTS attachments_folder_idx ON attachments (company_id, folder_id) WHERE folder_id IS NOT NULL;
