import { Eye, EyeOff } from 'lucide-react';
import { forwardRef, useState } from 'react';

import { plainButtonClassName } from '@/components/ui/plain-button';
import { cn } from '@/lib/utils';

import { Input, type InputProps } from './input';

type PasswordInputProps = Omit<InputProps, 'type'>;

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ className, ...props }, ref) => {
    const [isVisible, setIsVisible] = useState(false);

    const toggleVisibility = () => {
      setIsVisible((previous) => !previous);
    };

    return (
      <div className="relative">
        <Input
          {...props}
          ref={ref}
          type={isVisible ? 'text' : 'password'}
          className={cn('pr-12 field-worker-action-space', className)}
        />
        <button
          type="button"
          onClick={toggleVisibility}
          aria-label={isVisible ? 'Passwort verbergen' : 'Passwort anzeigen'}
          className={plainButtonClassName(
            'absolute inset-y-0 right-0 flex aspect-square h-full items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground',
          )}
        >
          {isVisible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
        </button>
      </div>
    );
  },
);
PasswordInput.displayName = 'PasswordInput';
