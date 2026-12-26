import { Ellipsis, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

export type RecordLabel = { label: string; icon: LucideIcon };
type Busy = { disabled?: boolean; pending?: boolean };
type Command = Busy & { onClick: () => void; href?: never };
export type RecordAction = RecordLabel & {
  id: string;
  accessibleName?: string;
  preload?: () => void;
} & (Command | { href: string; onClick?: never });
export type StepAction = (RecordAction | (RecordLabel & Busy & { form: string; href?: never })) & {
  /** Not filled, on a page whose one filled button stands elsewhere. */
  outline?: true;
};
export type RecordTools = {
  action?: RecordAction;
  menu?: readonly (RecordAction & { danger?: boolean })[];
};

function intent(item: RecordAction) {
  return { onFocus: item.preload, onPointerEnter: item.preload, onPointerDown: item.preload };
}

function actionLink(item: RecordAction & { href: string }) {
  const body = (
    <>
      <item.icon aria-hidden />
      {item.label}
    </>
  );
  return item.href.startsWith('/') ? (
    <Link href={item.href} prefetch={false}>
      {body}
    </Link>
  ) : (
    <a href={item.href}>{body}</a>
  );
}

type Place = 'edit' | 'quick' | 'next' | 'secondary';

function buttonProps(place: Place) {
  return {
    variant: place === 'next' ? 'default' : 'outline',
    size: place === 'next' ? 'form-submit' : place === 'secondary' ? 'sm' : 'default',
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

function Entry({ item, edit = false }: { item: RecordAction & { danger?: boolean }; edit?: boolean }) {
  const props = {
    ...intent(item),
    'aria-label': item.accessibleName,
    className: edit ? 'md:hidden' : '',
    variant: item.danger ? 'destructive' : 'default',
  } as const;
  if (item.href !== undefined)
    return (
      <DropdownMenuItem {...props} asChild>
        {actionLink(item)}
      </DropdownMenuItem>
    );
  return (
    <DropdownMenuItem
      {...props}
      disabled={item.disabled || item.pending || false}
      aria-busy={item.pending}
      onSelect={item.onClick}
    >
      <item.icon aria-hidden />
      {item.label}
    </DropdownMenuItem>
  );
}

export function RecordToolsMenu({ action, menu = [] }: RecordTools) {
  // Hidden while empty: no available command needs a menu.
  if (!action && !menu.length) return null;
  // The menu closes on selection. Keep the trigger focusable for focus return and other actions.
  const pending = menu.find((item) => 'pending' in item && item.pending);
  const editing = action && 'pending' in action && action.pending;
  const normal = menu.filter((item) => !item.danger);
  const danger = menu.filter((item) => item.danger);
  return (
    <>
      {action && <RecordButton place="edit" item={action} />}
      {pending ? (
        <Spinner label={pending.label} />
      ) : (
        editing && <Spinner label={action.label} className="md:hidden" />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            label="Weitere Aktionen"
            className={cn('text-muted-foreground', !menu.length && 'md:hidden')}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {action && <Entry edit item={action} />}
          {normal.map((item) => (
            <Entry key={item.id} item={item} />
          ))}
          {danger.length > 0 && (normal.length > 0 || action) && (
            <DropdownMenuSeparator className={normal.length ? '' : 'md:hidden'} />
          )}
          {danger.map((item) => (
            <Entry key={item.id} item={item} />
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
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
