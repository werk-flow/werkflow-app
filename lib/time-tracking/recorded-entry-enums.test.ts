import { expectTypeOf, test } from 'bun:test';
import type { Database } from '@werkflow/database-types';
import type { RecordedEntryStatus } from '@werkflow/domain/time-entries';

// The domain package writes the status out instead of reading the generated database types (decision
// 0010, "Enum values"). `bun run typecheck` proves this test, not its run.

test('the shared rules name exactly the entry states of the database', () => {
  expectTypeOf<RecordedEntryStatus>().toEqualTypeOf<Database['public']['Enums']['time_entry_status']>();
});
