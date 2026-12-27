import { cn } from '@/lib/utils';

export type PageTabLabelProps = {
  label: string;
  short?: string;
  count?: number;
  /** What the count says to a screen reader, where the bare number would not. */
  countWords?: string;
  hidePhoneCount?: boolean;
};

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
