import { RegionLoadError } from '@/components/shared/region-load-error';
import { TextLink } from '@/components/ui/text-link';
import { cn } from '@/lib/utils';

/** The Anfrage a job or project came from; 'failed' when its read failed, null when there is none. */
export type OriginRequestLink = { label: string; href: string } | 'failed' | null;

/** „Entstanden aus …“ above a job or project, or the failed read with a retry. */
export function OriginRequestLine({
  originRequest,
  className = 'mb-4',
}: {
  originRequest: OriginRequestLink | undefined;
  className?: string;
}) {
  if (!originRequest) return null;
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
      <TextLink href={originRequest.href} className="font-medium">
        {originRequest.label}
      </TextLink>
    </p>
  );
}
