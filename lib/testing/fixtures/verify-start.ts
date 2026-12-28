// Preloaded only in the verify subprocess. Stop at the slot request, before any real work.
import { mock } from 'bun:test';
import * as slots from '../runner/heavy-slot';

mock.module('../boat/verify-on-boat', () => ({
  verifyOnBoat: () => {
    console.info('Boat requested');
    return { unavailable: 'Daily budget exhausted.' };
  },
}));
mock.module('../runner/heavy-slot', () => ({
  ...slots,
  typeCheckRefusedHere: () => undefined,
  acquireHeavySlot: () => {
    console.info('Slot requested');
    process.exit(77);
  },
}));
