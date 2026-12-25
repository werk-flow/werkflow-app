import { Button, BUTTON_WIDTH } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';

/**
 * The save of a form inside a settings group, below its fields, and at the left, below it on phones, the
 * removal of what it edits. The page's filled button is another form's.
 */
export function SettingsFormActions({
  label,
  pending,
  pendingLabel = label,
  failure,
  remove,
}: {
  label: string;
  pending: boolean;
  pendingLabel?: string;
  failure: string | null;
  remove?: { pending: boolean; failure: string | null; onClick: () => void } | undefined;
}) {
  const width = BUTTON_WIDTH['form-submit'];
  return (
    <div className="mt-4 grid grid-cols-1 gap-4">
      <ErrorText>{failure}</ErrorText>
      <ErrorText>{remove?.failure}</ErrorText>
      <div className="flex flex-col-reverse justify-end gap-2 md:flex-row">
        {remove && (
          <div className="flex md:flex-1">
            <Button
              type="button"
              variant="outline"
              className={width}
              pending={remove.pending}
              onClick={remove.onClick}
            >
              Entfernen
            </Button>
          </div>
        )}
        <Button type="submit" variant="outline" className={width} pending={pending}>
          {pending ? pendingLabel : label}
        </Button>
      </div>
    </div>
  );
}
