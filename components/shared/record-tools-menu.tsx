import type { ReactElement } from 'react';
import { Ellipsis } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { actionLink, intent, type RecordAction, RecordButton, type RecordTools } from './record-actions';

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

export function RecordToolsMenu({
  action,
  menu = [],
  submenu,
  busy,
  disabled = busy,
}: RecordTools & { submenu?: ReactElement | null; busy?: boolean; disabled?: boolean }) {
  // Hidden while empty: no available command needs a menu.
  if (!action && !menu.length && !submenu) return null;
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
            pending={busy ?? false}
            disabled={disabled}
            className={cn('text-muted-foreground', !menu.length && !submenu && 'md:hidden')}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {action && <Entry edit item={action} />}
          {submenu}
          {normal.map((item) => (
            <Entry key={item.id} item={item} />
          ))}
          {danger.length > 0 && (normal.length > 0 || action || submenu) && (
            <DropdownMenuSeparator className={normal.length || submenu ? '' : 'md:hidden'} />
          )}
          {danger.map((item) => (
            <Entry key={item.id} item={item} />
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
