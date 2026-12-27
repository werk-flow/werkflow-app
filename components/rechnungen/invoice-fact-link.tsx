import Link from 'next/link';

import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';

/** Leads from an issued invoice's facts to its customer, which is the larger one, or to the work it bills. */
export function InvoiceFactLink({
  kind,
  href,
  label,
}: {
  kind: 'customer' | 'work';
  href: string;
  label: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'font-semibold text-primary-text hover:underline focus-control',
        PRESS_FEEDBACK_CLASS,
        kind === 'customer' && 'text-base',
      )}
    >
      {label}
    </Link>
  );
}
