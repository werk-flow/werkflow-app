import type { AppSession, Binding } from '@/session/session';
import type { Owner } from '@/store/day-store';

export const ownerOf = ({ userId, organizationId }: Binding): Owner | null =>
  organizationId === null ? null : { userId, organizationId };

/** At most one pass at a time. Notices during it share one more pass, after the current one. */
export function coalesce(work: (pending: () => boolean) => Promise<void>) {
  let pass: Promise<void> | null = null;
  let again = false;
  async function run(): Promise<void> {
    try {
      while (again) {
        again = false;
        await work(() => again);
      }
    } finally {
      // In the same step as the last look at `again`, so no call falls between.
      pass = null;
    }
  }
  function start() {
    again = true;
    return (pass ??= Promise.resolve().then(run));
  }
  // Handover can wait for work already started by a receipt without requesting another pass.
  return Object.assign(start, { settled: () => pass });
}

/** Sends for the live session on each call and whenever it returns to the app or regains access. */
export function createPasses(
  session: AppSession,
  work: (binding: Binding, owner: Owner, pending: () => boolean) => Promise<void>,
) {
  let seen = '';
  const send = coalesce(async (pending) => {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    // The app sends nothing from the background. A store that does not answer keeps what it holds,
    // and the next trigger tries again.
    if (owner && !session.isOutdated() && session.visit() !== null)
      await work(binding, owner, pending).catch(() => undefined);
  });

  session.subscribe(() => {
    const state = session.state();
    const visit = session.visit();
    if (session.isOutdated()) {
      seen = '';
      return;
    }
    if (state.status !== 'signedIn' || state.check === 'entering' || visit === null) return;
    const now = [
      session.binding()?.generation,
      session.binding()?.organizationId,
      visit,
      state.check === 'confirmed',
    ].join();
    if (now === seen) return;
    seen = now;
    void send();
  });

  return send;
}
