import { skeletonProps } from '@/components/ui/skeleton';

/** A sentence between a settings group's controls. `loading` keeps its place without saying it. */
export function SettingsNote({ text, loading = false }: { text: string; loading?: boolean }) {
  return settingsNote(text, loading);
}

/** Repeated settings rows can place the same sentence without a component per line. */
export function settingsNote(text: string, loading = false) {
  return loading ? (
    <div {...skeletonProps('text-action')}>
      <span className="invisible">{text}</span>
    </div>
  ) : (
    <p className="text-action text-muted-foreground wrap-anywhere">{text}</p>
  );
}
