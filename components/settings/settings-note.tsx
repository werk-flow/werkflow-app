import { Skeleton } from '@/components/ui/skeleton';

/** A sentence between a settings group's controls. `loading` keeps its place without saying it. */
export function SettingsNote({
  text,
  id,
  loading = false,
}: {
  text: string;
  /** For the `aria-describedby` of the control it explains. */
  id?: string;
  loading?: boolean;
}) {
  return loading ? (
    <Skeleton className="text-action">
      <span className="invisible">{text}</span>
    </Skeleton>
  ) : (
    <p id={id} className="text-action text-muted-foreground wrap-anywhere">
      {text}
    </p>
  );
}
