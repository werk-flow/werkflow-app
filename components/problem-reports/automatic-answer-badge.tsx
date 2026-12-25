import { Badge } from '@/components/ui/badge';

/** Marks an answer a report thread wrote, so the reporter and support can tell it from a person's. Without a class it stands behind a label. */
export function AutomaticAnswerBadge({ className = 'ml-2 align-middle' }: { className?: string }) {
  return (
    <Badge variant="outline" className={className}>
      Automatisch geschrieben
    </Badge>
  );
}
