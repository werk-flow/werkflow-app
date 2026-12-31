'use client';

import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { TextLink } from '@/components/ui/text-link';
import { useGroupRead } from '@/hooks/use-group-read';
import { cn } from '@/lib/utils';

/** The Anfrage a job or project came from; 'failed' when its read failed, null when there is none. */
export type OriginRequestLink = { id: string; number: string | null; summary: string } | 'failed' | null;

/** „Entstanden aus …“, or the failed read with a retry. */
function OriginRequestLine({
  originRequest,
  className,
}: {
  originRequest: Exclude<OriginRequestLink, null>;
  className: string;
}) {
  if (originRequest === 'failed') {
    return (
      <RegionLoadError
        title="Die Anfrage, aus der das entstanden ist, konnte nicht geladen werden"
        className={className}
      />
    );
  }
  return (
    <p className={cn('text-sm text-muted-foreground', className)}>
      Entstanden aus{' '}
      <TextLink href={`/anfragen/${originRequest.id}`} className="font-medium">
        Anfrage{' '}
        {originRequest.number ? (
          <span className="whitespace-nowrap">{originRequest.number}</span>
        ) : (
          `„${originRequest.summary}“`
        )}
      </TextLink>
    </p>
  );
}

/**
 * The request a job or project came from, or null. After a failed refresh the last one stays, marked as
 * outdated.
 */
export function useOriginRequest(originRequest: OriginRequestLink | undefined, id: string, className = '') {
  const { shown, stale } = useGroupRead<Exclude<OriginRequestLink, 'failed' | null> | 'none'>(
    originRequest === 'failed' ? null : (originRequest ?? 'none'),
    id,
  );
  if (!shown || (stale.stale && shown === 'none'))
    return <OriginRequestLine originRequest="failed" className={className} />;
  if (shown === 'none') return null;
  return (
    <StaleRegion {...stale}>
      <OriginRequestLine originRequest={shown} className={className} />
    </StaleRegion>
  );
}
