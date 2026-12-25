import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

const eslint = createProbeLinter();
async function restrictions(source, filePath = 'components/ui-contract-probe.tsx') {
  const [result] = await eslint.lintText(source, { filePath });
  return result.messages.filter(
    ({ ruleId }) => ruleId === 'no-restricted-syntax' || ruleId?.startsWith('ui/'),
  );
}

describe('effective product UI lint configuration', () => {
  test('rejects both hand-built page column literals', async () => {
    expect(
      await restrictions(
        'export const Probe = () => <div className="h-full flex-col overflow-hidden"><div className="flex-1 overflow-auto p-4 sm:p-6" /></div>',
      ).then((messages) => messages.filter(({ message }) => !message.startsWith('A sideways scroller'))),
    ).toHaveLength(2);
  });

  test('a sideways scroller is a named ScrollRegion of the registry, a vertical list overflow-y-auto', async () => {
    const scrollers = async (source, filePath) =>
      (await restrictions(source, filePath)).filter(({ message }) =>
        message.startsWith('A sideways scroller'),
      );
    for (const source of [
      'export const P = () => <div className="max-h-80 overflow-auto" />',
      'export const P = () => <div className="md:overflow-x-auto" />',
      'export const P = () => <div className={`flex ${open ? "overflow-x-scroll" : ""}`} />',
      'export const P = () => <div data-scroll-region="table" />',
      'export const P = () => <div {...scrollRegion("table")} />',
      'export const P = () => <div style={{ overflowX: "auto" }} />',
    ]) {
      expect(await scrollers(source), source).toHaveLength(1);
    }
    for (const source of [
      'export const P = () => <div className="max-h-80 overflow-y-auto" />',
      'export const P = () => <ScrollRegion name="calendar" axes="both" />',
    ]) {
      expect(await scrollers(source), source).toHaveLength(0);
    }
    expect(
      await scrollers(
        'export const P = () => <div className="overflow-x-auto" />',
        'components/ui/probe.tsx',
      ),
    ).toHaveLength(0);
  });

  test('a token text color keeps its full opacity; size with line height and the viewer white stay free', async () => {
    const faded = async (source) =>
      (await restrictions(source)).filter(({ message }) => message.startsWith('A token text color'));
    for (const source of [
      'export const P = () => <span className="text-xs text-muted-foreground/70">(3)</span>',
      'export const P = () => <p className={cn("font-medium", active ? "text-primary-text" : "dark:text-foreground/60")} />',
      'export const P = () => <p className={`mt-1 text-destructive/80 ${tone}`} />',
    ]) {
      expect(await faded(source), source).toHaveLength(1);
    }
    for (const source of [
      'export const P = () => <span className="text-xs text-muted-foreground">(3)</span>',
      'export const P = () => <p className="text-sm/6 font-medium" />',
      'export const P = () => <p className="text-white/70" />',
      'export const P = () => <span className="bg-muted-foreground/20 border-muted-foreground/40" />',
    ]) {
      expect(await faded(source), source).toHaveLength(0);
    }
  });

  test('rejects native input attributes in all three static JSX spellings', async () => {
    for (const attribute of ['type="date"', 'type={"date"}', 'type={`date`}']) {
      expect(await restrictions(`export const Probe = () => <input ${attribute}/>`)).toHaveLength(1);
    }
  });

  test('rejects a native datalist and names the registry picker', async () => {
    const messages = await restrictions(
      'export const Probe = () => <datalist id="roles"><option value="Einkauf" /></datalist>',
    );
    expect(messages.map(({ message }) => message)).toEqual([
      expect.stringContaining('SearchableSelect (components/ui/searchable-select)'),
    ]);
  });

  test('rejects functional colour literals in class strings, style values and template strings', async () => {
    for (const source of [
      'export const Probe = () => <div className="bg-[rgba(123,44,191,0.12)]" />',
      'export const Probe = () => <div style={{ color: "rgb(34 197 94 / 0.8)" }} />',
      'export const Probe = () => <div style={{ background: `hsl(160 70% 40%)` }} />',
      'const css = `.cell { border-color: #e5e5e5; }`; export const Probe = () => <style>{css}</style>',
    ]) {
      expect(await restrictions(source), source).toHaveLength(1);
    }
    for (const source of [
      'export const Probe = () => <div className="bg-calendar-holiday border-calendar-grid" />',
      'export const Probe = () => <a href={`#planning-warning-reason`} />',
    ]) {
      expect(await restrictions(source), source).toHaveLength(0);
    }
  });

  test('rejects a hand-built full-screen frame outside StandaloneScreen', async () => {
    expect(
      await restrictions(
        'export const Probe = () => <div className="flex min-h-dvh flex-col items-center justify-center px-4" />',
      ),
    ).toHaveLength(1);
    expect(
      await restrictions(
        'export const Probe = () => <div className="flex min-h-dvh flex-col items-center justify-center px-4" />',
        'components/shared/standalone-screen.tsx',
      ),
    ).toHaveLength(0);
  });

  test('rejects a stored date rendered as text', async () => {
    for (const source of [
      'export const Probe = () => <p>ab {record.validFrom}</p>',
      'export const Probe = () => <p>{conflict.localDate ? ` (${conflict.localDate})` : ""}</p>',
      'export const Probe = () => <p>{record.validUntil ? " bis " + record.validUntil : ""}</p>',
    ]) {
      expect(await restrictions(source), source).toHaveLength(1);
    }
    expect(
      await restrictions('export const Probe = () => <p>ab {formatGermanDate(record.validFrom)}</p>'),
    ).toHaveLength(0);
  });

  test('rejects a hand-written detail card title and its extracted class constant', async () => {
    const messages = await restrictions(
      'export const Probe = () => <h3 className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Profil</h3>',
    );
    expect(messages.filter(({ ruleId }) => ruleId === 'ui/no-raw-heading-classes')).toHaveLength(1);
    expect(
      await restrictions(
        'export const titleClass = "font-semibold uppercase tracking-wide text-muted-foreground";',
      ),
    ).toHaveLength(1);
  });

  test('rejects the page title style on an h2', async () => {
    expect(
      await restrictions(
        'export const Probe = () => <h2 className="text-xl font-semibold tracking-tight">Zeitkonto</h2>',
      ),
    ).toHaveLength(1);
    expect(
      await restrictions('export const Probe = () => <h2 className="text-lg font-semibold">Zeitkonto</h2>'),
    ).toHaveLength(1);
    expect(await restrictions('export const Probe = () => <SubpageHeader title="Zeitkonto" />')).toHaveLength(
      0,
    );
  });

  test('reserves the search magnifier for SearchInput', async () => {
    expect(
      await restrictions(
        'import { Search } from "lucide-react"; export const Probe = () => <div><Search /><Input /></div>',
      ),
    ).toHaveLength(1);
    expect(
      await restrictions('import { SearchX } from "lucide-react"; export const Probe = () => <SearchX />'),
    ).toHaveLength(0);
  });

  test('reserves fixed positioning for the named floating layers', async () => {
    for (const source of [
      'export const Probe = () => <Button className="fixed bottom-6 right-6 md:hidden" />',
      'export const Probe = () => <div className={`max-sm:fixed inset-0 ${tone}`} />',
    ]) {
      expect(await restrictions(source), source).toHaveLength(1);
    }
    expect(
      await restrictions('export const Probe = () => <div className="table-fixed sticky top-0" />'),
    ).toHaveLength(0);
    expect(
      await restrictions(
        'export const Probe = () => <div className="fixed inset-0" />',
        'components/clock-fab.tsx',
      ),
    ).toHaveLength(0);
  });

  test('requires Field even when a label/input stack already has spacing', async () => {
    expect(
      await restrictions(
        'export const Probe = () => <div className="grid gap-2"><Label>Name</Label><Input /></div>',
      ),
    ).toHaveLength(1);
  });

  test('rejects conditional, fragment, and nested controls beside a raw Label', async () => {
    for (const control of [
      '{visible && <Input />}',
      '{visible ? <Input /> : <Textarea />}',
      '<><Input /></>',
      '<div><Input /></div>',
    ]) {
      expect(
        await restrictions(
          `export const Probe = () => <div className="grid gap-2"><Label>Name</Label>${control}</div>`,
        ),
      ).toHaveLength(1);
    }
  });

  test('respects Field ownership and standalone or checkbox labels', async () => {
    for (const source of [
      '<Field label="Name"><div><Label>Zusatz</Label><Input /></div></Field>',
      '<div className="space-y-2"><Label>Abschnitt</Label><Field label="Name"><Input /></Field></div>',
      '<div className="flex items-center gap-2"><Checkbox /><Label>Aktiv</Label></div>',
    ])
      expect(await restrictions(`export const Probe = () => ${source}`)).toHaveLength(0);
  });

  for (const path of [
    'components/realtime/realtime-provider.tsx',
    'components/shared/page-shell.tsx',
    'app/reset-password/reset-password-form.tsx',
    'hooks/use-business-day-refresh.ts',
    // The organization switch starts its navigation with the plain startTransition.
    'components/organization/organization-context.tsx',
  ]) {
    test(`${path} keeps the unrelated transition restriction`, async () => {
      expect(
        await restrictions(
          'import {useTransition} from "react"; export function Probe(){ return useTransition(); }',
          path,
        ),
      ).toHaveLength(1);
    });
  }

  test('the named transition owner still rejects native inputs and global sign-out', async () => {
    for (const path of ['components/dokumente/document-library-content.tsx']) {
      expect(
        await restrictions(
          'export function Probe(){ client.auth.signOut(); return <input type={"date"}/>; }',
          path,
        ),
      ).toHaveLength(2);
    }
  });

  test("rejects a Lucide strokeWidth prop but not an SVG primitive's", async () => {
    const [icon] = await eslint.lintText(
      'import { Check } from "lucide-react"; export const Probe = () => <Check strokeWidth={3} />;',
      { filePath: 'components/ui-contract-probe.tsx' },
    );
    expect(icon.messages.map(({ ruleId }) => ruleId)).toContain('ui/no-lucide-stroke-width');
    const [circle] = await eslint.lintText(
      'export const Probe = () => <svg><circle strokeWidth={3} /></svg>;',
      { filePath: 'components/ui-contract-probe.tsx' },
    );
    expect(circle.messages.map(({ ruleId }) => ruleId)).not.toContain('ui/no-lucide-stroke-width');
  });

  test('rejects numbered palette classes in product JSX but not the semantic tokens', async () => {
    expect(
      await restrictions(
        'export const Probe = () => <span className="bg-green-100 text-green-800 dark:text-green-300" />',
      ).then((messages) => messages.filter(({ ruleId }) => ruleId === 'no-restricted-syntax')),
    ).toHaveLength(1);
    expect(
      await restrictions(
        'export const Probe = () => <span className={`rounded-sm ${active ? "text-yellow-700" : ""}`} />',
      ),
    ).toHaveLength(1);
    expect(
      await restrictions(
        'export const Probe = () => <span className="bg-success-soft text-success-soft-foreground border-warning/40 text-destructive bg-muted" />',
      ),
    ).toHaveLength(0);
  });

  test('requires explicit boundary types under lib but not in components', async () => {
    const source = 'export function probe(value) { return value; }';
    const [library] = await eslint.lintText(source, { filePath: 'lib/boundary-probe.ts' });
    expect(library.messages.map(({ ruleId }) => ruleId)).toContain(
      '@typescript-eslint/explicit-module-boundary-types',
    );
    const [component] = await eslint.lintText(source, { filePath: 'components/boundary-probe.ts' });
    expect(component.messages.map(({ ruleId }) => ruleId)).not.toContain(
      '@typescript-eslint/explicit-module-boundary-types',
    );
  });

  test('rejects ring offsets in product JSX', async () => {
    expect(
      await restrictions(
        'export const Probe = () => <div className="focus-visible:ring-2 focus-visible:ring-offset-1" />',
      ),
    ).toHaveLength(1);
  });

  test('requires a reason on every lint suppression and rejects stale ones', async () => {
    const [reasonless] = await eslint.lintText(
      '// eslint-disable-next-line no-console\nconsole.log("x");\n',
      { filePath: 'components/comment-probe.ts' },
    );
    expect(reasonless.messages.map(({ ruleId }) => ruleId)).toContain(
      '@eslint-community/eslint-comments/require-description',
    );
    const [stale] = await eslint.lintText(
      '// eslint-disable-next-line no-console -- nothing to suppress here\nexport const value = 1;\n',
      { filePath: 'components/comment-probe.ts' },
    );
    expect(stale.messages.some(({ message }) => message.includes('Unused eslint-disable directive'))).toBe(
      true,
    );
    const [reasoned] = await eslint.lintText(
      '// eslint-disable-next-line no-console, no-restricted-properties -- deliberate diagnostic\nconsole.log("x");\n',
      { filePath: 'components/comment-probe.ts' },
    );
    expect(reasoned.messages).toHaveLength(0);
  });

  test('product code logs only through lib/logging.ts', async () => {
    for (const filePath of [
      'lib/probe.ts',
      'components/probe.tsx',
      'hooks/use-probe.ts',
      'app/(app)/probe/page.tsx',
      'app/api/probe/route.ts',
      'app/auth/probe/route.ts',
      'proxy.ts',
    ]) {
      const [raw] = await eslint.lintText(
        'export function f(error: unknown) { console.error("x", error); }\n',
        {
          filePath,
        },
      );
      expect(
        raw.messages.map(({ ruleId }) => ruleId),
        filePath,
      ).toContain('no-restricted-properties');
    }
    const [helper] = await eslint.lintText(
      "import { logError } from '@/lib/logging';\nexport function f(error: unknown) { logError('x', error); }\n",
      { filePath: 'lib/probe.ts' },
    );
    expect(helper.messages.filter(({ ruleId }) => ruleId === 'no-restricted-properties')).toEqual([]);
  });

  test('a hand-written uuid regex fails outside the uuid module of the contracts package and the Deno edge functions', async () => {
    const uuidPatterns = async (source, filePath) =>
      (await restrictions(source, filePath)).filter(({ message }) =>
        message.startsWith('A hand-written uuid pattern'),
      );
    for (const pattern of [
      '/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i',
      '/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i',
      '/^[\\da-fA-F]{8}-/',
    ]) {
      for (const filePath of [
        'lib/probe.ts',
        'components/probe.tsx',
        'lib/probe.test.ts',
        'packages/contracts/src/probe.ts',
      ]) {
        expect(
          await uuidPatterns(`export const id = ${pattern};`, filePath),
          `${filePath} ${pattern}`,
        ).toHaveLength(1);
      }
      for (const filePath of ['packages/contracts/src/uuid.ts', 'supabase/functions/_shared/probe.ts']) {
        expect(
          await uuidPatterns(`export const id = ${pattern};`, filePath),
          `${filePath} ${pattern}`,
        ).toEqual([]);
      }
    }
    expect(await uuidPatterns('export const stamp = /^\\d{8}T\\d{6}Z$/;', 'lib/probe.ts')).toEqual([]);
    // The home keeps the zod bans away from everything else.
    expect(
      (await restrictions('export const s = z.string().uuid();', 'supabase/functions/_shared/probe.ts'))
        .length,
    ).toBe(1);
  });

  test('a submit button is disabled only on pending or availability flags', async () => {
    for (const expression of [
      'isSaving || reason.trim().length < 3',
      'pending || !selectedId',
      '!isValid || isLoading',
      "busy.isBusy('state') || !workTargetId",
      // A save without a change stays pressable and says so (the settings saves).
      '!canEdit || isSaving || !form.formState.isDirty',
      'isSaving || !regionDirty',
    ]) {
      expect(
        await restrictions(
          `export const Probe = () => <Button type="submit" disabled={${expression}}>Speichern</Button>`,
        ),
        expression,
      ).toHaveLength(1);
    }
    for (const expression of [
      'isSaving',
      'isPending || optionBusy.anyBusy',
      "busy.isBusy('state')",
      '!canEdit || isSaving',
      'formDisabled',
    ]) {
      expect(
        await restrictions(
          `export const Probe = () => <Button type="submit" disabled={${expression}}>Speichern</Button>`,
        ),
        expression,
      ).toHaveLength(0);
    }
  });

  test('a local condition behind a disabled flag is judged by what it computes', async () => {
    const probe = (body, disabled, attributes = 'type="submit"') =>
      `export function Probe({ submitting, isSaving, isUploading, reason, role, statusIntent, selectedIds, selectedRegion, initialRegion }) { ${body} return <Button ${attributes} disabled={${disabled}}>Speichern</Button>; }`;
    for (const [body, disabled] of [
      ['', 'submitting || validationCheck'],
      ['const submitDisabled = submitting || reason.trim().length < 8;', 'submitDisabled'],
      [
        'const statusDisabled = statusIntent !== null && reason.trim().length < 8;',
        'submitting || statusDisabled',
      ],
      ['const blocked = isSaving || reasonMissing;', 'blocked'],
    ]) {
      expect(
        (await restrictions(probe(body, disabled))).map(({ ruleId }) => ruleId),
        `${body} ${disabled}`,
      ).toEqual(['ui/submit-disabled-only-while-pending']);
    }
    for (const [body, disabled] of [
      ['const submitDisabled = isSaving || isUploading;', 'submitDisabled'],
      ["const canEdit = role === 'admin';", '!canEdit || isSaving'],
      ['const { formDisabled } = props;', 'formDisabled'],
    ]) {
      expect(await restrictions(probe(body, disabled)), `${body} ${disabled}`).toHaveLength(0);
    }
    for (const [body, disabled] of [
      ['const validationCheck = !reason.trim();', 'submitting || validationCheck'],
      ['const linkDisabled = isSaving || selectedIds.size === 0;', 'linkDisabled'],
    ]) {
      expect(
        (await restrictions(probe(body, disabled, 'onClick={save}'))).map(({ ruleId }) => ruleId),
        `${body} ${disabled}`,
      ).toEqual(['ui/action-disabled-only-while-pending']);
    }
    expect(
      await restrictions(
        probe(
          'const regionDirty = selectedRegion !== initialRegion;',
          'isSaving || !regionDirty',
          'onClick={save}',
        ),
      ),
    ).toHaveLength(0);
  });

  test('no file switches off the disabled-button rules; an exception is an inline disable with its reason', async () => {
    const { default: config } = await import('../../eslint.config.mjs');
    for (const block of config) {
      for (const rule of ['ui/submit-disabled-only-while-pending', 'ui/action-disabled-only-while-pending']) {
        const setting = block.rules?.[rule];
        if (setting === undefined) continue;
        expect([setting].flat()[0], `${rule} in ${JSON.stringify(block.files)}`).toBe('error');
      }
    }
  });

  test('a Boolean() wrapper names the flag it coerces', async () => {
    const [selection] = await restrictions(
      'export const Probe = () => <Button type="submit" disabled={Boolean(selectedId)}>Speichern</Button>',
    );
    expect(selection?.ruleId).toBe('ui/submit-disabled-only-while-pending');
    expect(selection?.message).toContain('`selectedId`');
    expect(
      await restrictions(
        'export const Probe = () => <Button type="submit" disabled={Boolean(isSaving)}>Speichern</Button>',
      ),
    ).toHaveLength(0);
  });

  test('an action button is disabled only while pending, never on a missing choice or text', async () => {
    for (const expression of [
      'isSaving || !selectedProjectId',
      'isPending || selectedDocumentIds.size === 0',
      'extending || reason.trim().length < 8',
      '!editingTeamName.trim() || pendingAction !== null',
      '!form.selectedId',
    ]) {
      const messages = await restrictions(
        `export const Probe = () => <Button onClick={save} disabled={${expression}}>Speichern</Button>`,
      );
      expect(
        messages.map(({ ruleId }) => ruleId),
        expression,
      ).toEqual(['ui/action-disabled-only-while-pending']);
    }
    for (const expression of [
      'isSaving',
      'anyBusy || Boolean(loadError)',
      'busy || page >= lastPage',
      'isBusy || !canRestore',
      'isPending || !hasChanges',
    ]) {
      expect(
        await restrictions(
          `export const Probe = () => <Button onClick={save} disabled={${expression}}>Speichern</Button>`,
        ),
        expression,
      ).toHaveLength(0);
    }
    // A submit button is the submit rule's alone, so it is reported once.
    expect(
      (
        await restrictions(
          'export const Probe = () => <Button type="submit" disabled={!selectedId}>Speichern</Button>',
        )
      ).map(({ ruleId }) => ruleId),
    ).toEqual(['ui/submit-disabled-only-while-pending']);
  });

  test('the disabled-button rules judge what a flag computes: state values, counts, useMemo and *Disabled props', async () => {
    const ruleIds = async (source) => (await restrictions(source)).map(({ ruleId }) => ruleId);
    const component = (body, button) =>
      `export function Probe({ isSaving, items, changeCount, readiness, reason, hydrated, canEdit, isDirty, selectedIds, onSave }) { ${body} return ${button}; }`;
    const action = (disabled) => `<Button onClick={onSave} disabled={${disabled}}>Speichern</Button>`;
    const submit = (disabled) => `<Button type="submit" disabled={${disabled}}>Speichern</Button>`;
    // The loopholes: each hides a missing input and fails now.
    for (const [body, button, rule] of [
      ['const [file, setFile] = useState(null);', action('isSaving || !file'), 'action'],
      ["const [value, setValue] = React.useState('');", action("value === ''"), 'action'],
      ['', action('isSaving || items.length === 0'), 'action'],
      ['', action('!items.length'), 'action'],
      ['', action('changeCount === 0'), 'action'],
      ['', action('selectedIds.size < 1 || isSaving'), 'action'],
      [
        'const canSubmit = useMemo(() => items.length > 0 && !isSaving, [items, isSaving]);',
        action('!canSubmit'),
        'action',
      ],
      [
        'const canSubmit = useMemo(() => { return reason.trim().length > 2; }, [reason]);',
        submit('!canSubmit'),
        'submit',
      ],
      ['const blocked = () => !reason.trim();', action('blocked()'), 'action'],
      ['', '<ReasonForm submitDisabled={!reason.trim()} />', 'submit'],
      ['', '<ReasonForm submitDisabled={isSaving || items.length === 0} />', 'submit'],
      ['const [note, setNote] = useState("");', '<Toolbar saveDisabled={!note} />', 'action'],
      [
        'const [file, setFile] = useState(null); const canSubmit = file !== null && !isSaving;',
        action('!canSubmit'),
        'action',
      ],
    ]) {
      expect(await ruleIds(component(body, button)), `${body} ${button}`).toEqual([
        `ui/${rule}-disabled-only-while-pending`,
      ]);
    }
    // The legitimate shapes stay valid.
    for (const [body, button] of [
      ['', action('isSaving')],
      ['', action('!hydrated || !canEdit || !isDirty')],
      ['const [isRemoving, setIsRemoving] = useState(false);', action('isRemoving')],
      ['const [uploadingCount, setUploadingCount] = useState(0);', action('uploadingCount > 0')],
      ['', action('readiness === null')],
      [
        'const canSubmit = useMemo(() => readiness !== null && !isSaving, [readiness, isSaving]);',
        action('!canSubmit'),
      ],
      ['const busy = useMemo(() => isSaving, [isSaving]);', submit('busy')],
      ['', '<ReasonForm submitDisabled={isSaving} />'],
      ['', '<ReasonForm submitDisabled={!canEdit || isSaving} />'],
      ['', '<Toolbar fieldsDisabled={!canEdit} />'],
      ['const { formDisabled } = props;', '<Inner submitDisabled={formDisabled} />'],
    ]) {
      expect(await restrictions(component(body, button)), `${body} ${button}`).toHaveLength(0);
    }
  });

  test('Button pending disables like disabled, so it answers to the same pending-only rules', async () => {
    expect(
      (
        await restrictions(
          'export const Probe = () => <Button type="submit" pending={!selectedId}>Speichern</Button>',
        )
      ).map(({ ruleId }) => ruleId),
    ).toEqual(['ui/submit-disabled-only-while-pending']);
    expect(
      (
        await restrictions(
          'export const Probe = () => <Button onClick={save} pending={reason.trim().length < 8}>Speichern</Button>',
        )
      ).map(({ ruleId }) => ruleId),
    ).toEqual(['ui/action-disabled-only-while-pending']);
    expect(
      await restrictions(
        'export const Probe = () => <Button type="submit" pending={isSaving} disabled={isSaving}>Speichern</Button>',
      ),
    ).toHaveLength(0);
  });

  test('a placeholder is Skeleton and a running action is Spinner or Button pending', async () => {
    for (const source of [
      'export const Probe = () => <div className="h-4 bg-muted animate-pulse" />',
      'export const Probe = ({ busy }) => <span className={`size-4 ${busy ? "animate-spin" : ""}`} />',
      "import { Loader2 } from 'lucide-react'; export const Probe = () => <Loader2 />",
    ]) {
      expect(
        (await restrictions(source)).map(({ ruleId, message }) => `${ruleId}: ${message.slice(0, 37)}`),
        source,
      ).toEqual(['no-restricted-syntax: Render Skeleton for a placeholder and']);
    }
    for (const source of [
      'export const Probe = () => <Skeleton className="h-4 w-24" />',
      'export const Probe = ({ busy }) => <Button pending={busy}>Speichern</Button>',
      'export const Probe = () => <span className="size-2 rounded-full bg-success animate-live" />',
    ]) {
      expect(await restrictions(source), source).toHaveLength(0);
    }
    // A browser-only dynamic names what stands in its place until its chunk arrives.
    const dynamicRestrictions = async (source) =>
      (await restrictions(source)).filter(({ message }) => message.startsWith('A browser-only dynamic'));
    expect(
      await dynamicRestrictions("export const Section = dynamic(() => import('./section'), { ssr: false });"),
    ).toHaveLength(1);
    for (const source of [
      "export const Section = dynamic(() => import('./section'), { ssr: false, loading: () => <Skeleton /> });",
      "export const Hint = dynamic(() => import('./hint'), { ssr: false, loading: () => null });",
      "export const Section = dynamic(() => import('./section'));",
    ]) {
      expect(await dynamicRestrictions(source), source).toHaveLength(0);
    }
    // The registry implements the primitives.
    expect(
      await restrictions(
        'export const Probe = () => <div className="animate-pulse" />',
        'components/ui/probe.tsx',
      ),
    ).toHaveLength(0);
    // Tests settle on the busy attributes, never on an animation class.
    const [result] = await eslint.lintText("export const busy = '.animate-spin:visible';", {
      filePath: 'tests/audit/support/probe.ts',
    });
    expect(result.messages.map(({ ruleId }) => ruleId)).toEqual(['no-restricted-syntax']);
  });

  test('an icon button is named only by a non-empty label, never by a spread or an aria-label', async () => {
    for (const source of [
      '<Button size="icon" label=""><X /></Button>',
      '<Button size="icon" label=" "><X /></Button>',
      '<Button size="icon" label><X /></Button>',
      '<Button size="icon" {...triggerProps}><X /></Button>',
      '<Button size="icon" aria-label="Schließen"><X /></Button>',
      '<Button size="icon"><X /><span className="sr-only">Schließen</span></Button>',
    ]) {
      expect(await restrictions(`export const Probe = () => ${source}`), source).toHaveLength(1);
    }
    for (const source of [
      '<Button size="icon" label={label}><X /></Button>',
      '<Button size="icon" label="Schließen"><X /></Button>',
    ]) {
      expect(await restrictions(`export const Probe = () => ${source}`), source).toHaveLength(0);
    }
  });

  test('a pending flag set before an await is reset on the failure path too', async () => {
    for (const body of [
      'setIsSaving(true); const result = await save(); setIsSaving(false); return result;',
      'setBusy(true); try { await save(); } catch (error) { report(error); } await reload(); setBusy(false);',
      'setIsDeleting(true); await save(); if (failed) { setIsDeleting(false); }',
    ]) {
      const messages = await restrictions(`export function useProbe() { return async () => { ${body} }; }`);
      expect(
        messages.map(({ ruleId }) => ruleId),
        body,
      ).toEqual(['ui/pending-reset-on-failure']);
    }
    for (const body of [
      'setIsSaving(true); try { await save(); } finally { setIsSaving(false); }',
      'setIsSaving(true); try { await save(); } catch { setIsSaving(false); return; } setIsSaving(false);',
      'setIsSaving(true); await save().catch(report); setIsSaving(false);',
      'setIsSaving(true); try { await save(); } finally { setIsSaving(false); } await reload();',
      'setIsOpen(true); await save(); setIsOpen(false);',
      'void busy.run(id, async () => { setIsLoading(true); await read(); setIsLoading(false); }).catch(() => setIsLoading(false));',
    ]) {
      expect(
        await restrictions(
          `export function useProbe() { return async () => { ${body} }; }`,
          'hooks/use-probe.ts',
        ),
        body,
      ).toHaveLength(0);
    }
  });

  test('a save answer never sets a field the user can edit meanwhile', async () => {
    const answers = async (source) =>
      (await restrictions(source)).filter(({ ruleId }) => ruleId === 'ui/save-answer-keeps-newer-edits');
    // The offence of werk-flow/werkflow-app#452, reduced: the article price form cleared itself on success.
    const priceForm = (onSuccess) => `
      export function Probe({ onAdd }) {
        const [form, setForm] = useState(() => emptyPriceForm());
        const submit = () => void run(async () => {
          const result = await onAdd(form);
          if (result.success) ${onSuccess};
        });
        return <AmountField form={form} setForm={setForm} onSubmit={submit} />;
      }
      function AmountField({ form, setForm }) {
        return <Input value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />;
      }`;
    for (const source of [
      priceForm('setForm(emptyPriceForm())'),
      priceForm('setForm(() => emptyPriceForm())'),
      `export function Probe() {
        const [name, setName] = useState('');
        const save = () => create(name).then(() => setName(''));
        return <Input value={name} onChange={(event) => setName(event.target.value)} onBlur={save} />;
      }`,
      // A change handler kept in a local function.
      `export function Probe() {
        const [name, setName] = useState('');
        const changeName = (event) => setName(event.target.value);
        const save = async () => { await create(name); setName(''); };
        return <Input value={name} onChange={changeName} onBlur={save} />;
      }`,
      `export function Probe() {
        const [note, setNote] = useState('');
        const send = async () => { setNote(''); const result = await post(note); if (!result.success) setNote(note); };
        return <Textarea value={note} onChange={(event) => setNote(event.target.value)} onBlur={send} />;
      }`,
    ]) {
      expect(await answers(source), source).toHaveLength(1);
    }
    for (const source of [
      // A same-named state elsewhere in the file is no field of this one.
      `export function Editor() {
        const [name, setName] = useState('');
        return <Input value={name} onChange={(event) => setName(event.target.value)} />;
      }
      export function Label({ load }) {
        const [name, setName] = useState('');
        useEffect(() => { void load().then((label) => setName(label)); }, [load]);
        return <span>{name}</span>;
      }`,
      `export function Editor() {
        const [name, setName] = useState('');
        return <Input value={name} onChange={(event) => setName(event.target.value)} />;
      }
      export function Status({ load }) {
        const [name, setName] = useState('');
        useEffect(() => { void load().then((label) => setName(label)); }, [load]);
        return <><StatusPicker onValueChange={() => setName('')} /><span>{name}</span></>;
      }`,
      priceForm('setForm((current) => (current === form ? emptyPriceForm() : current))'),
      priceForm('saved(form, emptyPriceForm())'),
      // A state no control shows, and a reset before the await.
      `export function Probe() {
        const [error, setError] = useState(null);
        const [name, setName] = useState('');
        const save = async () => { setError(null); setName(name.trim()); const result = await create(name); setError(result.error); };
        return <Input value={name} error={error} onChange={(event) => { setName(event.target.value); setError(null); }} onBlur={save} />;
      }`,
    ]) {
      expect(await answers(source), source).toHaveLength(0);
    }
  });

  test('a region that renders nothing for an empty list says why', async () => {
    const silent = async (source) =>
      (await restrictions(source)).filter(({ ruleId }) => ruleId === 'ui/empty-list-says-why');
    for (const source of [
      'export function Rows({ rows }) { if (rows.length === 0) return null; return <List rows={rows} />; }',
      'export function Rows({ rows }) { if (!rows?.length) { return null; } return <List rows={rows} />; }',
      'export function Rows({ rows }) { if (!(open ? rows.size > 0 : shown)) return null; return <List rows={rows} />; }',
      'export function Rows({ rows }) { const isEmpty = rows.length === 0; if (isEmpty) return null; return <List rows={rows} />; }',
      'export const P = () => <div>{rows.length > 0 && <section><h2>Teams</h2></section>}</div>;',
      'export const P = () => <div>{rows.length > 0 ? <section><SectionTitle>Teams</SectionTitle></section> : null}</div>;',
      'export const P = () => <div>{rows.length === 0 ? null : <section><h3>Teams</h3></section>}</div>;',
      // A comment without a reason, and one that stands elsewhere.
      'export function Rows({ rows }) {\n  // Hidden while empty:\n  if (rows.length === 0) return null;\n  return <List rows={rows} />;\n}',
      '// Hidden while empty: nobody misses it.\n\nexport function Rows({ rows }) {\n  if (rows.length === 0) return null;\n  return <List rows={rows} />;\n}',
    ]) {
      expect(await silent(source), source).toHaveLength(1);
    }
    for (const source of [
      'export function Rows({ rows }) {\n  // Hidden while empty: nobody misses it,\n  // whatever the role.\n  if (rows.length === 0) return null;\n  return <List rows={rows} />;\n}',
      'export const P = () => (\n  <div>\n    {/* Hidden while empty: nobody misses it. */}\n    {rows.length > 0 && <section><h2>Teams</h2></section>}\n  </div>\n);',
      'export function Rows({ rows }) { if (rows.length === 0) return <EmptyState reason="" done />; return <List rows={rows} />; }',
      'export function Rows({ rows }) { if (!open) return null; return <List rows={rows} />; }',
      // A part without a heading belongs to its region, and a helper renders none.
      'export const P = () => <div>{rows.length > 0 && <Count value={rows.length} />}</div>;',
      'function sentence(rows) { if (rows.length === 0) return null; return rows.join(); }',
    ]) {
      expect(await silent(source), source).toHaveLength(0);
    }
  });

  test('a page-wide bubble-phase keydown listener skips a consumed key', async () => {
    for (const body of [
      "const onKey = (event) => { if (event.key === 'Escape') close(); }; document.addEventListener('keydown', onKey);",
      "window.addEventListener('keydown', (event) => { if (event.key === 'c') create(); });",
      "function onKey(event) { if (event.key === 'Escape') close(); } window.addEventListener('keydown', onKey, { capture: false });",
    ]) {
      expect(
        (
          await restrictions(
            `export function useProbe() { useEffect(() => { ${body} }, []); }`,
            'hooks/use-probe.ts',
          )
        ).map(({ ruleId }) => ruleId),
        body,
      ).toEqual(['ui/global-key-handler-respects-consumed']);
    }
    for (const body of [
      "const onKey = (event) => { if (event.key === 'Escape' && !event.defaultPrevented) close(); }; document.addEventListener('keydown', onKey);",
      "window.addEventListener('keydown', (event) => { event.preventDefault(); cancel(); }, { capture: true });",
      "window.addEventListener('keyup', (event) => setFine(event.shiftKey));",
      "element.addEventListener('keydown', (event) => close());",
    ]) {
      expect(
        await restrictions(
          `export function useProbe() { useEffect(() => { ${body} }, []); }`,
          'hooks/use-probe.ts',
        ),
        body,
      ).toHaveLength(0);
    }
  });

  test('a visible file input fails, a picker hidden behind its own button passes', async () => {
    // werk-flow/werkflow-planning#309: the browser writes „Choose File No file chosen“ in its own language.
    for (const source of [
      '<Input type="file" onChange={(event) => onFileChange(event.target.files?.[0] ?? null)} />',
      '<Input type="file" onChange={(event) => setFile(event.target.files?.[0] ?? null)} disabled={isPending} />',
      '<Input type="file" className="hidden" />',
      '<input type="file" />',
      '<input type="file" className="md:hidden" />',
      '<input type="file" aria-hidden="true" />',
      '<input type="file" className={cn("hidden", open && "block")} />',
      '<input type="file" hidden={false} />',
      '<input type="file" hidden={collapsed} />',
      '<input type="FILE" />',
      '<input type={`file`} />',
      '<input type="file" className="hidden md:block" />',
      '<input type="file" className="sr-only focus:not-sr-only" />',
      '<input type="file" className="hidden" style={{ display: "block" }} />',
      '<input type="file" className="hidden" {...props} />',
      '<input type="file" hidden {...{ hidden: false }} />',
    ]) {
      expect(
        (await restrictions(`export const Probe = () => ${source}`)).map(({ ruleId }) => ruleId),
        source,
      ).toEqual(['ui/no-raw-controls']);
    }
    for (const source of [
      '<input ref={inputRef} type="file" className="hidden" onChange={change} />',
      '<input type="file" tabIndex={-1} aria-hidden="true" className="sr-only" />',
      '<input type="file" hidden />',
      '<input type="file" className="hidden" {...{ webkitdirectory: \'\', directory: \'\' }} />',
      '<input type="file" hidden={true} />',
      '<input type={`file`} className={`sr-only`} />',
      '<FileInput buttonLabel="Datei auswählen" fileName={null} onSelect={choose} />',
    ]) {
      expect(await restrictions(`export const Probe = () => ${source}`), source).toHaveLength(0);
    }
    expect(
      await restrictions('export const Probe = () => <input type="file" />', 'components/ui/file-input.tsx'),
    ).toHaveLength(0);
  });

  test('an empty static input type counts as a raw text input', async () => {
    for (const source of ['<input type="" />', '<input type={""} />']) {
      expect(
        (await restrictions(`export const Probe = () => ${source}`)).map(({ ruleId }) => ruleId),
        source,
      ).toEqual(['ui/no-raw-controls']);
    }
  });

  test('rejects raw buttons, raw text inputs, unnamed icon buttons, a second h1 and dialog width classes', async () => {
    for (const source of [
      '<button onClick={close}>Schließen</button>',
      '<input value={query} onChange={change} />',
      '<input type="text" />',
      '<Button size="icon"><X /></Button>',
      '<h1>Dokumente</h1>',
      '<DialogContent className="sm:max-w-[425px]" />',
      '<DialogContent className="overflow-visible max-w-2xl" />',
    ]) {
      expect(await restrictions(`export const Probe = () => ${source}`), source).toHaveLength(1);
    }
    for (const source of [
      '<PlainButton onClick={close}>Schließen</PlainButton>',
      '<input type="hidden" name="id" value={id} />',
      '<Button size="icon" label="Schließen"><X /></Button>',
      '<DialogContent size="md" className="overflow-visible" />',
      '<DialogContent className="!max-w-none sm:!max-w-none" />',
    ]) {
      expect(await restrictions(`export const Probe = () => ${source}`), source).toHaveLength(0);
    }
    expect(
      await restrictions('export const Probe = () => <h1>Titel</h1>', 'components/shared/page-header.tsx'),
    ).toHaveLength(0);
  });

  test('rejects a block element inside a paragraph, also through conditions and maps', async () => {
    for (const source of [
      '<p>Lädt <Skeleton className="h-4 w-20" /></p>',
      '<p>{loading ? <div /> : text}</p>',
      '<p>{items.map((item) => <span key={item}><div /></span>)}</p>',
      '<p className="text-sm"><ErrorText>Fehler</ErrorText></p>',
      '<p><p>Innen</p></p>',
    ]) {
      expect(await restrictions(`export const Probe = () => ${source}`), source).toHaveLength(1);
    }
    for (const source of [
      '<p>Text <span className="font-medium">fett</span></p>',
      '<div><p>Absatz</p><Skeleton /></div>',
      '<p title={<div />}>Text</p>',
      '<div><p>Absatz</p><div><ul /></div></div>',
    ]) {
      expect(await restrictions(`export const Probe = () => ${source}`), source).toHaveLength(0);
    }
  });

  test('rejects a swallowed rejection in product code and keeps the handled shapes', async () => {
    for (const source of [
      'export const probe = () => { void load().catch(() => {}); };',
      'export const probe = () => { void load().catch(() => { return; }); };',
      'export const probe = () => load().catch(() => undefined);',
      'export const probe = async () => { await load().catch((error) => void 0); };',
      'export const probe = async () => { const result = await load().catch(() => ({})); return result; };',
      'export const probe = async () => { await load().catch(() => null); };',
      'export const probe = () => { void load().catch(() => null); };',
      'export const probe = () => load().catch(() => null);',
    ]) {
      expect(await restrictions(source, 'lib/swallow-probe.ts'), source).toHaveLength(1);
    }
    for (const source of [
      'export const probe = async () => { const result = await load().catch(() => null); return result?.success ?? false; };',
      'export const probe = () => { const pending = load().catch(() => null); return pending; };',
      'export const probe = () => load().catch((error) => { console.error(error); });',
      'export const probe = () => load().catch(() => ({ success: false }));',
      'export const probe = () => load().catch(report);',
    ]) {
      expect(await restrictions(source, 'lib/swallow-probe.ts'), source).toHaveLength(0);
    }
  });

  test('a dialog root that waits for a request takes pending instead of a hand-written guard', async () => {
    const ruleIds = async (source) =>
      (await restrictions(source))
        .map(({ ruleId }) => ruleId)
        .filter((id) => id === 'ui/dialog-pending-while-waiting');
    for (const source of [
      'export const Probe = () => <Dialog open onOpenChange={(open) => !open && !isSaving && onClose()}><DialogContent /></Dialog>;',
      'export function Probe() { function change(next) { if (!isPending) setOpen(next); } return <Dialog open={open} onOpenChange={change} />; }',
      'export const Probe = () => <AlertDialog open={open} onOpenChange={(open) => { if (!open && !isDissolving) close(); }} />;',
      'export const Probe = () => <Dialog open={open} onOpenChange={setOpen}><DialogFooter><Button type="submit" disabled={isSaving}>Speichern</Button></DialogFooter></Dialog>;',
      'export function Probe() { const busy = link.isPending || link.isSettling; return <Dialog open={open} onOpenChange={setOpen}><Button onClick={save} disabled={busy}>Speichern</Button></Dialog>; }',
      'export const Probe = () => <AlertDialog open={open} onOpenChange={setOpen}><AlertDialogAction onClick={async (event) => { event.preventDefault(); await remove(); }}>Löschen</AlertDialogAction></AlertDialog>;',
    ]) {
      expect(await ruleIds(source), source).toEqual(['ui/dialog-pending-while-waiting']);
    }
    for (const source of [
      'export const Probe = () => <Dialog open onOpenChange={(open) => !open && onClose()} pending={isSaving}><Button type="submit" disabled={isSaving}>Speichern</Button></Dialog>;',
      // A read that loads options does not block the close.
      'export const Probe = () => <Dialog open={open} onOpenChange={setOpen}><Button onClick={pick} disabled={isLoading || previewPending}>Übernehmen</Button></Dialog>;',
      // A handler passed in by the parent is not a guard this file can see.
      'export function Probe({ onOpenChange }) { return <Dialog open={open} onOpenChange={onOpenChange} />; }',
      // Writing a deferred choice is no read of a pending flag.
      'export const Probe = () => <AlertDialog open={open} onOpenChange={(open) => { if (!open) setPendingSaveConfirmation(null); }} />;',
      // An uncontrolled confirmation that closes at once; the trigger spins for the request.
      'export const Probe = () => <AlertDialog><AlertDialogTrigger asChild><Button disabled={isPending}>Löschen</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogAction onClick={remove}>Löschen</AlertDialogAction></AlertDialogContent></AlertDialog>;',
      // A nested dialog answers for its own controls.
      'export const Probe = () => <Dialog open={open} onOpenChange={setOpen}><Dialog open={inner} onOpenChange={setInner} pending={isSaving}><Button disabled={isSaving}>Speichern</Button></Dialog></Dialog>;',
    ]) {
      expect(await ruleIds(source), source).toEqual([]);
    }
  });

  test('a confirmation that starts work stays open on failure and shows it, or goes through ConfirmActionDialog', async () => {
    const messageIds = async (source) =>
      (await restrictions(source))
        .filter(({ ruleId }) => ruleId === 'ui/confirm-action-stays-open')
        .map(({ messageId }) => messageId);
    const dialog = (footer) =>
      `export function Probe({ onConfirm, cancel, target, pending, error, setStatusOnServer }) { const [, setTarget] = useState(null); const [open, setOpen] = useState(false); return <AlertDialog open={open} onOpenChange={setOpen} pending={pending}><AlertDialogContent>${footer}</AlertDialogContent></AlertDialog>; }`;
    // The flagged code of class (a) of werk-flow/werkflow-planning#432, reduced to its confirmation.
    const flagged = {
      // #194, the Berufsschule cancellation: the click closes the dialog before the request answers.
      schoolDay:
        '<AlertDialogFooter><AlertDialogCancel>Abbrechen</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => { if (target) void cancel(target); }}>Stornieren</AlertDialogAction></AlertDialogFooter>',
      // #75 and #77, the unsent-time deletion and unsent-work discard: open, but the footer shows no failure.
      unsentTime:
        '<ErrorText>{error}</ErrorText><AlertDialogFooter><AlertDialogCancel>Abbrechen</AlertDialogCancel><AlertDialogAction variant="destructive" pending={pending} onClick={(event) => { event.preventDefault(); void onConfirm().then(() => setOpen(false)); }}>Endgültig löschen</AlertDialogAction></AlertDialogFooter>',
      unsentWork:
        '<AlertDialogFooter><AlertDialogCancel>Abbrechen</AlertDialogCancel><AlertDialogAction variant="destructive" pending={pending} onClick={(event) => { event.preventDefault(); onConfirm(); }}>Endgültig verwerfen</AlertDialogAction></AlertDialogFooter>',
    };
    expect(await messageIds(dialog(flagged.schoolDay))).toEqual(['closes']);
    expect(await messageIds(dialog(flagged.unsentTime))).toEqual(['noError']);
    expect(await messageIds(dialog(flagged.unsentWork))).toEqual(['noError']);
    for (const footer of [
      // A handler the parent passed in cannot show that it keeps the dialog open.
      '<AlertDialogFooter error={error}><AlertDialogAction onClick={onConfirm}>Löschen</AlertDialogAction></AlertDialogFooter>',
      '<AlertDialogFooter error={error}><AlertDialogAction onClick={() => approveAll()}>Genehmigen</AlertDialogAction></AlertDialogFooter>',
      '<AlertDialogFooter error={error}><AlertDialogAction onClick={async () => { await remove(); }}>Löschen</AlertDialogAction></AlertDialogFooter>',
      // The primitive closes at the first await, so a preventDefault after it comes too late.
      '<AlertDialogFooter error={error}><AlertDialogAction pending={pending} onClick={async (event) => { await onConfirm(); event.preventDefault(); }}>Löschen</AlertDialogAction></AlertDialogFooter>',
      // A preventDefault in a nested function or a branch does not run on every click.
      '<AlertDialogFooter error={error}><AlertDialogAction pending={pending} onClick={(event) => { const keepOpen = () => event.preventDefault(); void onConfirm(); }}>Löschen</AlertDialogAction></AlertDialogFooter>',
      '<AlertDialogFooter error={error}><AlertDialogAction pending={pending} onClick={(event) => { if (target) event.preventDefault(); void onConfirm(); }}>Löschen</AlertDialogAction></AlertDialogFooter>',
      // A request whose name starts with `set` is no useState setter.
      '<AlertDialogFooter error={error}><AlertDialogAction onClick={() => setStatusOnServer(target)}>Speichern</AlertDialogAction></AlertDialogFooter>',
    ]) {
      expect(await messageIds(dialog(footer)), footer).toEqual(['closes']);
    }
    expect(
      await messageIds(
        dialog(
          '<AlertDialogFooter error={error}><AlertDialogAction onClick={(event) => { event.preventDefault(); void onConfirm(); }}>Löschen</AlertDialogAction></AlertDialogFooter>',
        ),
      ),
    ).toEqual(['noPending']);
    // The landed fixes of #194, #75 and #77, and a click that only closes.
    for (const footer of [
      '<AlertDialogFooter error={error}><AlertDialogCancel>Abbrechen</AlertDialogCancel><AlertDialogAction variant="destructive" pending={pending} onClick={(event) => { event.preventDefault(); if (target) void cancel(target); }}>Stornieren</AlertDialogAction></AlertDialogFooter>',
      '<AlertDialogFooter error={error}><AlertDialogCancel>Abbrechen</AlertDialogCancel><AlertDialogAction variant="destructive" pending={pending} onClick={(event) => { event.preventDefault(); void onConfirm().then((deleted) => deleted && setOpen(false)); }}>Endgültig löschen</AlertDialogAction></AlertDialogFooter>',
      '<AlertDialogFooter error={error}><AlertDialogCancel>Abbrechen</AlertDialogCancel><AlertDialogAction variant="destructive" pending={pending} onClick={(event) => { event.preventDefault(); onConfirm(); }}>Endgültig verwerfen</AlertDialogAction></AlertDialogFooter>',
      '<AlertDialogFooter><AlertDialogAction onClick={() => { setTarget(null); setOpen(false); }}>Schließen</AlertDialogAction></AlertDialogFooter>',
      '<AlertDialogFooter><AlertDialogAction asChild><Link href="/login">Zur Anmeldung</Link></AlertDialogAction></AlertDialogFooter>',
    ]) {
      expect(await messageIds(dialog(footer)), footer).toEqual([]);
    }
  });

  test('a confirm that answers success before its work answers is reported; the explicit closesAtOnce is not', async () => {
    const messageIds = async (source) =>
      (await restrictions(source))
        .filter(({ ruleId }) => ruleId === 'ui/confirm-action-stays-open')
        .map(({ messageId }) => messageId);
    // The Verlauf withdrawal and the document trash before closesAtOnce: indistinguishable from the bug.
    expect(
      await messageIds(
        'export function Probe({ withdraw, entry }) { return <ConfirmActionDialog title="Nachtrag zurückziehen?" description="" confirmLabel="Zurückziehen" onConfirm={() => { withdraw(entry); return Promise.resolve(null); }} />; }',
      ),
    ).toEqual(['answersAtOnce']);
    expect(
      await messageIds(
        'export function probe(trash, document) { return { title: "Datei löschen?", onConfirm: () => { void trash([document]); return Promise.resolve(null); } }; }',
      ),
    ).toEqual(['answersAtOnce']);
    for (const source of [
      'export function Probe({ withdraw, entry }) { return <ConfirmActionDialog title="Nachtrag zurückziehen?" description="" confirmLabel="Zurückziehen" closesAtOnce onConfirm={() => withdraw(entry)} />; }',
      'export function probe(trash, document) { return { title: "Datei löschen?", closesAtOnce: true, onConfirm: () => { void trash([document]); } }; }',
      // A confirm with nothing to do, and one that answers its request's outcome.
      'export function Probe({ approve, confirmed }) { return <ConfirmActionDialog title="Genehmigen?" description="" confirmLabel="Genehmigen" onConfirm={() => (confirmed ? approve(confirmed) : Promise.resolve(null))} />; }',
      'export function probe(remove) { return { onConfirm: async () => { const result = await remove(); return result.success ? null : result.error; } }; }',
    ]) {
      expect(await messageIds(source), source).toEqual([]);
    }
  });

  test('an effect that only copies props or state into state is reported', async () => {
    const ruleIds = async (source) =>
      (await restrictions(source, 'hooks/use-probe.ts'))
        .map(({ ruleId }) => ruleId)
        .filter((id) => id === 'ui/no-derived-state-effect');
    const hook = (body) =>
      `import { useEffect, useRef, useState } from 'react'; export function useProbe(job, open) { const [live, setLive] = useState(job); const [draft, setDraft] = useState(''); const ref = useRef(null); ${body} return [live, draft, ref]; }`;
    for (const body of [
      'useEffect(() => { setLive(job); }, [job]);',
      'useEffect(() => setLive(job), [job]);',
      'useEffect(() => { setLive(job); setDraft(job.title ?? ""); }, [job]);',
      'useEffect(() => { if (!open) return; setDraft(job.title); }, [open, job.title]);',
      'useEffect(() => { if (open) { setDraft(""); setLive(job); } }, [open, job]);',
      'useEffect(() => { setLive((current) => ({ ...current, ...job })); }, [job]);',
    ]) {
      expect(await ruleIds(hook(body)), body).toEqual(['ui/no-derived-state-effect']);
    }
    for (const body of [
      // A constant reset is react-hooks/set-state-in-effect's to report.
      'useEffect(() => { setDraft(""); }, [open]);',
      // A ref read, an external read and async work are what an effect is for.
      'useEffect(() => { setDraft(ref.current); }, [open]);',
      'useEffect(() => { setDraft(window.localStorage.getItem("draft") ?? ""); }, []);',
      'useEffect(() => { void load(job.id).then(setLive); }, [job.id]);',
      'useEffect(() => { const timer = setTimeout(() => setDraft(job.title), 10); return () => clearTimeout(timer); }, [job]);',
      'useEffect(() => { setLive(job); track(job.id); }, [job]);',
      // Adoption during render is the fix.
      'const [adopted, setAdopted] = useState(job); if (job !== adopted) { setAdopted(job); setLive(job); }',
    ]) {
      expect(await ruleIds(hook(body)), body).toEqual([]);
    }
  });

  test('the closed loopholes of no-derived-state-effect: mirror refs, updaters, local declarations and clock seeds', async () => {
    const reports = async (source) =>
      (await restrictions(source, 'hooks/use-probe.ts'))
        .filter(({ ruleId }) => ruleId === 'ui/no-derived-state-effect')
        .map(({ message }) => (message.includes('from the clock') ? 'clockSeed' : 'derived'));
    const hook = (body) =>
      `import { useEffect, useRef, useState } from 'react'; import { expire, compute } from '@/lib/probe'; export function useProbe(items, getId, open, startedAt) { const [overlay, setOverlay] = useState(new Map()); const [now, setNow] = useState(0); const getIdRef = useRef(getId); const nodeRef = useRef(null); ${body} return [overlay, now, nodeRef]; }`;
    const planted = {
      // The useOptimisticList expiry: a latest-callback ref feeding a pure updater.
      mirrorRef:
        'useEffect(() => { getIdRef.current = getId; }); useEffect(() => { setOverlay((current) => expire(current, items, getIdRef.current)); }, [items]);',
      updater: 'useEffect(() => { setOverlay((current) => new Map(current).set("k", items[0])); }, [items]);',
      localDeclaration:
        'useEffect(() => { const next = compute(items); const { size } = next; if (size === 0) return; setOverlay(next); }, [items]);',
      clockSeed: 'useEffect(() => { setNow(Date.now()); }, []);',
      clockFromRender:
        'useEffect(() => { setNow(new Date().getTime() - new Date(startedAt).getTime()); }, [startedAt]);',
    };
    const expected = {
      mirrorRef: 'derived',
      updater: 'derived',
      localDeclaration: 'derived',
      clockSeed: 'clockSeed',
      clockFromRender: 'clockSeed',
    };
    for (const [name, body] of Object.entries(planted)) {
      expect(await reports(hook(body)), name).toEqual([expected[name]]);
    }
    for (const body of [
      // A ref that holds external state: a DOM node, or a value an event wrote.
      'useEffect(() => { setNow(nodeRef.current.offsetHeight); }, [open]);',
      'useEffect(() => { getIdRef.current = (item) => item.key; }); useEffect(() => { setOverlay((current) => expire(current, items, getIdRef.current)); }, [items]);',
      'useEffect(() => { setOverlay((current) => expire(current, items, getIdRef.current)); }, [items]); useEffect(() => { track(getIdRef); }, []);',
      // An updater that reaches outside render values.
      'useEffect(() => { setOverlay((current) => new Map(current).set("k", window.localStorage.getItem("k"))); }, [items]);',
      'useEffect(() => { setOverlay((current) => new Probe(current)); }, [items]);',
      // A local declaration that reads external state or starts work.
      'useEffect(() => { const timer = setTimeout(() => setNow(Date.now()), 10); return () => clearTimeout(timer); }, [open]);',
      'useEffect(() => { const stored = window.sessionStorage.getItem("now"); setNow(Number(stored)); }, []);',
      // A timer that sets the clock from its callback is external synchronisation.
      'useEffect(() => { const tick = () => setNow(Date.now()); tick(); const handle = window.setTimeout(tick, 1000); return () => window.clearTimeout(handle); }, []);',
      // The fix: seed in render.
      'const [seeded] = useState(() => Date.now());',
    ]) {
      expect(await reports(hook(body)), body).toEqual([]);
    }
  });

  test('a no-derived-state-effect exception holds its effect and is reported once stale', async () => {
    const excepted = 'components/kalender/use-entry-details-draft.ts';
    const derivedReports = async (source) =>
      (await restrictions(source, excepted)).filter(({ ruleId }) => ruleId === 'ui/no-derived-state-effect');
    expect(await derivedReports(readFileSync(excepted, 'utf8'))).toEqual([]);
    const stale = await derivedReports(
      "'use client';\nexport function useEntryDetailsDraft() { return null; }\n",
    );
    expect(stale.map(({ message }) => message.includes('no longer matches'))).toEqual([true]);
  });

  test('no TypeScript file starts with a hashbang, which makes lint hold the whole program twice', async () => {
    const hashbangs = async (source, filePath) => {
      const [result] = await eslint.lintText(source, { filePath });
      return result.messages.filter(({ ruleId }) => ruleId === 'quality/no-typescript-hashbang');
    };
    const planted = '#!/usr/bin/env bun\nexport const probe = 1;\n';
    for (const filePath of ['scripts/probe.ts', 'lib/probe.test.ts', '.claude/hooks/probe.ts'])
      expect(await hashbangs(planted, filePath), filePath).toHaveLength(1);
    expect(await hashbangs('// #!/usr/bin/env bun\nexport const probe = 1;\n', 'scripts/probe.ts')).toEqual(
      [],
    );
  });

  test('a catch surfaces its failure or names its best effort', async () => {
    const silentCatches = async (body, filePath = 'lib/probe.ts') => {
      const [result] = await eslint.lintText(
        `import { logError } from '@/lib/logging';\nexport async function probe(work: () => Promise<number>) { ${body} }\n`,
        { filePath },
      );
      return result.messages.filter(({ ruleId }) => ruleId === 'quality/no-silent-catch');
    };
    // The planted violation: the clock-out failure of the old sign-out vanished in the log.
    const planted = await silentCatches(
      "try { await work(); } catch (error) { logError('auth.sign_out.clock_out_failed', error); }",
    );
    expect(planted).toHaveLength(1);
    expect(planted[0]?.line).toBe(2);
    for (const filePath of [
      'components/probe.tsx',
      'hooks/use-probe.ts',
      'app/api/probe/route.ts',
      'proxy.ts',
    ]) {
      expect(await silentCatches('try { await work(); } catch {}', filePath), filePath).toHaveLength(1);
    }
    for (const body of [
      'try { await work(); } catch {}',
      'try { await work(); } catch { return; }',
      'try { return await work(); } catch { return undefined; }',
      'try { await work(); } catch { return []; }',
      'try { await work(); } catch { return {}; }',
      "try { await work(); } catch (error) { logError('x', error); return; }",
      '// best-effort: a comment outside the block does not count\ntry { await work(); } catch {}',
      'try { await work(); } catch {\n// best-effort:\n}',
    ]) {
      expect(await silentCatches(body), body).toHaveLength(1);
    }
    for (const body of [
      "try { await work(); } catch (error) {\n// best-effort: the main outcome already succeeded.\nlogError('x', error); }",
      'try { return await work(); } catch { return null; }',
      'try { await work(); } catch (error) { throw new Error("refused", { cause: error }); }',
      "try { await work(); } catch { return { success: false, error: 'unexpected_error' }; }",
      "try { await work(); } catch (error) { logError('x', error); setError('failed'); }",
    ]) {
      expect(await silentCatches(body), body).toEqual([]);
    }
    expect(await silentCatches('try { await work(); } catch {}', 'lib/probe.test.ts')).toEqual([]);
  });

  test('an AlertDialog footer holds only its cancel and action, and the confirmation holds no form', async () => {
    const footerRule = async (source) =>
      (await restrictions(source)).filter(({ ruleId }) => ruleId === 'ui/alert-dialog-footer-actions');
    for (const source of [
      'export const P = () => <AlertDialogFooter><Button onClick={go}>Löschen</Button></AlertDialogFooter>',
      'export const P = () => <AlertDialogFooter>{open && <PlainButton onClick={go}>X</PlainButton>}</AlertDialogFooter>',
      'export const P = () => <AlertDialogContent><form onSubmit={go}><AlertDialogAction>Löschen</AlertDialogAction></form></AlertDialogContent>',
    ]) {
      expect(await footerRule(source), source).toHaveLength(1);
    }
    for (const source of [
      'export const P = () => <AlertDialogFooter><AlertDialogCancel>Abbrechen</AlertDialogCancel><AlertDialogAction asChild><Button>Löschen</Button></AlertDialogAction></AlertDialogFooter>',
      'export const P = () => <DialogContent><form onSubmit={go}><DialogFooter><Button type="submit">Speichern</Button></DialogFooter></form></DialogContent>',
    ]) {
      expect(await footerRule(source), source).toHaveLength(0);
    }
  });

  test('a Radix primitive is imported only by its registry wrapper under components/ui', async () => {
    const importsOf = async (source, filePath) => {
      const [result] = await eslint.lintText(source, { filePath });
      return result.messages.filter(({ ruleId }) => ruleId === 'no-restricted-imports');
    };
    const dialog =
      "import * as DialogPrimitive from '@radix-ui/react-dialog'; export const Probe = DialogPrimitive.Root;";
    for (const filePath of [
      'components/kunden/probe.tsx',
      'app/(app)/kunden/probe.tsx',
      'lib/jobs/probe.ts',
    ]) {
      expect(await importsOf(dialog, filePath), filePath).toHaveLength(1);
    }
    expect(
      await importsOf(
        "import { Dialog } from 'radix-ui'; export const Probe = Dialog;",
        'components/kunden/probe.tsx',
      ),
    ).toHaveLength(1);
    expect(await importsOf(dialog, 'components/ui/probe.tsx')).toHaveLength(0);
    // The registry keeps the other import bans.
    expect(
      await importsOf(
        "import { toast } from 'sonner'; export const Probe = toast;",
        'components/ui/probe.tsx',
      ),
    ).toHaveLength(1);
  });

  test('registered controls and named transition owner remain usable', async () => {
    expect(
      await restrictions('export const Probe = () => <Field label="Name"><Input /></Field>'),
    ).toHaveLength(0);
    expect(
      await restrictions(
        'import {useTransition} from "react"; export function Probe(){return useTransition();}',
        'components/ui/refresh-button.tsx',
      ),
    ).toHaveLength(0);
  });

  test("jsx-a11y's recommended set runs as errors in product code and the registry", async () => {
    const accessibility = async (source, filePath) => {
      const [result] = await eslint.lintText(source, { filePath });
      return result.messages.filter(({ ruleId }) => ruleId?.startsWith('jsx-a11y/'));
    };
    for (const filePath of ['components/kunden/probe.tsx', 'components/ui/probe.tsx', 'app/probe/page.tsx']) {
      const clickOnly = await accessibility(
        'export const Probe = ({ f }) => <div onClick={f}>x</div>;',
        filePath,
      );
      expect(
        clickOnly.map(({ ruleId, severity }) => [ruleId, severity]),
        filePath,
      ).toContainEqual(['jsx-a11y/click-events-have-key-events', 2]);
      expect(
        (await accessibility('export const Probe = () => <Input autoFocus />;', filePath)).map(
          ({ ruleId }) => ruleId,
        ),
        filePath,
      ).toEqual(['jsx-a11y/no-autofocus']);
    }
    // `Checkbox` is a registered control, so a wrapping label is associated.
    expect(
      await accessibility(
        'export const Probe = () => <label><Checkbox />Text</label>;',
        'components/kunden/probe.tsx',
      ),
    ).toHaveLength(0);
    expect(
      await accessibility('export const Probe = () => <label>Text</label>;', 'components/kunden/probe.tsx'),
    ).toHaveLength(1);
    // Every rule of the recommended set is in force as an error, none was switched off.
    const config = await eslint.calculateConfigForFile('components/kunden/probe.tsx');
    const { flatConfigs } = (await import('eslint-plugin-jsx-a11y')).default;
    for (const [rule, setting] of Object.entries(flatConfigs.recommended.rules)) {
      const severity = Array.isArray(setting) ? setting[0] : setting;
      const effective = config.rules[rule];
      expect(Array.isArray(effective) ? effective[0] : effective, rule).toBe(severity === 'off' ? 0 : 2);
    }
  });

  test('an onOpenAutoFocus handler that only prevents the default is rejected', async () => {
    for (const handler of [
      '(e) => e.preventDefault()',
      '(event) => { event.preventDefault(); }',
      'function (event) { event.preventDefault(); }',
    ]) {
      expect(
        await restrictions(`export const Probe = () => <DialogContent onOpenAutoFocus={${handler}} />;`),
        handler,
      ).toHaveLength(1);
    }
    expect(
      await restrictions(
        'export const Probe = ({ field }) => <DialogContent onOpenAutoFocus={(event) => { event.preventDefault(); field.current?.focus(); }} />;',
      ),
    ).toHaveLength(0);
    expect(
      await restrictions('export const Probe = () => <DialogContent initialFocus="dialog" />;'),
    ).toHaveLength(0);
  });

  test('a link inside running text is a TextLink, a standalone link stays free', async () => {
    const textLinks = async (source) =>
      (await restrictions(source, 'components/kunden/probe.tsx')).filter(({ message }) =>
        message.startsWith('A link inside running text'),
      );
    for (const source of [
      'export const P = () => <p>Noch keine Vorlage. <Link href="/x">Verwalten</Link></p>;',
      'export const P = () => <>Entstanden aus{" "}<a href="/x">Anfrage</a></>;',
    ]) {
      expect(await textLinks(source), source).toHaveLength(1);
    }
    for (const source of [
      'export const P = () => <p>Noch keine Vorlage. <TextLink href="/x">Verwalten</TextLink></p>;',
      'export const P = () => <div>{" "}<Link href="/x">Öffnen</Link></div>;',
      'export const P = () => <Button asChild><Link href="/x">Öffnen</Link></Button>;',
    ]) {
      expect(await textLinks(source), source).toHaveLength(0);
    }
  });

  test('a date or time label and the Berlin zone have one home each', async () => {
    const dateTime = async (source, filePath) =>
      (await restrictions(source, filePath)).filter(
        ({ message }) =>
          message.startsWith('Format a date or time with formatBerlin') ||
          message.startsWith('The zone has one home'),
      );
    for (const filePath of ['components/kunden/probe.ts', 'lib/kunden/probe.ts', 'app/probe/page.tsx']) {
      for (const source of [
        'export const p = (d: Date) => d.toLocaleDateString("de-DE");',
        'export const p = (d: Date) => d.toLocaleTimeString("de-DE", { hour: "2-digit" });',
        'export const p = (d: Date) => d.toLocaleString("de-DE", { weekday: "short", hour: "2-digit" });',
        'export const p = (d: Date) => new Intl.DateTimeFormat("de-DE").format(d);',
        'export const p = (d: Date) => Intl.DateTimeFormat("de-DE", { dateStyle: "long" }).format(d);',
        'export const zone = "Europe/Berlin";',
        'export const series = { timezone: "Europe/Berlin" };',
      ]) {
        expect(await dateTime(source, filePath), `${filePath}: ${source}`).toHaveLength(1);
      }
      for (const source of [
        'export const p = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });',
        'export const p = (d: Date) => formatBerlin(d, "weekdayDate");',
        'export type Series = { timezone: "Europe/Berlin" };',
        'export const zone = BERLIN_TIME_ZONE;',
      ]) {
        expect(await dateTime(source, filePath), `${filePath}: ${source}`).toHaveLength(0);
      }
    }
    for (const home of ['packages/copy/src/berlin-labels.ts', 'packages/domain/src/berlin.ts']) {
      expect(
        await dateTime(
          'const zone = "Europe/Berlin"; export const f = new Intl.DateTimeFormat("de-DE", { timeZone: zone });',
          home,
        ),
        home,
      ).toHaveLength(0);
    }
  });
});

// Rule test: focus appearance belongs to registry primitives.
test('pointer focus rings are refused outside the registry', async () => {
  const focusMessages = async (source, file) =>
    (await restrictions(source, file)).filter(({ ruleId }) => ruleId === 'ui/no-pointer-focus-ring');
  for (const classes of [
    'focus:ring-2',
    'md:focus:ring-primary/30',
    'focus:outline-none',
    'focus-within:ring-2',
    'has-focus:ring-2',
    'has-focus-within:outline-none',
    '[&:focus]:ring-2',
    '[&:focus-within]:ring-2',
    'has-[:focus]:ring-primary/30',
    'group-focus/card:ring-2',
    'peer-focus:outline-none',
    'focus:border-primary',
    'dark:focus:border-ring',
  ]) {
    expect(await focusMessages(`<div className="${classes}" />`), classes).toHaveLength(1);
    expect(
      await focusMessages(`<div className={cn("base", active && "${classes}")} />`),
      classes,
    ).toHaveLength(1);
    expect(await focusMessages(`<div className="${classes}" />`, 'components/ui/probe.tsx')).toHaveLength(0);
  }
  expect(
    await focusMessages(
      '<div className="focus-visible:ring-2 focus-visible:outline-none has-focus-visible:ring-2 [&:focus-visible]:ring-2 border-primary" />',
    ),
  ).toHaveLength(0);
});

// Rule test: conditional and object-valued class compositions keep the focus guard.
test('pointer focus lint inspects nested class expressions', async () => {
  for (const source of [
    '<div className={active ? "focus:ring-2" : ""} />',
    '<div className={cn({ "focus-within:ring-2": active })} />',
    '<div className={`base ${active ? "focus:outline-none" : ""}`} />',
  ]) {
    expect(
      (await restrictions(source)).filter(({ ruleId }) => ruleId === 'ui/no-pointer-focus-ring'),
    ).toHaveLength(1);
  }
});

// Rule test: named focus strings and the page frame are not exemptions.
test('pointer focus lint covers named constants, companion modules and the page frame', async () => {
  for (const [source, file] of [
    [
      'const classes = "focus:ring-2"; export const P = () => <div className={classes} />',
      'components/focus-probe.tsx',
    ],
    ['export const classes = "focus:ring-2"', 'components/focus-classes.ts'],
    ['export const classes = `md:focus-within:ring-2`', 'hooks/focus-classes.ts'],
    ['export const classes = `base\\nfocus:ring-2`', 'components/focus-classes.ts'],
    ['export const P = () => <div className="focus:outline-none" />', 'components/shared/page-shell.tsx'],
  ]) {
    expect(
      (await restrictions(source, file)).filter(({ ruleId }) => ruleId === 'ui/no-pointer-focus-ring'),
    ).toHaveLength(1);
  }
});
