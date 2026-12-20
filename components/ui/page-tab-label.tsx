export type PageTabLabelProps = { label: string; short?: string; count?: number };

export function PageTabLabel({ label, short, count }: PageTabLabelProps) {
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
      {count !== undefined && <TabCount>{count}</TabCount>}
    </>
  );
}

export function TabCount({ children, ...props }: { children: number | undefined; 'aria-hidden'?: true }) {
  return (
    <span {...props} className="text-xs font-medium tabular-nums">
      {children ?? '…'}
    </span>
  );
}
