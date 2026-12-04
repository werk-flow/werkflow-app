-- A signal belongs to one assignment, never to the job's operational state.
-- Its FK locks the assignment, not the job or the Anlage number sequence.
create table public.job_equipment_signals (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- The assignment owns its login. No profile FK adds an account lock here.
  user_id uuid not null,
  updated_at timestamptz not null default now(),
  unique (assignment_id, user_id),
  foreign key (assignment_id, organization_id) references public.job_assignments (id, organization_id) on delete cascade
);
create index job_equipment_signals_organization_id_fk_idx on public.job_equipment_signals (organization_id);
create index job_equipment_signals_assignment_id_fk_idx on public.job_equipment_signals (assignment_id, organization_id);
create index job_equipment_signals_user_id_idx on public.job_equipment_signals (user_id);
create unique index job_equipment_signals_replident_idx on public.job_equipment_signals (id, organization_id);
alter table public.job_equipment_signals replica identity using index job_equipment_signals_replident_idx;
alter table public.job_equipment_signals enable row level security;
create policy job_equipment_signals_select_own on public.job_equipment_signals
  for select to authenticated using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.job_assignments assignment
      where assignment.id = job_equipment_signals.assignment_id
        and assignment.organization_id = job_equipment_signals.organization_id
        and assignment.user_id = (select auth.uid())
        and assignment.job_id in (select app_private.get_user_assigned_job_ids((select auth.uid())))
    )
  );
revoke all on public.job_equipment_signals from public, anon, authenticated, service_role;
grant select on public.job_equipment_signals to authenticated, service_role;
alter publication supabase_realtime add table public.job_equipment_signals;
-- No deletion notice: it would expose an assignment id to the whole company.
-- Assignment removal deletes its signal, so queued events fail current RLS.

create function app_private.signal_equipment_field_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.job_equipment_signals (assignment_id, organization_id, user_id)
  select assignment.id, assignment.organization_id, assignment.user_id
  from public.job_assignments assignment
  where assignment.organization_id = new.organization_id
    and exists (
      select 1 from public.installed_equipment_work_links link
      where link.organization_id = new.organization_id and link.equipment_id = new.id
        and link.job_id = assignment.job_id
    )
  order by assignment.id
  for key share of assignment
  on conflict (assignment_id, user_id) do update set updated_at = now();
  return new;
end;
$$;
revoke all on function app_private.signal_equipment_field_change() from public, anon, authenticated, service_role;

-- Private facts, history appends and work-link version bumps do not change the card.
create trigger signal_equipment_field_change after update on public.installed_equipment
  for each row when (
    row(old.name, old.category, old.subtype, old.state, old.manufacturer,
        old.model, old.location_detail, old.source_number, old.voided_at)
    is distinct from
    row(new.name, new.category, new.subtype, new.state, new.manufacturer,
        new.model, new.location_detail, new.source_number, new.voided_at)
  ) execute function app_private.signal_equipment_field_change();
