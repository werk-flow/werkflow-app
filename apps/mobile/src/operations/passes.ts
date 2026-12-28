import type { AppSession, Binding } from '@/session/session';
import type { Owner } from '@/store/day-store';

export const ownerOf = ({ userId, organizationId }: Binding): Owner | null =>
  organizationId === null ? null : { userId, organizationId };

/**
 * Runs `work` for the live session's person, one pass after the other: at the start, at each return to
 * the app, for another person or organization, once the server answers again, and on each call. A call
 * during a pass asks for one more, so nothing saved meanwhile waits for the next trigger.
 */
export function createPasses(session: AppSession, work: (binding: Binding, owner: Owner) => Promise<void>) {
  let pass: Promise<void> | null = null;
  let again = false;
  let seen = '';

  async function run(): Promise<void> {
    while (again) {
      again = false;
      const binding = session.binding();
      const owner = binding && ownerOf(binding);
      // The app sends nothing from the background. A store that does not answer keeps what it holds,
      // and the next trigger tries again.
      if (owner && !session.isOutdated() && session.visit() !== null)
        await work(binding, owner).catch(() => undefined);
    }
    // In the same step as the last look at `again`, so no call falls between.
    pass = null;
  }
  function send(): Promise<void> {
    again = true;
    return (pass ??= Promise.resolve().then(run));
  }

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
