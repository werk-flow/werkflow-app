import Link from 'next/link';
import { ArrowUpRight, X } from 'lucide-react';
import { PreviewTitle } from '@/components/shared/section-title';
import type { ComponentProps, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListResultFrame } from '@/components/shared/list-result-frame';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type Row = Omit<ComponentProps<typeof ListResultFrame>, 'title'> & { title: string };

export function ListResultRow({ title, actions, ...row }: Row) {
  const { link, pending } = row;
  return (
    <ListResultFrame
      {...row}
      title={
        <span className={cn('min-w-0 flex-1 font-semibold', link ? 'truncate' : 'wrap-anywhere')}>
          {title}
        </span>
      }
      actions={pending ? <InlinePending active /> : actions}
    />
  );
}

export function ListPreviewSkeleton() {
  return (
    <div className="grid gap-1.5 pt-1 pb-6">
      <Skeleton className="mb-1 h-9 w-full" />
      <Skeleton className="h-7 w-2/3" />
      <Skeleton className="h-5 w-1/2" />
    </div>
  );
}

export function ListPreview({
  number,
  title,
  href,
  meta,
  facts,
  onClose,
  children,
}: {
  number?: string;
  title: string;
  href: string;
  meta?: ReactNode;
  facts?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 pt-1 pb-6">
      <div className="mb-1 flex items-center gap-1.5">
        <span className="min-w-0 flex-1 text-action tabular-nums text-muted-foreground wrap-anywhere">
          {number}
        </span>
        <Button variant="outline" size="sm" asChild>
          <Link href={href}>
            <ArrowUpRight />
            Öffnen
          </Link>
        </Button>
        <Button variant="ghost" size="icon" label="Vorschau schließen" onClick={onClose}>
          <X />
        </Button>
      </div>
      <PreviewTitle>{title}</PreviewTitle>
      {meta && (
        <div className="mt-0.5 mb-1 flex flex-wrap items-center gap-2.5 text-action text-muted-foreground">
          {meta}
        </div>
      )}
      {facts}
      <div className="mt-3 pt-1.5 grid gap-6">{children}</div>
    </div>
  );
}
