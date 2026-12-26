import { Check, X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { type PasswordRequirementFlags } from '@/lib/validation/password';

const REQUIREMENT_ITEMS: Array<{
  key: keyof PasswordRequirementFlags;
  label: string;
}> = [
  { key: 'length', label: 'Mindestens 8 Zeichen' },
  { key: 'uppercase', label: 'Mindestens ein Großbuchstabe' },
  { key: 'lowercase', label: 'Mindestens ein Kleinbuchstabe' },
  { key: 'number', label: 'Mindestens eine Zahl' },
];

type PasswordRequirementsProps = {
  requirements: PasswordRequirementFlags;
  className?: string;
};

export function PasswordRequirements({ requirements, className }: PasswordRequirementsProps) {
  return (
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops the list role of a list styled with list-style: none (Tailwind's base), so the role is stated
    <ul aria-live="polite" className={cn('space-y-1 text-sm', className)} role="list">
      {REQUIREMENT_ITEMS.map((item) => {
        const met = requirements[item.key];
        const Icon = met ? Check : X;
        return (
          <li key={item.key} className="flex items-center gap-2 text-muted-foreground">
            <Icon aria-hidden className="size-4 shrink-0" />
            <span className="sr-only">{met ? 'Erfüllt' : 'Nicht erfüllt'}</span>
            <span className={met ? 'text-success-text' : undefined}>{item.label}</span>
          </li>
        );
      })}
    </ul>
  );
}
