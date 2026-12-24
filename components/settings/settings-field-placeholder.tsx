import { Field } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';

/** A field of a settings page while its value loads: the words are the field's own (`SETTINGS_FIELDS`). */
export function SettingsFieldPlaceholder({
  text,
}: {
  text: { label: string; required?: boolean; description?: string };
}) {
  return (
    <Field density="form" {...text}>
      <Skeleton className="h-11 md:h-9" />
    </Field>
  );
}
