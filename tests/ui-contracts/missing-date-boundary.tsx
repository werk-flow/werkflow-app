import { useEffect, type ComponentProps } from 'react';
import { DatePicker as Picker } from '@/components/ui/date-picker';
import { useFieldContext } from '@/components/ui/field';

/** These forms always start with a date. Supply a missing value at the control boundary to test
 * the form's refusal without giving the real calendar a way to remove a required date. */
export function DatePicker(props: ComponentProps<typeof Picker>) {
  const field = useFieldContext();
  const id = props.id ?? field?.controlId;
  const { onChange } = props;
  useEffect(() => {
    const control = id && document.getElementById(id);
    if (!control) return;
    const empty = () => onChange(undefined);
    control.addEventListener('contract-missing-date', empty);
    return () => control.removeEventListener('contract-missing-date', empty);
  }, [id, onChange]);
  return <Picker {...props} />;
}
