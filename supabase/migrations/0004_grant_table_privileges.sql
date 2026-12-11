-- Grant schema and table privileges to authenticated (and schema usage to anon)
-- for projects where SQL Editor does not apply default privileges automatically.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
