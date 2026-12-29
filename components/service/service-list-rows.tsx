import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { ListPageContent } from '@/components/shared/list-page';
import type { useRowPreview } from '@/components/shared/list-preview';
import { useRecordNavigation } from '@/components/shared/record-title';
import { PlainButton } from '@/components/ui/plain-button';
import { TableCell, TableRow } from '@/components/ui/table';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { StaleRegion } from '@/components/shared/stale-region';
import { CustomerSite, ServiceListCount } from './service-list-frame';

export type ServiceRowPreview<T> = ReturnType<typeof useRowPreview<T>>;

/** The title always opens the record. A wide screen also offers a keyboard preview on the number. */
export function ServiceTableRow({
  item,
  href,
  title,
  identity,
  preview: { current, opener, preview },
  children,
}: {
  item: { id: string; clientName: string; siteName: string };
  href: string;
  title: string;
  identity: string;
  preview: ServiceRowPreview<{ id: string }>;
  children: ReactNode;
}) {
  const router = useRouter();
  const remember = useRecordNavigation();
  const onNavigate = () => remember?.(href, title);
  const shown = current?.id === item.id;
  return (
    <TableRow
      interactive
      open={shown}
      onClick={() => {
        if (preview?.(item.id)) return;
        onNavigate();
        router.push(href);
      }}
      {...rowIntentPrefetch(() => router.prefetch(href))}
    >
      <TableCell identity>
        <Link
          href={href}
          title={title}
          className="block truncate rounded-sm font-semibold press-link focus-control hover:underline"
          onNavigate={onNavigate}
          onClick={(event) => event.stopPropagation()}
        >
          {title}
        </Link>
        <div className="text-xs tabular-nums text-muted-foreground" title={identity}>
          {preview ? (
            <PlainButton
              ref={shown ? opener : null}
              aria-label={`Vorschau: ${title}, ${identity}`}
              aria-pressed={shown}
              className="block w-full truncate text-left max-2xl:pointer-events-none"
            >
              {identity}
            </PlainButton>
          ) : (
            <p className="truncate">{identity}</p>
          )}
        </div>
      </TableCell>
      <TableCell>
        <CustomerSite {...item} />
      </TableCell>
      {children}
    </TableRow>
  );
}

type ListContent = ComponentProps<typeof ListPageContent>;

/** A failed first read keeps the toolbar. Only a successful page can supply a pager and a preview. */
export function ServiceListBody({
  controls,
  pagination,
  total,
  singular,
  plural,
  detail,
  stale,
  ...props
}: Pick<ListContent, 'search' | 'resetKey' | 'results'> & {
  controls: Pick<ListContent, 'phoneFilter' | 'filters' | 'chips'>;
  pagination: ListContent['pagination'];
  total: number | undefined;
  singular: string;
  plural: string;
  detail: ReactElement | undefined;
  stale: Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry'>;
}) {
  return (
    <>
      {total !== undefined && <ServiceListCount total={total} noun={total === 1 ? singular : plural} />}
      <ListPageContent
        {...props}
        {...controls}
        {...(pagination && { pagination })}
        {...(detail && {
          detail: (
            <StaleRegion {...stale} notice={null}>
              {detail}
            </StaleRegion>
          ),
        })}
      />
    </>
  );
}

/** Long state labels sit beneath the identity instead of taking space from the title. */
export function ServicePhoneMeta({
  identity,
  make,
  status,
}: {
  identity: string;
  make?: string;
  status: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-0.5 wrap-anywhere">
      <p className="tabular-nums">{identity}</p>
      {make && <p>{make}</p>}
      {status}
    </div>
  );
}
