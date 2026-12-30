import { Skeleton } from '@/components/ui/skeleton';

export function textPlaceholder(text: string) {
  return (
    <Skeleton>
      <span className="invisible">{text}</span>
    </Skeleton>
  );
}
