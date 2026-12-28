import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import type { useRowPreview } from '@/components/shared/list-preview';
import { useRecordNavigation } from '@/components/shared/record-title';
import { PlainButton } from '@/components/ui/plain-button';
import { TableCell, TableRow } from '@/components/ui/table';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { CustomerSite } from './service-list-frame';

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
