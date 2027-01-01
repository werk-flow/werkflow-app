import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as lucide from 'lucide-react';
import { parse as parseCss } from 'postcss';
import { createElement, type ComponentProps, type ComponentType, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MaterialMarker } from '../../../../components/shared/material-marker';
import { FileIcon } from '../../../../components/shared/record-rows';
import { StatusPill, Badge } from '../../../../components/ui/badge';
import { BUTTON_VARIANTS, Button } from '../../../../components/ui/button';
import { Checkbox, ChecklistCheckbox } from '../../../../components/ui/checkbox';
import { Field } from '../../../../components/ui/field';
import { Input } from '../../../../components/ui/input';
import { InputOTP, InputOTPGroup } from '../../../../components/ui/input-otp';
import { KindIcon } from '../../../../components/ui/kind-icon';
import { ListCheckbox } from '../../../../components/ui/list-checkbox';
import { LiveDot } from '../../../../components/ui/live-dot';
import { Marker } from '../../../../components/ui/marker';

// What Grundlagen allows, taken from the registry itself (#848, "No drift", rule 4): every size each
// part offers, the Button's read from its variant table in every shape, as markup the drift check measures where the screen stands, at its width and in its
// field-worker density, and the icons Grundlagen shows. No number here is copied from a design.
// Bun renders it (registry.ts): Playwright compiles JSX for its component tests, components included.

type ButtonSize = keyof typeof BUTTON_VARIANTS.size;
type ButtonShape = keyof typeof BUTTON_VARIANTS.shape;
type PillSize = NonNullable<ComponentProps<typeof StatusPill>['size']>;

/** Every size of the status pill: `satisfies` fails when it gains one the list misses. */
const PILL_SIZES = { md: null, xs: null, sm: null, lg: null, xl: null } as const satisfies Record<
  PillSize,
  null
>;

const keys = <T extends object>(record: T): Extract<keyof T, string>[] =>
  Object.keys(record).filter((key): key is Extract<keyof T, string> => key in record);

const isIconSize = (size: ButtonSize): size is Extract<ButtonSize, `icon${string}`> =>
  size.startsWith('icon');

/** A button in one size and shape of the registry's variant table: an icon size holds an icon and its label. */
function ProbeButton({ size, shape }: { size: ButtonSize; shape: ButtonShape }): ReactElement {
  return isIconSize(size) ? (
    <Button size={size} shape={shape} label="Probe">
      <lucide.Plus />
    </Button>
  ) : (
    <Button size={size} shape={shape}>
      Probe
    </Button>
  );
}

/** One of each part in each of its sizes. */
function Parts(): ReactElement {
  return (
    <>
      {keys(BUTTON_VARIANTS.size).flatMap((size) =>
        keys(BUTTON_VARIANTS.shape).map((shape) => (
          <ProbeButton key={`${size}-${shape}`} size={size} shape={shape} />
        )),
      )}
      {keys(PILL_SIZES).map((size) => (
        <StatusPill key={size} domain="job" state="geparkt" size={size}>
          Probe
        </StatusPill>
      ))}
      <Badge>Probe</Badge>
      <Marker name="emergency">Probe</Marker>
      <Marker name="emergency" secondary>
        Probe
      </Marker>
      <KindIcon kind="job" />
      <KindIcon kind="job" selected />
      <FileIcon kind="offer" />
      <FileIcon kind="photo" />
      <FileIcon kind="document" />
      <MaterialMarker name="reserved">Probe</MaterialMarker>
      <MaterialMarker name="ordered">Probe</MaterialMarker>
      <LiveDot />
      <Checkbox aria-label="Probe" />
      <ListCheckbox aria-label="Probe" />
      <ChecklistCheckbox aria-label="Probe" checked />
      <Input aria-label="Probe" />
      <InputOTP aria-label="Probe" maxLength={6}>
        <InputOTPGroup sixDigits />
      </InputOTP>
      <Field density="form" label="Probe">
        <Input />
      </Field>
    </>
  );
}

/** Tailwind inlines shadow colours and can omit the variables from the built sheet.
 * The browser resolves the original declarations in the same theme as the page. */
function shadowProbes() {
  const probes: ReactElement[] = [];
  parseCss(readFileSync(join(ROOT, 'app/globals.css'), 'utf8')).walkAtRules('theme', (theme) => {
    theme.walkDecls(/^--shadow-[\w-]+$/, ({ prop, value }) => {
      probes.push(<div key={prop} data-shadow-token={prop} style={{ boxShadow: value }} />);
    });
  });
  return probes;
}

/**
 * The parts, once as an office worker and once as a field worker sees them: on the phone,
 * `data-field-worker` grows the targets (components/ui/field-worker-targets.ts).
 */
export function registryProbeMarkup(): string {
  return renderToStaticMarkup(
    <div>
      {shadowProbes()}
      <div>
        <Parts />
      </div>
      <div data-field-worker="">
        <Parts />
      </div>
    </div>,
  );
}

const ROOT = resolve(import.meta.dir, '../../../..');

/**
 * The code whose icons Grundlagen shows: its page and the registry parts it renders. Each path stands at
 * its read, so the plan can tell which changes reach the contracts (lib/testing/selection/read-paths.ts).
 */
function grundlagenSources(): string[] {
  const parts = (names: string[]): string[] => names.filter((name) => name.endsWith('.tsx'));
  return [
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-chat.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-comparison.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-content.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-controls.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-field-record.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-field-table.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-form.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-layers.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-lines.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-list.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-markers.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-page.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-parts.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-record.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-selection.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-status.tsx'), 'utf8'),
    readFileSync(join(ROOT, 'tests/ui-contracts/foundation-tokens.tsx'), 'utf8'),
    ...parts(readdirSync(join(ROOT, 'components/ui'))).map((name) =>
      readFileSync(join(ROOT, 'components/ui', name), 'utf8'),
    ),
    ...parts(readdirSync(join(ROOT, 'components/shared'))).map((name) =>
      readFileSync(join(ROOT, 'components/shared', name), 'utf8'),
    ),
  ];
}

const LUCIDE_IMPORT = /import\s*\{([^}]*)\}\s*from\s*'lucide-react'/g;

function isIcon(value: unknown): value is ComponentType {
  return typeof value === 'object' && value !== null && '$$typeof' in value;
}

/** An icon by its `lucide-…` classes, as the library renders them. */
export function glyphOf(icon: ComponentType): string {
  const classes = /class="([^"]*)"/.exec(renderToStaticMarkup(createElement(icon)))?.[1] ?? '';
  return classes
    .split(/\s+/)
    .filter((entry) => entry.startsWith('lucide-'))
    .toSorted()
    .join(' ');
}

/** The Lucide icons that Grundlagen shows. */
export function grundlagenGlyphs(): string[] {
  const names = new Set<string>();
  for (const source of grundlagenSources())
    for (const [, list = ''] of source.matchAll(LUCIDE_IMPORT))
      for (const entry of list.split(',')) {
        const name = entry
          .trim()
          .replace(/^type\s+/, '')
          .split(/\s+as\s+/)[0];
        if (name) names.add(name);
      }
  const library: Readonly<Record<string, unknown>> = lucide;
  return [...names].flatMap((name) => {
    const icon = library[name];
    return isIcon(icon) ? [glyphOf(icon)] : [];
  });
}

if (import.meta.main)
  process.stdout.write(JSON.stringify({ markup: registryProbeMarkup(), glyphs: grundlagenGlyphs() }));
