import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SwitcherSelect } from '@/components/ui/switcher-select';

/** The mark the trigger shows for a company of this name. */
function markOf(name: string): string | undefined {
  const html = renderToStaticMarkup(
    <SwitcherSelect
      id="switcher"
      options={[{ value: 'a', label: name }]}
      value="a"
      onChange={() => {}}
      ariaLabel="Organisation wählen"
      listLabel="Deine Organisationen"
      placeholder="Organisation wählen"
      searchPlaceholder="Name suchen …"
      emptyMessage="Keine Organisation gefunden"
      disabled={false}
      action={undefined}
    />,
  );
  return /aria-hidden="true"[^>]*>([^<]*)<\/span>/.exec(html)?.[1];
}

test('the mark takes the first two words of a name, and no sign between them', () => {
  expect(markOf('Musterbetrieb Haustechnik GmbH')).toBe('MH');
  expect(markOf('Müller & Söhne')).toBe('MS');
  expect(markOf('Öztürk + 24h Notdienst')).toBe('Ö2');
  expect(markOf('Müller')).toBe('M');
});
