import type { FieldSyncMe } from '@werkflow/contracts/me';
import { ownerOf } from '@/operations/passes';
import { hasLostAccess } from '@/outbox/outbox-store';
import type { AppSession, Binding } from '@/session/session';
import type { Owner } from '@/store/day-store';

/**
 * What the server took from a person: one organization, every one (null), or each one that a confirmed
 * list of their `memberships` does not name.
 */
type Loss =
  | { userId: string; organizationId: string | null }
  | { userId: string; memberships: readonly string[] };
const covers = (loss: Loss, { userId, organizationId }: Owner): boolean =>
  loss.userId === userId &&
  ('memberships' in loss
    ? hasLostAccess(organizationId, loss.memberships)
    : loss.organizationId === null || loss.organizationId === organizationId);

/** A list that lacks the organization it was answered for contradicts itself and takes nothing. */
function unlisted({ userId, organizationId, memberships }: FieldSyncMe): Loss | null {
  const ids = memberships.map((membership) => membership.organizationId);
  return ids.includes(organizationId) ? { userId, memberships: ids } : null;
}

/**
 * Follows which organizations the server took from a person, and calls `onLoss` in the step that ends the
 * session or confirms another list of memberships. The answer says whether what somebody opened in the
 * `generation` of the session was lost since, so a late save can refuse it. Work without one counts as
 * older than any loss. An ordinary sign-out loses nothing.
 */
export function watchLosses(
  session: AppSession,
  onLoss?: (loss: Loss, isLost: (owner: Owner) => boolean) => void,
) {
  const losses: { loss: Loss; generation: number }[] = [];
  let previous = session.binding();
  let compared: FieldSyncMe | null = null;
  function newLoss(ended: Binding | null): Loss | null {
    const now = session.state();
    if (now.status === 'signedOut' && ended) {
      if (now.reason === 'no_membership') return { userId: ended.userId, organizationId: null };
      return now.reason === 'forbidden' ? ownerOf(ended) : null;
    }
    // The list of a restored session may be old. Only an answer of this run counts.
    const me = now.status === 'signedIn' && now.check === 'confirmed' ? session.me() : null;
    if (!me || me === compared) return null;
    compared = me;
    return unlisted(me);
  }
  session.subscribe(() => {
    const ended = previous;
    previous = session.binding();
    const loss = newLoss(ended);
    const generation = (previous ?? ended)?.generation;
    if (!loss || generation === undefined) return;
    losses.push({ loss, generation });
    onLoss?.(loss, (owner) => covers(loss, owner));
  });
  return (owner: Owner, generation = 0): boolean =>
    losses.some((past) => generation <= past.generation && covers(past.loss, owner));
}
