import { expect, test } from 'bun:test';
import { KindIcon } from '@/components/ui/kind-icon';
import { Marker } from '@/components/ui/marker';

test('a marker takes a listed name or a family, and neither a colour, a glyph, a size nor a class', () => {
  const refused = [
    // @ts-expect-error The list is closed.
    <Marker key="name" name="urgent">
      Eilig
    </Marker>,
    // @ts-expect-error A marker says which one it is.
    <Marker key="none">Eilig</Marker>,
    // @ts-expect-error A listed marker has its own family.
    <Marker key="both" name="high" family="problem">
      Hoch
    </Marker>,
    // @ts-expect-error The quiet pill is no family.
    <Marker key="quiet" family="quiet">
      Entwurf
    </Marker>,
    // @ts-expect-error A marker takes no colour.
    <Marker key="color" name="high" color="destructive">
      Hoch
    </Marker>,
    // @ts-expect-error A marker takes no glyph class. Its own sign is a Lucide icon.
    <Marker key="glyph" family="waiting" glyph="glyph-review">
      Prüfen
    </Marker>,
    // @ts-expect-error A marker has one size.
    <Marker key="size" name="high" size="lg">
      Hoch
    </Marker>,
    // @ts-expect-error A marker takes no class.
    <Marker key="class" name="high" className="text-destructive">
      Hoch
    </Marker>,
  ];
  expect(refused).toHaveLength(8);
});

test('a kind icon takes a listed kind and no class', () => {
  const refused = [
    // @ts-expect-error The list is closed.
    <KindIcon key="kind" kind="truck" />,
    // @ts-expect-error A kind is no state, so it takes no colour.
    <KindIcon key="class" kind="vacation" className="bg-info-soft" />,
  ];
  expect(refused).toHaveLength(2);
});
