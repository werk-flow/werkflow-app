import type { ReactNode } from 'react';

/** A small link button's own inset. */
const LINK_INSET = 'calc(var(--spacing) * 2.5)';

/**
 * The line above figures: what they count, then their period and a link. On a narrow page the period starts a
 * line of its own, and so does the link where both do not fit. The link's press area stands over its line without
 * making it higher; its inset hangs over, so its words start under the period.
 */
export function FiguresCaption({
  about,
  period,
  children,
}: {
  about: string;
  period: string;
  children: ReactNode;
}) {
  return (
    <div className="text-action text-muted-foreground">
      <span className="block lg:inline">{about}</span>
      <span className="hidden lg:inline"> · </span>
      <span className="mb-2 flex flex-wrap lg:inline" style={{ marginInline: `calc(${LINK_INSET} * -1)` }}>
        <span className="whitespace-nowrap" style={{ paddingInlineStart: LINK_INSET }}>
          {period}
        </span>{' '}
        <span className="flex h-5 items-center lg:inline">{children}</span>
      </span>
    </div>
  );
}
