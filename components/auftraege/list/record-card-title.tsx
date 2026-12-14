import Link from 'next/link';

import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';
import { ActiveWorkIndicator } from './unified-auftraege-display';

/**
 * A card title's link; its click opens the record and never reaches the card. As a field
 * worker's flex box it would grow to its longest word, so it stops at the title's width.
 */
const CARD_TITLE_LINK_CLASS = cn('max-w-full rounded-sm hover:underline focus-control', PRESS_FEEDBACK_CLASS);

/**
 * A job or project card's title: up to two lines, then an ellipsis; the full
 * text stays in its tooltip. The text clamps inside the link, because a field
 * worker's phone makes a row's link a 44 px flex box, which a clamp around it
 * cannot shorten. The dot for running work sits beside the title, so the
 * ellipsis never hides it. A pending record's title opens nothing.
 */
export function RecordCardTitle({
  title,
  href,
  pending,
  active,
}: {
  title: string;
  href: string;
  pending: boolean;
  active: boolean;
}) {
  const text = <span className="line-clamp-2 min-w-0 break-words">{title}</span>;
  return (
    <>
      <p className="min-w-0 flex-1 text-sm font-medium" title={title}>
        {pending ? (
          text
        ) : (
          <Link href={href} className={CARD_TITLE_LINK_CLASS} onClick={(event) => event.stopPropagation()}>
            {text}
          </Link>
        )}
      </p>
      {active && <ActiveWorkIndicator />}
    </>
  );
}
