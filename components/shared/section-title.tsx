import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/** The title's frame on static host markup, without another component boundary. */
export function sectionTitleProps(className?: string) {
  return {
    className: cn(
      'flex items-center gap-1.5 text-base leading-5 font-semibold text-muted-foreground',
      className,
    ),
  };
}

/**
 * The title of a card or section on a detail page („Profil“, „Dokumente &
 * Bilder“): one step above its text, with an optional leading icon. One
 * spelling for every detail card, so neighbouring cards cannot drift into
 * different title styles. `as` keeps the heading level right for its place.
 */
export function SectionTitle({
  as: Heading = 'h3',
  id,
  icon,
  fact = false,
  className,
  children,
}: {
  as?: 'h2' | 'h3' | 'h4';
  /** For `aria-labelledby` on the section the title names. */
  id?: string;
  icon?: ReactNode;
  fact?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Heading id={id} {...sectionTitleProps(fact ? 'text-action font-medium' : className)}>
      {icon}
      {children}
    </Heading>
  );
}

/** A day separates groups of rows inside a list section. */
export function ListDayTitle({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h3
      id={id}
      // Day labels use the surrounding list’s medium weight. The heading face only has 600.
      // Offset PageBody’s top padding at each phone width.
      style={{
        fontFamily: 'inherit',
        minHeight: 'calc(var(--spacing) * 8.5)',
        top: 'calc(var(--spacing) * -4)',
      }}
      className="sticky z-10 flex items-center bg-background text-xs font-medium text-muted-foreground sm:-top-6! md:static"
    >
      {children}
    </h3>
  );
}

export function PreviewTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-xl font-semibold wrap-anywhere">{children}</h2>;
}
