import { Skeleton } from '@/components/ui/skeleton';

export function textPlaceholder(text: string, className?: string) {
  return (
    <Skeleton className={className}>
      <span className="invisible">{text}</span>
    </Skeleton>
  );
}
