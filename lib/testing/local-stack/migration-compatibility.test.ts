import { describe, expect, test } from 'bun:test';
import { latestDatabaseFunctions } from '../../conventions/database-functions';
import { newMigrationCompatibilityProblems } from './migration-compatibility';

// Rule test: Tier 2 expand-only enforcement for files the migration-order gate identifies as new.
describe('new migration compatibility', () => {
  const marker = '-- @destructive: after release 52803322: this build no longer calls the retired function';
  const old = latestDatabaseFunctions([
    {
      file: 'old.sql',
      sql: 'create function public.save_job(p_id uuid) returns void language sql as $$ select 1 $$;',
    },
  ]);

  test('a foreign key from an offending migration fails even with its release marker', () => {
    const fixture = String.raw`-- @destructive: after release 55088f06f04b5edcc58f8853de54cb4f2251ae0f: that release has no offer content table yet; the rule binds only the new column, which older code never writes
alter table public.offer_positions add constraint offer_positions_price_condition_fk
  foreign key (price_condition_id, organization_id)
  references public.client_price_conditions (id, organization_id);`;
    const problems = newMigrationCompatibilityProblems(fixture, []);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('Add CHECK and foreign-key constraints on existing tables NOT VALID');
    expect(newMigrationCompatibilityProblems(fixture.replace(/;\s*$/, ' not valid;'), [])).toEqual([]);
  });

  test('every CHECK and foreign key in a multi-action ALTER needs NOT VALID', () => {
    expect(
      newMigrationCompatibilityProblems(
        `${marker}
      alter table public.jobs
      add constraint fk foreign key (client_id) references public.clients(id) not valid,
      add constraint ck check (id is not null);`,
        [],
      ),
    ).toHaveLength(1);
    expect(
      newMigrationCompatibilityProblems(
        `${marker}
      alter table public.jobs
      add constraint fk foreign key (client_id) references public.clients(id),
      add constraint ck check (id is not null) not valid;`,
        [],
      ),
    ).toHaveLength(1);
    expect(
      newMigrationCompatibilityProblems(
        `create table public.fresh (id uuid);
      alter table public.fresh add foreign key (id) references public.jobs(id);`,
        [],
      ),
    ).toEqual([]);
    expect(
      newMigrationCompatibilityProblems(
        `${marker}
      alter table public.jobs add column client_id uuid references public.clients(id);`,
        [],
      ),
    ).toHaveLength(1);
  });

  test('changing a function input type, arity or name needs a release marker', () => {
    for (const parameters of ['p_id text', 'p_id uuid, p_version integer default 0', 'p_job_id uuid']) {
      const sql = `create or replace function public.save_job(${parameters})
        returns void language sql as $$ select 2 $$;`;
      expect(newMigrationCompatibilityProblems(sql, old)).toHaveLength(1);
      expect(newMigrationCompatibilityProblems(`${marker}\n${sql}`, old)).toEqual([]);
    }
    expect(
      newMigrationCompatibilityProblems(
        `create or replace function public.save_job(p_id uuid)
      returns void language sql as $$ select 2 $$;`,
        old,
      ),
    ).toEqual([]);
    expect(
      newMigrationCompatibilityProblems(
        `create function public.save_job_v2(p_id uuid, p_version int)
      returns void language sql as $$ select 2 $$;`,
        old,
      ),
    ).toEqual([]);
  });

  test('OUT parameters do not count as inputs; changing an input to OUT needs a release marker', () => {
    const definition = `create function app_private.default_billing_recipient(
      p_organization_id uuid, p_client_id uuid, p_site_id uuid,
      out recipient_client_id uuid, out source text
    ) language sql as $$ select p_client_id, 'auftraggeber' $$;`;
    const migrations = [{ file: 'recipient.sql', sql: definition }];
    const previous = latestDatabaseFunctions(migrations);
    expect(previous.map(({ signature, parameters }) => ({ signature, parameters }))).toEqual([
      {
        signature: 'app_private.default_billing_recipient(uuid, uuid, uuid)',
        parameters: ['p_organization_id', 'p_client_id', 'p_site_id'],
      },
    ]);
    const changed = definition.replace('p_site_id uuid', 'out p_site_id uuid');
    expect(newMigrationCompatibilityProblems(changed, previous)).toEqual([
      expect.stringContaining(
        'app_private.default_billing_recipient(uuid, uuid). Keep the previous function signature',
      ),
    ]);
    expect(newMigrationCompatibilityProblems(`${marker}\n${changed}`, previous)).toEqual([]);
    expect(
      newMigrationCompatibilityProblems(
        definition.replace('p_site_id uuid', 'inout p_site_id uuid'),
        previous,
      ),
    ).toEqual([]);
    expect(
      latestDatabaseFunctions([
        ...migrations,
        { file: 'drop.sql', sql: 'drop function app_private.default_billing_recipient(uuid, uuid, uuid);' },
      ]),
    ).toEqual([]);
  });

  test('destructive operations need a reasoned release marker, including the final unterminated statement', () => {
    for (const sql of [
      'drop table public.jobs',
      'alter table public.jobs rename column title to name;',
      'drop function public.save_job(uuid);',
      'alter table public.jobs drop column title;',
    ]) {
      expect(newMigrationCompatibilityProblems(sql, old)).toHaveLength(1);
      expect(newMigrationCompatibilityProblems(`${marker}\n${sql}`, old)).toEqual([]);
      expect(
        newMigrationCompatibilityProblems(
          `-- @destructive: after release someday: no valid release\n${sql}`,
          old,
        ),
      ).toHaveLength(1);
    }
    expect(
      newMigrationCompatibilityProblems(
        `create function public.cleanup() returns void
      language sql as $$ delete from public.jobs; drop table public.jobs; $$;
      comment on table public.jobs is 'drop table public.jobs;';`,
        old,
      ),
    ).toEqual([]);
  });
});
