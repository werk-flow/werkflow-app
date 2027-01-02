'use client';

import { useDialogChange } from '@/components/ui/open-dialog-context';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';

import * as React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from 'lucide-react';

import { formControlClass, useFieldContext } from '@/components/ui/field';
import { cn } from '@/lib/utils';

/** The trigger needs both the controlled label and the root's disabled state. */
const SelectContext = React.createContext<{ label: React.ReactNode; disabled: boolean }>({
  label: undefined,
  disabled: false,
});

// Radix writes the selected item's label into the trigger through a portal that
// only mounts after hydration, so server HTML and a page that has not hydrated yet
// show an empty trigger without a busy signal. The registry Select reads the
// label from its own `SelectItem` elements and hands it to `SelectValue`, so the
// first HTML already shows it. Only a controlled value is known on the server.
function Select({ children, ...props }: React.ComponentProps<typeof SelectPrimitive.Root>) {
  const onValueChange = useDialogChange(props.value, props.onValueChange);
  const label =
    props.value === undefined
      ? undefined
      : selectItems(children).find((item) => item.value === props.value)?.label;
  return (
    <SelectContext.Provider value={{ label, disabled: Boolean(props.disabled) }}>
      <SelectPrimitive.Root {...props} onValueChange={onValueChange}>
        {children}
      </SelectPrimitive.Root>
    </SelectContext.Provider>
  );
}

const SelectGroup = SelectPrimitive.Group;

const SelectValue = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Value>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Value>
>(({ children, ...props }, ref) => {
  const { label } = React.useContext(SelectContext);
  return (
    <SelectPrimitive.Value ref={ref} {...props}>
      {children ?? label}
    </SelectPrimitive.Value>
  );
});
SelectValue.displayName = SelectPrimitive.Value.displayName;

const SelectTrigger = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, id, ...props }, ref) => {
  // Inside a Field the trigger takes the field's id and ARIA wiring.
  const field = useFieldContext();
  const { disabled } = React.useContext(SelectContext);
  return (
    <SelectPrimitive.Trigger
      ref={ref}
      id={id ?? field?.controlId}
      aria-describedby={props['aria-describedby'] ?? field?.describedBy}
      aria-invalid={props['aria-invalid'] ?? (field?.invalid || undefined)}
      aria-required={props['aria-required'] ?? (field?.required || undefined)}
      className={cn(
        PRESS_FEEDBACK_CLASS,
        FIELD_WORKER_TARGET_CLASS,
        'flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors',
        'placeholder:text-muted-foreground',
        'outline-none focus-field',
        field?.form
          ? [
              'h-11 md:h-9 text-base',
              formControlClass(disabled || props.disabled, props['aria-invalid'] ?? field.invalid),
            ]
          : 'disabled:cursor-not-allowed disabled:opacity-50',
        '[&>span]:line-clamp-1',
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDownIcon className="size-4 opacity-50 shrink-0" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
});
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

const SelectScrollUpButton = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.ScrollUpButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn(
      PRESS_FEEDBACK_CLASS,
      FIELD_WORKER_TARGET_CLASS,
      'flex cursor-default items-center justify-center py-1',
      className,
    )}
    {...props}
  >
    <ChevronUpIcon className="size-4" />
  </SelectPrimitive.ScrollUpButton>
));
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName;

const SelectScrollDownButton = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.ScrollDownButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn(
      PRESS_FEEDBACK_CLASS,
      FIELD_WORKER_TARGET_CLASS,
      'flex cursor-default items-center justify-center py-1',
      className,
    )}
    {...props}
  >
    <ChevronDownIcon className="size-4" />
  </SelectPrimitive.ScrollDownButton>
));
SelectScrollDownButton.displayName = SelectPrimitive.ScrollDownButton.displayName;

// Registry rule (werkflow-design): raw Select is for fixed enums under ~10
// options; entity lists and anything with ten or more options must be a
// searchable component. The count is checked at render in development so an
// enum that grows past the limit, or an entity list wired to a raw Select,
// fails the page instead of shipping.
const MAX_RAW_SELECT_OPTIONS = 9;

/** The value and label of every `SelectItem` element written inside `children`, at any depth. */
function selectItems(children: React.ReactNode): { value: unknown; label: React.ReactNode }[] {
  const items: { value: unknown; label: React.ReactNode }[] = [];
  const visit = (node: React.ReactNode) => {
    React.Children.forEach(node, (child) => {
      if (!React.isValidElement<{ children?: React.ReactNode; value?: unknown }>(child)) return;
      if (child.type === SelectItem) {
        items.push({ value: child.props.value, label: child.props.children });
        return;
      }
      if (child.props.children) visit(child.props.children);
    });
  };
  visit(children);
  return items;
}

function assertRawSelectOptionCount(children: React.ReactNode) {
  if (process.env.NODE_ENV !== 'development') return;
  const count = selectItems(children).length;
  if (count > MAX_RAW_SELECT_OPTIONS) {
    throw new Error(
      `Raw Select renders ${count} options; the registry caps it at ${MAX_RAW_SELECT_OPTIONS}. Use SearchableSelect or SelectWithCreate (werkflow-design skill, component registry).`,
    );
  }
}

const SelectContent = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = 'popper', ...props }, ref) => {
  assertRawSelectOptionCount(children);
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        ref={ref}
        className={cn(
          'relative z-50 max-h-96 min-w-[8rem] overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-pop',
          'data-[state=open]:animate-in data-[state=closed]:animate-out',
          'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
          'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
          'data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2',
          'data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2',
          position === 'popper' && 'data-[side=bottom]:translate-y-1 data-[side=top]:-translate-y-1',
          className,
        )}
        position={position}
        {...props}
      >
        <SelectScrollUpButton />
        <SelectPrimitive.Viewport
          className={cn(
            'p-1',
            position === 'popper' &&
              'h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]',
          )}
        >
          {children}
        </SelectPrimitive.Viewport>
        <SelectScrollDownButton />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
});
SelectContent.displayName = SelectPrimitive.Content.displayName;

const SelectLabel = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Label
    ref={ref}
    className={cn('px-2 py-1.5 text-sm font-semibold', className)}
    {...props}
  />
));
SelectLabel.displayName = SelectPrimitive.Label.displayName;

const SelectItem = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    ref={ref}
    className={cn(
      PRESS_FEEDBACK_CLASS,
      FIELD_WORKER_TARGET_CLASS,
      'relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-2 pr-8 text-sm outline-none',
      'focus-surface data-[highlighted]:bg-hover data-[highlighted]:text-hover-foreground',
      'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
      className,
    )}
    {...props}
  >
    <span className="absolute right-2 flex size-3.5 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <CheckIcon className="size-4" />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
));
SelectItem.displayName = SelectPrimitive.Item.displayName;

const SelectSeparator = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator ref={ref} className={cn('-mx-1 my-1 h-px bg-muted', className)} {...props} />
));
SelectSeparator.displayName = SelectPrimitive.Separator.displayName;

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
};
