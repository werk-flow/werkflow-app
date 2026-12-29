import { join } from 'node:path';

// The shared Start fixture always has a full preview. Supply the route result
// independently of the held week, using the same calendar service doubles.
const bundle = await Bun.build({
  entrypoints: [join(import.meta.dir, 'calendar-undated-boundaries.tsx')],
  target: 'browser',
  format: 'iife',
  define: { 'process.env': '{}', 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'calendar-reads',
      setup(builder) {
        function redirect(filter: RegExp, file: string) {
          builder.onResolve({ filter }, () => ({ path: join(import.meta.dir, file) }));
        }
        redirect(/^next\/navigation$/, 'list-navigation-service-boundaries.ts');
        redirect(
          /^@\/(components\/organization\/organization-context|lib\/data\/background-read-client)$/,
          'calendar-undated-service-boundaries.ts',
        );
        redirect(
          /^(@\/(lib\/(calendar\/(client|preferences-actions)|supabase\/client)|components\/(user\/user-profile-context|manual-entry-dialog))|\.\/calendar-(dialogs|entry-dialog))$/,
          'calendar-service-boundaries.tsx',
        );
        redirect(
          /^@\/lib\/(jobs|parking|planning|work-lifecycle|time-corrections)\/actions$/,
          'calendar-views-service-boundaries.tsx',
        );
        builder.onResolve({ filter: /^@\/lib\/dispatch\/actions$/ }, ({ importer }) =>
          importer.endsWith('use-dispatch-panel-batch.ts')
            ? { path: join(import.meta.dir, 'calendar-views-service-boundaries.tsx') }
            : undefined,
        );
        redirect(/^@\/lib\/(dispatch|commitments)\/actions$/, 'calendar-dialog-service-boundaries.ts');
      },
    },
  ],
});
if (!bundle.success || !bundle.outputs[0]) throw new AggregateError(bundle.logs);
await Bun.write(Bun.stdout, bundle.outputs[0]);
