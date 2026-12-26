import { Field, useRemainingCharacters } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';

/** A text the loading screen knows already, and the limit its input counts down to. */
type CountedText = { value: string | undefined; maxLength: number };

function InputPlaceholder({ counted }: { counted: CountedText | undefined }) {
  // The line with the characters left stands below a long text here as well, so nothing moves.
  useRemainingCharacters(counted?.value, counted?.maxLength);
  return <Skeleton className="h-11 md:h-9" />;
}

/** A field of a settings page while its value loads: the words are the field's own (`SETTINGS_FIELDS`). */
export function SettingsFieldPlaceholder({
  text,
  counted,
}: {
  text: { label: string; required?: boolean; description?: string };
  counted?: CountedText;
}) {
  return (
    <Field density="form" {...text}>
      <InputPlaceholder counted={counted} />
    </Field>
  );
}
