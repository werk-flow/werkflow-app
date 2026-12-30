import type { ReactNode, Ref } from 'react';
import { Send } from 'lucide-react';
import { ButtonSkeleton, buttonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type UndatedLayout = 'row' | 'rail';

export function UndatedFrame({
  ref,
  heading,
  actions,
  link,
  children,
  layout,
}: {
  ref?: Ref<HTMLElement>;
  heading: ReactNode;
  actions: ReactNode;
  link?: ReactNode;
  children: ReactNode;
  layout: UndatedLayout;
}) {
  const rail = layout === 'rail';
  return (
    <section
      ref={ref}
      tabIndex={ref ? -1 : undefined}
      aria-label="Ohne Termin"
      className="@container w-full min-w-0"
    >
      {/* Keep the rail's link above the variable preview and its panel controls
          on their own line even when a failed read removes the count. */}
      <div className="flex flex-wrap items-center gap-x-2">
        <div className={cn('flex items-center gap-2 text-action', rail && 'h-7.5')}>{heading}</div>
        {link && <div className={cn('hidden md:block', rail && 'ml-auto min-w-32')}>{link}</div>}
        <div className={cn('ml-auto flex items-center gap-2', rail && 'mt-1 w-full justify-end')}>
          {actions}
        </div>
      </div>
      {/* Only the row pushes the plan down. Match two phone cards plus the link,
          two narrow rows or one wide row. Both layouts share the elements, so a
          focused job survives the change. */}
      <div className={rail ? 'contents' : 'flex md:min-h-15'}>
        {!rail && (
          <div aria-hidden className="grid gap-1 @3xl:hidden">
            <div className="min-h-22 md:min-h-15" />
            <div className="min-h-22 md:min-h-15" />
          </div>
        )}
        <div
          className={
            rail
              ? 'contents'
              : cn('flex min-w-0 flex-1 flex-col', link ? 'justify-between' : 'justify-center')
          }
        >
          {children}
          {!rail && link && <div className="md:hidden">{link}</div>}
        </div>
      </div>
    </section>
  );
}

// Both the card grid and the failure message fit on one line in a wide queue.
export const WIDE_QUEUE_ROW = '@3xl:[&>div]:flex';

export function previewGrid(layout: UndatedLayout) {
  return cn('mt-2 grid gap-1.5 md:gap-2', layout === 'row' && 'md:grid-cols-2');
}

export function previewCard(layout: UndatedLayout, index: number) {
  return cn(
    'flex min-w-0 rounded-md border border-dashed border-input bg-card',
    layout === 'rail' ? 'px-3 py-2.5' : 'flex-1 px-2.5 py-2',
    index >= 2 && 'max-md:hidden',
  );
}

/** On the phone the inner row brings the card's inset up to three spacing units on both axes. */
export const PREVIEW_CARD_CONTENT = 'flex min-w-0 flex-1 items-center gap-2 px-0.5 py-1 md:px-0 md:py-0';
export const PREVIEW_TITLE = 'text-action leading-tight';

export function CalendarPanelSkeleton() {
  return (
    <>
      <ButtonSkeleton size="sm" variant="ghost">
        <Send />
        Einsätze
      </ButtonSkeleton>
      <ButtonSkeleton size="sm" variant="link" buttonClassName="px-0">
        0 geparkt
      </ButtonSkeleton>
    </>
  );
}

/** The queue before its first answer, in the frame that then keeps its place. */
export function undatedPlaceholder(layout: UndatedLayout) {
  return {
    heading: <Skeleton className="h-5 w-32" />,
    link: buttonSkeleton({
      variant: 'link',
      size: 'sm',
      buttonClassName: 'px-0',
      children: 'Alle 6 ansehen',
    }),
    children: (
      <div className={layout === 'row' ? WIDE_QUEUE_ROW : undefined}>
        <div className={previewGrid(layout)}>
          {Array.from({ length: layout === 'rail' ? 6 : 4 }, (_, index) => (
            <div className={previewCard(layout, index)} key={index}>
              <div className={PREVIEW_CARD_CONTENT}>
                <div className="min-w-0 flex-1">
                  <Skeleton className={PREVIEW_TITLE}>&nbsp;</Skeleton>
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
            </div>
          ))}
        </div>
      </div>
    ),
  };
}

export function CalendarUndatedSkeleton({ layout = 'row' }: { layout?: UndatedLayout | undefined }) {
  return <UndatedFrame layout={layout} actions={<CalendarPanelSkeleton />} {...undatedPlaceholder(layout)} />;
}
