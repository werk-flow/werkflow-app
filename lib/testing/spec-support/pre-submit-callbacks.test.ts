import { expect, test } from 'bun:test';
import {
  updateInstalledEquipmentModel,
  updateServiceCaseViaDialog,
} from '../../../tests/golden/support/steps/service';

// Only the interactions up to the save click are available. Later assertions
// need a real browser and are intentionally outside this callback test.
function pageBeforeSubmission(submit: () => Promise<void>) {
  const dialog = {
    getByLabel: () => ({ fill: async () => {} }),
    locator: () => ({ fill: async () => {} }),
    getByRole: () => ({ click: submit }),
  };
  return { getByRole: (role: string) => (role === 'dialog' ? dialog : { click: async () => {} }) };
}

type BeforeSubmit = () => Promise<void>;
type StandInPage = ReturnType<typeof pageBeforeSubmission>;

// `Reflect.apply` hands the stand-in to a helper that is typed for a whole browser page.
const SAVES: Record<string, (page: StandInPage, beforeSubmit: BeforeSubmit) => Promise<void>> = {
  equipment: async (page, beforeSubmit) => {
    await Reflect.apply(updateInstalledEquipmentModel, undefined, [page, 'Model', 'Reason', beforeSubmit]);
  },
  'service case': async (page, beforeSubmit) => {
    await Reflect.apply(updateServiceCaseViaDialog, undefined, [page, { reason: 'Reason', beforeSubmit }]);
  },
};

for (const [name, save] of Object.entries(SAVES)) {
  test(`the actual ${name} helper waits for async setup before clicking submit`, async () => {
    const submitBoundary = new Error('Submit reached');
    const events: string[] = [];
    const started = Promise.withResolvers<void>();
    const setup = Promise.withResolvers<void>();
    const page = pageBeforeSubmission(async () => {
      events.push('submit');
      throw submitBoundary;
    });
    const result = save(page, async () => {
      events.push('setup-start');
      started.resolve();
      await setup.promise;
      events.push('setup-complete');
    }).then(
      () => null,
      (error: unknown) => error,
    );
    await started.promise;
    expect(events).toEqual(['setup-start']);
    setup.resolve();
    expect(await result).toBe(submitBoundary);
    expect(events).toEqual(['setup-start', 'setup-complete', 'submit']);
  });
}
