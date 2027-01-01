import { ownerOf } from '@/operations/passes';
import type { AppSession } from '@/session/session';
import type { Owner } from '@/store/day-store';

/** What an ended session took from its person. Without an organization it is every one. */
type Loss = { userId: string; organizationId: string | null };
const covers = (loss: Loss, owner: Owner): boolean =>
  loss.userId === owner.userId &&
  (loss.organizationId === null || loss.organizationId === owner.organizationId);

/**
 * Follows which organizations the server took from a person, and calls `onLoss` in the step that ends the
 * session. The answer says whether what somebody opened in `signIn` was lost since, so a late save
 * can refuse it. Work without a sign-in counts as older than any loss. An ordinary sign-out loses nothing.
 */
export function watchLosses(
  session: AppSession,
  onLoss?: (loss: Loss, isLost: (owner: Owner) => boolean) => void,
) {
  const losses: (Loss & { signIn: number })[] = [];
  let previous = session.binding();
  session.subscribe(() => {
    const now = session.state();
    const ended = previous;
    previous = session.binding();
    if (!ended || now.status !== 'signedOut') return;
    const loss =
      now.reason === 'no_membership'
        ? { userId: ended.userId, organizationId: null }
        : now.reason === 'forbidden' && ownerOf(ended);
    if (!loss) return;
    losses.push({ ...loss, signIn: ended.signIn });
    onLoss?.(loss, (owner) => covers(loss, owner));
  });
  return (owner: Owner, signIn = 0): boolean =>
    losses.some((loss) => signIn <= loss.signIn && covers(loss, owner));
}
