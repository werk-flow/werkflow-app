import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { Button, BUTTON_WIDTH } from '@/components/ui/button';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { cn } from '@/lib/utils';

export type RecordLabel = { label: string; icon: LucideIcon };
type Busy = { disabled?: boolean; pending?: boolean };
type Command = Busy & { onClick: () => void; href?: never };
export type RecordAction = RecordLabel & {
  id: string;
  accessibleName?: string;
  preload?: () => void;
} & (Command | { href: string; /** Opens beside the page, such as a PDF. */ newTab?: true; onClick?: never });
export type StepAction = RecordAction | (RecordLabel & Busy & { form: string; href?: never });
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
  if (item.newTab)
    return (
      <a href={item.href} target="_blank" rel="noopener">
        {body}
      </a>
    );
  return item.href.startsWith('/') ? (
    <Link href={item.href} prefetch={false}>
      {body}
    </Link>
  ) : (
    <a href={item.href}>{body}</a>
  );
}

/** `form` stands beside a form's save: outlined, on a phone as wide as the save. */
type Place = 'edit' | 'quick' | 'next' | 'secondary' | 'form';

function buttonProps(place: Place) {
  return {
    variant: place === 'next' ? 'default' : 'outline',
    size: place === 'next' ? 'form-submit' : place === 'secondary' ? 'sm' : 'default',
    className: cn(
      place === 'quick' && 'flex-1',
      place === 'edit' && 'max-md:hidden',
      place === 'next' && 'mt-1.5 md:mt-0',
      place === 'form' && BUTTON_WIDTH['form-submit'],
    ),
  } as const;
}

export function RecordButton({ item, place }: { item: StepAction; place: Place }) {
  const props = {
    ...buttonProps(place),
    ...('id' in item && { ...intent(item), 'aria-label': item.accessibleName }),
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
