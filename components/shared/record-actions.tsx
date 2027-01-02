import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ConfirmationClick } from '@/components/shared/use-confirmation-click';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { cn } from '@/lib/utils';

export type RecordLabel = { label: string; icon: LucideIcon };
type Busy = { disabled?: boolean; pending?: boolean };
type Command = Busy & { onClick: () => void; href?: never };
export type RecordAction = RecordLabel & {
  id: string;
  accessibleName?: string;
  /** Finds the focus again on the control that takes this one's place (components/ui/return-focus.ts). */
  focusKey?: string;
  preload?: () => void;
} & (Command | { href: string; onClick?: never; /** Opens beside the page, as a PDF does. */ newTab?: true });
export type StepAction = (RecordAction | (RecordLabel & Busy & { form: string; href?: never })) & {
  /** Not filled, on a page whose one filled button stands elsewhere. */
  outline?: true;
  confirmation?: ReturnType<ConfirmationClick>;
};
export type RecordTools = {
  action?: RecordAction;
  menu?: readonly (RecordAction & { danger?: boolean })[];
};

export function intent(item: RecordAction) {
  return { onFocus: item.preload, onPointerEnter: item.preload, onPointerDown: item.preload };
}

export function actionLink(item: RecordAction & { href: string }) {
  const body = (
    <>
      <item.icon aria-hidden />
      {item.label}
    </>
  );
  const tab = item.newTab && ({ target: '_blank', rel: 'noopener' } as const);
  return item.href.startsWith('/') ? (
    <Link href={item.href} prefetch={false} {...tab}>
      {body}
    </Link>
  ) : (
    <a href={item.href} {...tab}>
      {body}
    </a>
  );
}

type Place = 'edit' | 'quick' | 'next' | 'dock' | 'secondary';

function buttonProps(place: Place) {
  const step = place === 'next' || place === 'dock';
  return {
    variant: step ? 'default' : 'outline',
    size: step ? 'form-submit' : place === 'secondary' ? 'sm' : 'default',
    className: cn(
      place === 'quick' && 'flex-1',
      place === 'edit' && 'max-md:hidden',
      place === 'next' && 'mt-1.5 md:mt-0',
      // On a phone each takes the width of the filled action above it.
      place === 'secondary' && 'max-md:w-full',
    ),
  } as const;
}

export function RecordButton({ item, place }: { item: StepAction; place: Place }) {
  const props = {
    ...buttonProps(place),
    ...(item.outline && { variant: 'outline' as const }),
    ...('id' in item && {
      ...intent(item),
      'aria-label': item.accessibleName,
      'data-focus-key': item.focusKey,
    }),
  } as const;
  if (item.href !== undefined)
    return (
      <Button {...props} asChild>
        {actionLink(item)}
      </Button>
    );
  return (
    <Button
      {...props}
      {...item.confirmation}
      pending={item.pending ?? false}
      disabled={item.disabled}
      {...('form' in item
        ? ({ type: 'submit', form: item.form } as const)
        : ({ type: 'button', onClick: item.onClick } as const))}
    >
      <item.icon aria-hidden />
      {item.label}
    </Button>
  );
}

export function ActionPlaceholder({ item, place }: { item: RecordLabel; place: Place }) {
  return (
    <ButtonSkeleton {...buttonProps(place)}>
      <item.icon aria-hidden />
      {item.label}
    </ButtonSkeleton>
  );
}

export type LoadingTools = { action?: RecordLabel; menu?: boolean };
export function ToolsPlaceholder({ action, menu }: LoadingTools) {
  return (
    <>
      {action && <ActionPlaceholder item={action} place="edit" />}
      {(menu || action) && <IconButtonSkeleton className={menu ? '' : 'md:hidden'} />}
    </>
  );
}
