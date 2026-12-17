import type { ReactNode } from 'react';

import { CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

/**
 * The title and description of a settings card. The card and its skeleton name
 * the same entry of `SETTINGS_CARDS`, so both break the text into the same lines.
 */
export function SettingsCardHeading({
  title,
  description,
  pending,
}: {
  title: string;
  description?: ReactNode;
  /** The card's `InlinePending`, beside the title. */
  pending?: ReactNode;
}) {
  return (
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        {title}
        {pending}
      </CardTitle>
      {description && <CardDescription>{description}</CardDescription>}
    </CardHeader>
  );
}
