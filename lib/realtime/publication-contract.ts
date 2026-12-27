import {
  DEFAULT_IDENTITY_REALTIME_TABLES,
  OWN_USER_REALTIME_TABLES,
  PUBLISHED_ONLY_TABLE,
  REALTIME_DELETION_TABLE,
  REALTIME_PUBLISHED_TABLES,
  REALTIME_TABLES,
  TRANSACTION_STAMPED_TABLES,
} from './tables';

export type PublishedTableState = {
  schemaname: string;
  tablename: string;
  replident: string;
  replident_index: string;
  replident_index_columns: string;
  deletion_trigger_valid: boolean;
  organization_id_selectable: boolean;
  /** updated_at defaults to now() and an enabled BEFORE UPDATE row trigger sets it to now(). */
  transaction_stamp_valid: boolean;
};
export type PublicationFlags = {
  pubinsert: boolean;
  pubupdate: boolean;
  pubdelete: boolean;
  pubtruncate: boolean;
};

export function validateRealtimePublication(
  tables: readonly PublishedTableState[],
  publications: readonly PublicationFlags[],
): string[] {
  const problems: string[] = [];
  const expected = new Set<string>(REALTIME_PUBLISHED_TABLES);
  const defaultIdentity = new Set<string>(DEFAULT_IDENTITY_REALTIME_TABLES);
  const stamped = new Set<string>(TRANSACTION_STAMPED_TABLES);
  const ownUser = new Set<string>(OWN_USER_REALTIME_TABLES);
  for (const name of expected) {
    if (!tables.some((table) => table.schemaname === 'public' && table.tablename === name))
      problems.push(`${name}: missing from public Realtime publication.`);
  }
  for (const table of tables) {
    if (table.schemaname !== 'public' || !expected.has(table.tablename))
      problems.push(`${table.schemaname}.${table.tablename}: unexpected published table.`);
    if (table.tablename !== PUBLISHED_ONLY_TABLE && !table.organization_id_selectable)
      problems.push(
        `${table.tablename}: authenticated must be able to select organization_id for the Realtime filter.`,
      );
    if (defaultIdentity.has(table.tablename)) {
      if (table.replident !== 'd') problems.push(`${table.tablename}: expected DEFAULT replica identity.`);
    } else if (table.replident !== 'i' || table.replident_index_columns !== 'id,organization_id') {
      problems.push(`${table.tablename}: expected minimal USING INDEX (id, organization_id) identity.`);
    }
    if (ownUser.has(table.tablename)) {
      if (table.deletion_trigger_valid)
        problems.push(
          `${table.tablename}: an own-user table carries no deletion notice; it would reach every member of the organization.`,
        );
    } else if (table.tablename !== REALTIME_DELETION_TABLE && !table.deletion_trigger_valid) {
      problems.push(
        `${table.tablename}: missing enabled AFTER DELETE row trigger for app_private.emit_realtime_deletion().`,
      );
    }
    if (stamped.has(table.tablename) && !table.transaction_stamp_valid) {
      problems.push(
        `${table.tablename}: listed in TRANSACTION_STAMPED_TABLES without updated_at default now() and a BEFORE UPDATE trigger that sets it to now().`,
      );
    }
    if (table.tablename === REALTIME_DELETION_TABLE && table.deletion_trigger_valid) {
      problems.push(`${table.tablename}: deletion transport must not emit its own deletion notifications.`);
    }
  }
  if (publications.length !== 1) problems.push('Expected exactly one supabase_realtime publication.');
  for (const flags of publications) {
    if (!flags.pubinsert || !flags.pubupdate || flags.pubdelete || flags.pubtruncate) {
      problems.push(
        'Realtime must publish INSERT and UPDATE only; raw DELETE/TRUNCATE bypass tenant authorization.',
      );
    }
  }
  for (const [name, list] of [
    ['REALTIME_TABLES', REALTIME_TABLES],
    ['TRANSACTION_STAMPED_TABLES', TRANSACTION_STAMPED_TABLES],
  ] as const) {
    const twice = list.filter((table, index) => list.indexOf(table) !== index);
    if (twice.length)
      problems.push(`${name} lists ${twice.join(', ')} twice; every subscriber would bind it twice.`);
  }
  // Keep the domain registry separate from the transport-only table.
  if (REALTIME_TABLES.some((table) => String(table) === REALTIME_DELETION_TABLE))
    problems.push('Deletion transport is not a domain subscription target.');
  return problems;
}
