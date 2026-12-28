import { Skeleton } from '@/components/ui/skeleton';

/** A sentence between a settings group's controls. `loading` keeps its place without saying it. */
export function SettingsNote({ text, loading = false }: { text: string; loading?: boolean }) {
  return loading ? (
    <Skeleton className="text-action">
      <span className="invisible">{text}</span>
    </Skeleton>
  ) : (
    <p className="text-action text-muted-foreground wrap-anywhere">{text}</p>
  );
}
