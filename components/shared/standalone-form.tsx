import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { FormPair } from '@/components/shared/form-layout';
import { Section } from '@/components/shared/section';
import { StandaloneTitle } from '@/components/shared/standalone-screen';
import { ErrorText } from '@/components/ui/error-text';

/** The route owns the native form, its POST method and validation mode. */
export function StandaloneForm({
  title,
  description,
  children,
}: {
  title: string | ReactElement;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="w-full max-w-md">
      <div className="mb-6 space-y-2 wrap-anywhere">
        {typeof title === 'string' ? <StandaloneTitle>{title}</StandaloneTitle> : title}
        <div className="text-sm text-muted-foreground">{description}</div>
      </div>
      {children}
    </div>
  );
}

export function StandaloneFormFooter({ children }: { children: ReactNode }) {
  return <div className="mt-6 text-center text-sm text-muted-foreground">{children}</div>;
}

export function StandaloneFields({
  children,
  firstPair,
}: {
  children: ReactNode;
  firstPair?: ComponentProps<typeof FormPair>['children'] | undefined;
}) {
  return (
    <div data-pattern-region="fields">
      <Section
        density="form"
        state={{
          kind: 'ready',
          content: (
            <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">
              {firstPair && <FormPair>{firstPair}</FormPair>}
              {children}
            </div>
          ),
        }}
      />
    </div>
  );
}

export function StandaloneActions({ children, error }: { children: ReactNode; error?: string | null }) {
  return (
    <>
      {error && (
        <div data-pattern-region="feedback" className="mt-4">
          <ErrorText>{error}</ErrorText>
        </div>
      )}
      <div data-pattern-region="actions" className="mt-6 grid grid-cols-1">
        {children}
      </div>
    </>
  );
}
