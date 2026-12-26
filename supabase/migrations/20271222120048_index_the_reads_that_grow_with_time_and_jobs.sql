-- Three reads walked a company's whole past because no index bounded them: the clock's own day, a week of
-- recorded time, and a job by its number (werk-flow/werkflow-planning#1300). The time reads ask for rows that
-- are still open or ended after a day; `ended_at` as the last key serves both halves of that condition.
-- supabase/tests/hot_read_volume.sql fails without them. No existing index is dropped or changed.
create index time_sessions_org_user_ended_idx on public.time_sessions (organization_id, user_id, ended_at);
create index time_segments_org_employee_ended_idx on public.time_segments (organization_id, employee_record_id, ended_at);
create index jobs_org_number_idx on public.jobs (organization_id, job_number);
