import type { BookingStore } from '@/material/booking-store';
import type { createReports } from '@/reports/reports';
import type { AppSession } from '@/session/session';
import type { OutcomeStore } from '@/visit-outcome/outcome-store';

/** Lost work expires even offline, signed out or blocked. A new sign-in can follow a long idle visit. */
export function watchRetention(
  session: AppSession,
  reports: ReturnType<typeof createReports>,
  outcomes: OutcomeStore,
  material: Pick<BookingStore, 'forgetLost'>,
) {
  let lastVisit = 0;
  let lastSignIn: number | undefined;
  function sweep() {
    const visit = session.visit();
    const signIn = session.binding()?.signIn;
    if (visit === null || (visit === lastVisit && (!signIn || signIn === lastSignIn))) return;
    lastVisit = visit;
    lastSignIn = signIn;
    const now = new Date();
    // A report refresh also notifies visit outcomes and the handover list. Retry a closed store next visit.
    const forgotten = [reports.forgetLost(now), outcomes.forgetLost(now), material.forgetLost(now)];
    void Promise.allSettled(forgotten).then((changes) => {
      if (changes.some((change) => change.status === 'fulfilled' && change.value)) return reports.refresh();
    });
  }
  session.subscribe(sweep);
  sweep();
}
