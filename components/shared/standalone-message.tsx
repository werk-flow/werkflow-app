import { WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';

import { StandaloneTitle } from '@/components/shared/standalone-screen';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { FailureIcon } from '@/components/ui/kind-icon';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type MessageKind = 'blocked' | 'unavailable' | 'offline' | 'missing';

type MessageProps = {
  kind: MessageKind;
  title: string;
  description: ReactNode;
  children: ReactNode;
};

function MessageFrame({
  kind,
  title,
  description,
  children,
  loading = false,
}: Omit<MessageProps, 'title'> & { title: ReactNode; loading?: boolean }) {
  const failure = kind === 'blocked' || kind === 'unavailable';
  return (
    <div className="w-full max-w-md py-4 wrap-anywhere">
      <div className="flex items-start gap-3.5">
        {failure &&
          (loading ? (
            <Skeleton className="size-8 shrink-0 rounded-full" />
          ) : (
            <FailureIcon blocked={kind === 'blocked'} />
          ))}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {kind === 'offline' &&
              (loading ? (
                <Skeleton className="size-4 shrink-0" />
              ) : (
                <WifiOff aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              ))}
            {title}
          </div>
          <div className={cn('max-w-[52ch] text-sm text-muted-foreground', failure ? 'mt-0.5' : 'mt-1.5')}>
            {description}
          </div>
        </div>
      </div>
      <div className={cn('flex gap-3.5', failure ? 'mt-2.5' : 'mt-4')}>
        {failure && <span aria-hidden className="hidden w-8 shrink-0 md:block" />}
        <div className="flex min-w-0 flex-1 flex-wrap items-start gap-2">{children}</div>
      </div>
    </div>
  );
}

export function StandaloneMessage({ title, ...props }: MessageProps) {
  return <MessageFrame {...props} title={<StandaloneTitle>{title}</StandaloneTitle>} />;
}

export function StandaloneMessageSkeleton({
  kind,
  children,
}: {
  kind: Exclude<MessageKind, 'missing'>;
  children: ReactNode;
}) {
  return (
    <MessageFrame
      kind={kind}
      loading
      title={<Skeleton className={kind === 'unavailable' ? 'h-16 w-full' : 'h-8 w-3/4'} />}
      description={
        <div className="grid gap-1 py-0.5">
          <Skeleton className="h-4 w-full" />
          {kind !== 'blocked' && (
            <>
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full md:hidden" />
            </>
          )}
          <Skeleton className="h-4 w-2/3" />
        </div>
      }
    >
      <ButtonSkeleton className="max-md:w-full">{children}</ButtonSkeleton>
    </MessageFrame>
  );
}
