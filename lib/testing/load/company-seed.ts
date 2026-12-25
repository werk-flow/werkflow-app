import { isUuid } from '../../validation/uuid';

// The made-up company of the morning clock-in measurement (werk-flow/werkflow-planning#1225): five
// years of work of 40 people, 35 of them in the field with three visits a working day. It fills a
// throwaway database in bulk. The people, their sign-ins, employee records and work schedules exist
// already: the caller creates them as the app does.

export const COMPANY = {
  people: 40,
  fieldWorkers: 35,
  years: 5,
  visitsPerDay: 3,
  clients: 6_000,
  projects: 900,
  jobs: 14_500,
  openJobs: 250,
  documents: 60_000,
} as const;

const HISTORY_DAYS = COMPANY.years * 365;
/** Two people share a tour, so one job often has two people on it. */
const TOURS = Math.ceil(COMPANY.fieldWorkers / 2);

/** The jobs of a field worker's day, in visit order: today's tour. The seed's SQL uses the same rule. */
export function todaysJobNumbers(worker: number): number[] {
  const tour = Math.floor(worker / 2);
  return Array.from({ length: COMPANY.visitsPerDay }, (_, slot) => slot * TOURS + tour + 1);
}

/**
 * Temporary names of one psql session: the company, its field workers numbered from 0 (`first` is
 * number 0), its days from five years ago to four weeks ahead, and one deterministic id per kind and
 * number. Triggers are off, so every row carries what they would have set.
 */
function preamble(organizationId: string, ownerId: string, first: string): string {
  if (![organizationId, ownerId, first].every((id) => isUuid(id)))
    throw new Error('The seed takes ids only.');
  return `
set statement_timeout = 0;
set session_replication_role = replica;
create temp table ids as select '${organizationId}'::uuid org, '${ownerId}'::uuid owner;
create temp table workers as
select (row_number() over (order by member.user_id <> '${first}'::uuid, member.user_id) - 1)::int e,
  member.user_id, record.id record_id
from ids join public.organization_members member on member.organization_id = ids.org and member.role = 'employee'
  join public.employee_records record on record.organization_id = ids.org and record.user_id = member.user_id;
do $$ begin
  if (select count(*) from workers) <> ${COMPANY.fieldWorkers} then
    raise exception 'The company has % field workers, not ${COMPANY.fieldWorkers}.', (select count(*) from workers);
  end if;
end $$;
-- Working days, and today whatever weekday it is.
create temp table days as
select n, today.day - ${HISTORY_DAYS} + n as d
from (select (now() at time zone 'Europe/Berlin')::date as day) today, generate_series(0, ${HISTORY_DAYS + 28}) n
where extract(isodow from today.day - ${HISTORY_DAYS} + n) < 6 or n = ${HISTORY_DAYS};
create function pg_temp.id(p_kind text, p_number bigint) returns uuid language sql stable as $$
  select md5('${organizationId}' || p_kind || p_number)::uuid $$;
create function pg_temp.at(p_day date, p_time interval) returns timestamptz language sql immutable as $$
  select (p_day + p_time) at time zone 'Europe/Berlin' $$;
-- A tour works through its own jobs, newest today: ${TOURS} tours, each job about five visits.
create function pg_temp.job_number(p_n integer, p_e integer, p_slot integer) returns integer language sql immutable as $$
  select least(${COMPANY.jobs},
    ((case when p_n > ${HISTORY_DAYS} then (p_n - ${HISTORY_DAYS}) / 7 % 4
      else (${HISTORY_DAYS} - p_n) * ${Math.floor(COMPANY.jobs / TOURS) - COMPANY.visitsPerDay} / ${HISTORY_DAYS} end) + p_slot) * ${TOURS} + p_e / 2 + 1) $$;
`;
}

/** Customers, projects, jobs with their instructions and people, and every visit. */
export function workSql(organizationId: string, ownerId: string, first: string): string {
  return `${preamble(organizationId, ownerId, first)}
begin;
insert into public.clients(id, organization_id, name, phone, created_at)
select pg_temp.id('client', c), org, 'Kunde ' || c, '+49 30 ' || (100000 + c), now() - c * interval '6 hours'
from ids, generate_series(1, ${COMPANY.clients}) c;
insert into public.client_sites(id, organization_id, client_id, name, is_primary, street, postal_code, city, access_notes, created_by)
select pg_temp.id('site', c), org, pg_temp.id('client', c), 'Hauptstandort', true, 'Musterstraße ' || c, (10000 + c)::text,
  'Musterstadt', 'Schlüssel beim Nachbarn', owner
from ids, generate_series(1, ${COMPANY.clients}) c;
insert into public.client_contacts(id, organization_id, client_id, name, phone, is_primary, created_by)
select pg_temp.id('contact', c), org, pg_temp.id('client', c), 'Kontakt ' || c, '+49 30 ' || (200000 + c), true, owner
from ids, generate_series(1, ${COMPANY.clients}) c;
insert into public.projects(id, organization_id, client_id, name, project_number, created_by, created_at, execution_state_override)
select pg_temp.id('project', p), org, pg_temp.id('client', p), 'Projekt ' || p, 'PRJ-' || p, owner, now() - p * interval '2 days',
  case when p > 60 then 'handed_over'::public.work_execution_state end
from ids, generate_series(1, ${COMPANY.projects}) p;
insert into public.jobs(id, organization_id, title, description, job_number, created_by, client_id, site_id, contact_id, project_id,
  status, execution_state, planned_working_minutes, created_at, updated_at, planned_date)
select pg_temp.id('job', j), org, 'Auftrag ' || j, 'Anlage prüfen, Teile tauschen und die Arbeit mit Fotos belegen.', 'AUF-' || j, owner,
  pg_temp.id('client', c), pg_temp.id('site', c), pg_temp.id('contact', c),
  -- The first job of each tour today stands alone: a project's job has a longer address.
  case when j % 5 = 0 and j > ${TOURS} then pg_temp.id('project', least(${COMPANY.projects}, j / 17 + 1)) end,
  case when j <= ${COMPANY.openJobs} then 'nicht_bearbeitet' else 'fertig' end::public.job_status,
  case when j <= ${COMPANY.openJobs} then 'not_started' else 'handed_over' end::public.work_execution_state,
  150, created, created, created::date
from ids, generate_series(1, ${COMPANY.jobs}) j,
  lateral (select j * 7 % ${COMPANY.clients} + 1 as c, now() - j * interval '${HISTORY_DAYS} days' / ${COMPANY.jobs} as created) job;
insert into public.job_assignments(organization_id, job_id, user_id, assigned_by, assigned_at)
select org, pg_temp.id('job', j), user_id, owner, now()
from ids, generate_series(1, ${COMPANY.jobs}) j join workers on e / 2 = (j - 1) % ${TOURS};
insert into public.job_instruction_items(organization_id, job_id, content, is_completed, sort_order, created_by)
select org, pg_temp.id('job', j), 'Schritt ' || s || ' ausführen und prüfen', j > ${COMPANY.openJobs}, s, owner
from ids, generate_series(1, ${COMPANY.jobs}) j, generate_series(1, 3) s;
insert into public.planning_occurrences(id, organization_id, entry_kind, time_kind, job_id, start_at, end_at, created_by, created_at)
select pg_temp.id('visit', (n * 100 + e)::bigint * 10 + slot), org, 'job_visit', 'timed', pg_temp.id('job', pg_temp.job_number(n, e, slot)),
  pg_temp.at(d, interval '7 hours' + slot * interval '3 hours'), pg_temp.at(d, interval '7 hours' + slot * interval '3 hours' + interval '150 minutes'),
  owner, pg_temp.at(d - 7, interval '9 hours')
from ids, days, workers, generate_series(0, ${COMPANY.visitsPerDay - 1}) slot;
insert into public.planning_occurrence_assignments(organization_id, occurrence_id, employee_record_id, assigned_by)
select org, pg_temp.id('visit', (n * 100 + e)::bigint * 10 + slot), record_id, owner
from ids, days, workers, generate_series(0, ${COMPANY.visitsPerDay - 1}) slot;
commit;
`;
}

/**
 * The recorded time, in the rows a clock-in, a break and a clock-out write: one session a day with
 * three segments, four operations and eight events. Every twentieth day was entered by hand and
 * stands in time_entries instead. Months before the last one are closed. Then the documents, the
 * statistics, the row counts, and the proof that everybody has open work today.
 */
export function timeSql(organizationId: string, ownerId: string, first: string): string {
  return `${preamble(organizationId, ownerId, first)}
begin;
create temp table worked as
select (n * 100 + e)::bigint k, n, e, d, user_id, record_id from days, workers where n < ${HISTORY_DAYS} and n % 20 <> 0;
insert into public.time_sessions(id, organization_id, employee_record_id, user_id, status, started_at, ended_at, version, created_by, ended_by, created_at, updated_at)
select pg_temp.id('session', k), org, record_id, user_id, 'closed', pg_temp.at(d, '7 hours'), pg_temp.at(d, '16 hours'), 4, user_id, user_id,
  pg_temp.at(d, '7 hours'), pg_temp.at(d, '16 hours')
from ids, worked;
create temp table parts(part, kind, starts, ends, slot) as
values (0, 'work', interval '7 hours', interval '12 hours', 0), (1, 'break', interval '12 hours', interval '12 hours 30 minutes', null),
  (2, 'work', interval '12 hours 30 minutes', interval '16 hours', 2);
insert into public.time_segments(id, organization_id, session_id, employee_record_id, kind, allocation_kind, job_id, started_at, ended_at,
  start_source, end_source, started_by, ended_by, created_at, updated_at)
select pg_temp.id('segment', k * 10 + part), org, pg_temp.id('session', k), record_id, kind::public.time_segment_kind,
  case when slot is null then 'none' else 'job' end::public.time_allocation_kind,
  case when slot is not null then pg_temp.id('job', pg_temp.job_number(n, e, slot)) end,
  pg_temp.at(d, starts), pg_temp.at(d, ends), 'employee', 'employee', user_id, user_id, pg_temp.at(d, starts), pg_temp.at(d, ends)
from ids, worked, parts;
create temp table acts(act, kind, at, part, outcome) as
values (0, 'start', interval '7 hours', 0, 'active'), (1, 'switch', interval '12 hours', 1, 'active'),
  (2, 'switch', interval '12 hours 30 minutes', 2, 'active'), (3, 'end', interval '16 hours', 2, 'ended');
insert into public.time_operations(id, organization_id, employee_record_id, actor_id, operation_kind, request_hash, expected_session_id,
  expected_version, resulting_session_id, resulting_segment_id, resulting_version, result_payload, created_at)
select pg_temp.id('operation', k * 10 + act), org, record_id, user_id, kind::public.time_operation_kind,
  md5(k || '-' || act) || md5(act || '-' || k), case when act > 0 then session_id end, case when act > 0 then act end,
  session_id, segment_id, act + 1,
  jsonb_build_object('outcome', outcome, 'sessionId', session_id, 'segmentId', segment_id, 'version', act + 1, 'legacyBridged', false, 'replayed', false),
  pg_temp.at(d, at)
from ids, worked, acts,
  lateral (select pg_temp.id('session', k) session_id, pg_temp.id('segment', k * 10 + part) segment_id) resulting;
insert into public.time_segment_events(organization_id, session_id, segment_id, operation_id, event_type, source, actor_id, occurred_at, created_at)
select org, pg_temp.id('session', k), case when event.part is not null then pg_temp.id('segment', k * 10 + event.part) end,
  pg_temp.id('operation', k * 10 + event.act), event.type::public.time_segment_event_type, 'employee', user_id, pg_temp.at(d, acts.at), pg_temp.at(d, acts.at)
from ids, worked, (values (0, 'session_started', null::int), (0, 'segment_started', 0), (1, 'segment_ended', 0), (1, 'segment_started', 1),
  (2, 'segment_ended', 1), (2, 'segment_started', 2), (3, 'segment_ended', 2), (3, 'session_ended', null)) event(act, type, part)
  join acts on acts.act = event.act;
insert into public.time_entries(organization_id, user_id, entry_type, timestamp, status, is_manual, created_at)
select org, user_id, type, pg_temp.at(d, at), 'approved', true, pg_temp.at(d, '17 hours')
from ids, days, workers, (values ('clock_in', interval '7 hours'), ('clock_out', interval '16 hours')) entry(type, at)
where n < ${HISTORY_DAYS} and n % 20 = 0;
create temp table months as
select (to_char(month, 'YYYYMM'))::bigint m, month::date starts, (month + interval '1 month - 1 day')::date ends
from generate_series(date_trunc('month', (now() at time zone 'Europe/Berlin') - interval '${HISTORY_DAYS} days'),
  date_trunc('month', now() at time zone 'Europe/Berlin') - interval '2 months', interval '1 month') month;
insert into public.time_periods(id, organization_id, period_start_date, period_end_date, state, version, current_close_version_id, prepared_by)
select pg_temp.id('period', m), org, starts, ends, 'closed', 2, pg_temp.id('close', m), owner from ids, months;
-- A closed month names the version that closed it. Its calculation is left out: no step reads it.
insert into public.time_period_close_versions(id, organization_id, period_id, calculation_id, version, source_fingerprint,
  opening_balance_total_minutes, period_delta_total_minutes, closing_balance_total_minutes, closed_by, closed_at)
select pg_temp.id('close', m), org, pg_temp.id('period', m), pg_temp.id('calculation', m), 1, md5('a' || m) || md5('b' || m), 0, 0, 0, owner,
  pg_temp.at(ends, interval '40 hours')
from ids, months;
-- Open jobs hold files, never photos: the page would ask the storage for pictures that do not exist.
insert into public.documents(id, organization_id, storage_path, original_file_name, display_name, mime_type, category, size_bytes, uploaded_by, created_at)
select pg_temp.id('document', x), org, org || '/seed/' || x, 'datei-' || x, 'Datei ' || lpad(x::text, 6, '0'),
  case when x % ${COMPANY.jobs} < ${COMPANY.openJobs} then 'application/pdf' else 'image/jpeg' end,
  case when x % ${COMPANY.jobs} < ${COMPANY.openJobs} then 'report' else 'photo' end, 1, owner, now() - x * interval '30 minutes'
from ids, generate_series(1, ${COMPANY.documents}) x;
insert into public.document_links(organization_id, document_id, job_id, created_by)
select org, pg_temp.id('document', x), pg_temp.id('job', x % ${COMPANY.jobs} + 1), owner from ids, generate_series(1, ${COMPANY.documents}) x;
commit;
set session_replication_role = origin;
analyze;
do $$ declare v_people integer; begin
  select count(*) into v_people from (
    select workers.user_id
    from ids, workers
      join public.planning_occurrence_assignments assignment on assignment.employee_record_id = workers.record_id
      join public.planning_occurrences visit on visit.id = assignment.occurrence_id and visit.status = 'scheduled'
      join public.jobs job on job.id = visit.job_id and job.execution_state = 'not_started'
      join public.job_assignments own on own.job_id = job.id and own.user_id = workers.user_id
    where (visit.start_at at time zone 'Europe/Berlin')::date = (now() at time zone 'Europe/Berlin')::date
    group by workers.user_id having count(distinct job.id) = ${COMPANY.visitsPerDay}) ready;
  if v_people <> ${COMPANY.fieldWorkers} then
    raise exception 'Only % of ${COMPANY.fieldWorkers} field workers have ${COMPANY.visitsPerDay} open jobs of their own today.', v_people;
  end if;
end $$;
`;
}

/** The tables the seed fills, children before their parents. */
export const SEEDED_TABLES = [
  'document_links',
  'documents',
  'time_period_close_versions',
  'time_periods',
  'time_entries',
  'time_segment_events',
  'time_operations',
  'time_segments',
  'time_sessions',
  'planning_occurrence_assignments',
  'planning_occurrences',
  'job_instruction_items',
  'job_assignments',
  'jobs',
  'projects',
  'client_contacts',
  'client_sites',
  'clients',
] as const;

/** One line per seeded table: its rows of the company, and its size with its indexes. */
export function countsSql(organizationId: string): string {
  if (!isUuid(organizationId)) throw new Error('The counts take an id only.');
  return `${SEEDED_TABLES.map(
    (table) =>
      `select '${table}', count(*), pg_total_relation_size('public.${table}') / 1048576 from public.${table} where organization_id = '${organizationId}'`,
  ).join('\nunion all ')};`;
}

/** Removes the seeded history, so the world's own cleanup is as small as any other's. */
export function removalSql(organizationId: string): string {
  if (!isUuid(organizationId)) throw new Error('The removal takes an id only.');
  return `set statement_timeout = 0;
set session_replication_role = replica;
${SEEDED_TABLES.map((table) => `delete from public.${table} where organization_id = '${organizationId}';`).join('\n')}
`;
}

/**
 * Everybody is clocked out again: removes the time recorded since `since`, which only the
 * measurement wrote, and the space it took. It fails when a session is still open.
 */
export function clockedOutSql(organizationId: string, since: string): string {
  if (!isUuid(organizationId) || Number.isNaN(Date.parse(since)))
    throw new Error('The reset takes an id and an instant.');
  const written = ['time_segment_events', 'time_operations', 'time_segments', 'time_sessions'];
  return `set statement_timeout = 0;
set session_replication_role = replica;
begin;
${written.map((table) => `delete from public.${table} where organization_id = '${organizationId}' and created_at >= '${since}';`).join('\n')}
commit;
${written.map((table) => `vacuum public.${table};`).join('\n')}
do $$ begin
  if exists (select 1 from public.time_sessions where organization_id = '${organizationId}' and ended_at is null) then
    raise exception 'A session is still open.';
  end if;
end $$;
`;
}
