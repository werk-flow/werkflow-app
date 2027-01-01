import { JOB_VISIT_OUTCOME_KIND } from '@werkflow/contracts/operations';
import { jobVisitOutcomePayloadSchema, type JobVisitOutcomePayload } from '@werkflow/contracts/visit-outcome';
import { LAGER, newMaterialPhone, SEAL } from '../material/fixtures';
import type { Action } from '../material/lines';
import { createOperationStore } from '../operations/operation-store';
import { clock } from '../outbox/fixtures';
import { createOutbox } from '../outbox/outbox';
import { createOutboxStore } from '../outbox/outbox-store';
import { createUnsentTime } from '../outbox/unsent-time';
import { anna, JOB, quiet, sessionOn } from '../photos/fixtures';
import { createFieldWork } from '../session/field-work';
import { packOf } from '../store/fixtures';
import { createPackStore } from '../store/pack-store';
import type { Owner } from '../store/day-store';
import { createOutcomeStore } from './outcome-store';

export const DONE: JobVisitOutcomePayload = { outcome: 'done', jobId: JOB };
export const PARTIAL: JobVisitOutcomePayload = {
  outcome: 'partial',
  jobId: JOB,
  openPoint: 'Der Heizkörper im Bad fehlt noch.',
};
export const NOT_POSSIBLE: JobVisitOutcomePayload = {
  outcome: 'not_possible',
  jobId: JOB,
  reason: 'customer_absent',
  note: null,
};

/** The app on `phone` with everything a person records on site. Another one on the same phone is a restart. */
export function app(phone = newMaterialPhone()) {
  const base = sessionOn(phone);
  const { session, client, device } = base;
  const createId = () => crypto.randomUUID();
  const outboxStore = createOutboxStore(device);
  const outbox = createOutbox({ session, client, store: outboxStore, createId });
  const answeredJobs: string[] = [];
  const packStore = createPackStore(device);
  const work = createFieldWork({
    session,
    client,
    device,
    files: phone.files,
    platform: phone.platform,
    outbox,
    outboxStore,
    clock: { retainedTaps: () => [], subscribe: () => () => undefined },
    unsentTime: createUnsentTime({ session, store: outboxStore, outbox, confirmed: () => clock }),
    packs: {
      renew: async (jobId) => {
        const owner = session.binding();
        if (!owner?.organizationId) return 'ended';
        if (phone.material.pack === 'failed') return 'failed';
        const pack = packOf(jobId, { userId: owner.userId, organizationId: owner.organizationId });
        const saved = await packStore.save(pack, '1', await packStore.recorded(pack));
        return saved.notStored ? 'failed' : 'ok';
      },
    },
    createId,
    onOutcomeAnswered: (jobId) => void answeredJobs.push(jobId),
  });
  const { visitOutcomes, reports, material } = work;
  const outcomeStore = createOutcomeStore(device);

  /** One press on the button of the report's screen, saved in place of `replaces`. */
  const report = async (payload = DONE, replaces: string | null = null): Promise<string> => {
    const pressed = visitOutcomes.press(payload);
    if (!pressed) throw new Error('Nobody is signed in.');
    if ((await visitOutcomes.save(pressed, replaces)) !== 'on_device') throw new Error('Not saved.');
    await quiet();
    return pressed.operationId;
  };
  /** Each report the server saw: its id and what it says. */
  const reported = () =>
    phone.server.envelopes
      .filter(({ kind }) => kind === JOB_VISIT_OUTCOME_KIND)
      .map(({ operationId, payload }) => [operationId, jobVisitOutcomePayloadSchema.parse(payload).outcome]);
  /** Ends the running clock on the phone. */
  const endClock = async (): Promise<void> => {
    const tap = outbox.tap('end', null, clock);
    if (!tap) throw new Error('Nobody is signed in.');
    await outbox.save(tap);
    await quiet();
  };
  /** An Arbeitsnachweis with one photo, as a draft. */
  const draft = async (jobId = JOB) => {
    const opened = reports.start({ jobId, jobLabel: 'Auftrag 1', startedAt: null });
    if (!opened) throw new Error('Nobody is signed in.');
    Object.assign(opened.form, { texts: { title: 'Pumpe getauscht', performedWork: 'Pumpe ersetzt.' } });
    const { problem } = await reports.addPhotos(opened, [base.cached()]);
    if (problem) throw new Error(problem);
    return opened;
  };
  /** One booking of a piece on the line `lineId`. */
  const book = async (action: Action, lineId: string, jobId = JOB): Promise<string> => {
    const begun = material.begin({
      jobId,
      jobLabel: 'Auftrag 1',
      action,
      lineId,
      article: SEAL,
      replaces: null,
    });
    if (!begun) throw new Error('Nobody is signed in.');
    await material.save(begun, { quantity: 1, place: action === 'use' ? null : LAGER, note: '' });
    await quiet();
    return begun.operationId;
  };
  const standing = async (owner: Owner = anna) =>
    (await outcomeStore.read(owner)).map(({ operationId, state, reason }) => [operationId, state, reason]);
  return {
    ...base,
    ...work,
    phone,
    outcomeStore,
    packStore,
    outbox,
    box: createOperationStore(device),
    answeredJobs,
    report,
    reported,
    endClock,
    draft,
    book,
    standing,
  };
}
