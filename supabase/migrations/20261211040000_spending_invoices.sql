-- Invoices on spending line items. Staff attach a file in "Record spending"
-- (or later, on the payment); the drive-folders function saves it into the
-- project's Drive folder under "Invoices" and only its Drive file id and name
-- are stored here. The invoice itself stays in Drive.

alter table public.funding_spending
  add column invoice_drive_file_id text,
  add column invoice_file_name     text check (length(invoice_file_name) <= 300);

alter table public.project_other_spending
  add column invoice_drive_file_id text,
  add column invoice_file_name     text check (length(invoice_file_name) <= 300);

grant insert (invoice_drive_file_id, invoice_file_name), update (invoice_drive_file_id, invoice_file_name)
  on public.funding_spending to authenticated;
grant insert (invoice_drive_file_id, invoice_file_name), update (invoice_drive_file_id, invoice_file_name)
  on public.project_other_spending to authenticated;
