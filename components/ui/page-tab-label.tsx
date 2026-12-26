import { cn } from '@/lib/utils';

export type PageTabLabelProps = {
  label: string;
  short?: string;
  count?: number;
  /** What the count says to a screen reader, where the bare number would not. */
  countWords?: string;
  hidePhoneCount?: boolean;
};

/**
 * `phoneLast` puts one tab at the end of a phone's strip, where the others need the first view. The arrow
 * keys and a screen reader keep the desktop order.
 */
export type PageTabOrder = { phoneLast?: boolean };

export function pageTabOrderClass({ phoneLast }: PageTabOrder): string | undefined {
  return phoneLast ? 'max-sm:order-last' : undefined;
}

export function PageTabLabel({ label, short, count, countWords, hidePhoneCount }: PageTabLabelProps) {
  return (
    <>
      {short ? (
        <>
          <span className="hidden sm:inline">{label}</span>
          <span className="sm:hidden">{short}</span>
        </>
      ) : (
        label
      )}
      {count !== undefined && (
        <TabCount hidePhone={Boolean(hidePhoneCount)} {...(countWords && { 'aria-hidden': true })}>
          {count}
        </TabCount>
      )}
      {countWords && <span className="sr-only">{countWords}</span>}
    </>
  );
}

export function TabCount({
  children,
  hidePhone,
  ...props
}: {
  hidePhone?: boolean;
  children: number | undefined;
  'aria-hidden'?: true;
}) {
  return (
    <span {...props} className={cn('text-xs font-medium tabular-nums', hidePhone && 'max-md:sr-only')}>
      {children ?? '…'}
    </span>
  );
}
