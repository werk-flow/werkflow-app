import type { ReactNode } from 'react';
import { buttonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type UndatedLayout = 'row' | 'rail';

export function UndatedFrame({
  heading,
  actions,
  link,
  children,
  layout,
}: {
  heading: ReactNode;
  actions: ReactNode;
  link?: ReactNode;
  children: ReactNode;
  layout: UndatedLayout;
}) {
  return (
    <section aria-label="Ohne Termin" className="@container w-full min-w-0">
      <div className="flex flex-wrap items-center gap-x-2">
        <div className="flex items-center gap-2 text-action">{heading}</div>
        {layout === 'row' && link && <div className="hidden md:block">{link}</div>}
        <div className="ml-auto flex items-center gap-2">{actions}</div>
      </div>
      {/* Match two phone cards plus the link, two narrow rows or one wide row.
          A rail sits beside the plan and can shrink with its contents. */}
      <div
        className={cn(
          layout === 'row' && [
            'flex min-h-45 flex-col md:min-h-15',
            link ? 'justify-between' : 'justify-center',
          ],
        )}
      >
        <div
          className={cn(layout === 'row' && ['@max-3xl:min-h-31', !link && 'flex flex-col justify-center'])}
        >
          {children}
        </div>
        {link && <div className={layout === 'row' ? 'md:hidden' : undefined}>{link}</div>}
      </div>
    </section>
  );
}

export function previewGrid(layout: UndatedLayout) {
  return cn('mt-2 grid gap-1.5 md:gap-2', layout === 'row' && 'md:grid-cols-2 @3xl:grid-cols-4');
}

export function previewCard(layout: UndatedLayout, index: number) {
  return cn(
    'flex min-w-0 items-center gap-2 rounded-md border border-dashed border-input bg-card',
    layout === 'rail' ? 'px-3 py-2.5' : 'px-2.5 py-2 max-md:p-3',
    index >= 2 && 'max-md:hidden',
  );
}

export function CalendarUndatedSkeleton({
  layout = 'row',
  children,
}: {
  layout?: UndatedLayout | undefined;
  children: ReactNode;
}) {
  return (
    <UndatedFrame
      layout={layout}
      heading={<Skeleton className="h-5 w-32" />}
      actions={children}
      link={buttonSkeleton({
        variant: 'link',
        size: 'sm',
        buttonClassName: 'px-0',
        children: 'Alle 6 ansehen',
      })}
    >
      <div className={previewGrid(layout)}>
        {Array.from({ length: layout === 'rail' ? 6 : 4 }, (_, index) => (
          <div className={previewCard(layout, index)} key={index}>
            <div className="min-w-0 flex-1">
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-4 w-3/4" />
            </div>
            <Skeleton className="size-4 md:hidden" />
            {buttonSkeleton({
              size: 'sm',
              variant: 'ghost',
              className: 'max-md:hidden',
              children: 'Einplanen',
            })}
          </div>
        ))}
      </div>
    </UndatedFrame>
  );
}
