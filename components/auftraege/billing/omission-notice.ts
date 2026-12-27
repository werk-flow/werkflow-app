import type { BillingReview } from '@/lib/orders/billing-types';

export type OmittedTime = NonNullable<BillingReview['omittedTime']>;

export function omissionNotice(
  { withoutEnd, pending, targetType }: OmittedTime,
  where: 'hier' | 'in dieser Rechnung',
) {
  const count = withoutEnd + pending;
  const subject = count === 1 ? 'Eine Zeitbuchung ist' : `${count} Zeitbuchungen sind`;
  let reason: string;
  if (withoutEnd && pending) reason = `${withoutEnd} ohne Ende, ${pending} noch ohne Freigabe.`;
  else if (withoutEnd) reason = count === 1 ? 'Sie hat noch kein Ende.' : 'Sie haben noch kein Ende.';
  else reason = count === 1 ? 'Sie wartet noch auf Freigabe.' : 'Sie warten noch auf Freigabe.';
  return {
    message: `${subject} ${where} nicht dabei: ${reason}`,
    actionLabel: targetType === 'job' ? 'Zeiten im Auftrag ansehen' : 'Projekt ansehen',
  };
}
