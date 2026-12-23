import { cn } from '@/lib/utils';

export type PageTabLabelProps = { label: string; short?: string; count?: number; hidePhoneCount?: boolean };

export function PageTabLabel({ label, short, count, hidePhoneCount }: PageTabLabelProps) {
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
      {count !== undefined && <TabCount hidePhone={Boolean(hidePhoneCount)}>{count}</TabCount>}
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
