import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { transformAsync } from '@babel/core';
import { compile } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';
import { z } from 'zod';
import { REACT_COMPILER_OPTIONS } from '@/lib/react-compiler';
import { CONTRACT_BUNDLE_MINIFY } from '@/lib/testing/contract-bundle-minify';
import { calculateCandidateFingerprint } from '@/lib/testing/evidence/candidate-identity';
import { withWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { runWithLogCleanup } from '@/lib/testing/runner/command-log';
import { selectsSpec, startVisualBrowser, warmWebkit } from '@/lib/testing/runner/visual-browser';
import { readUiContractReport } from './report';
import { CONTRACT_SUPABASE_PUBLISHABLE_KEY, CONTRACT_SUPABASE_URL } from './supabase-contract-env';

const repository = resolve(import.meta.dir, '../..');
await withWorkspaceTestLock({ operation: 'UI component contracts', repositoryRoot: repository }, async () => {
  const startedAt = new Date().toISOString();
  const runId = `${startedAt.replaceAll(':', '-').replaceAll('.', '-')}-${randomUUID().slice(0, 8)}`;
  const runDirectory = join(repository, '.agent-logs/ui-contracts', runId);
  await mkdir(runDirectory, { recursive: true });
  const candidateFingerprint = calculateCandidateFingerprint(repository);
  const manifestPath = join(runDirectory, 'manifest.json');
  const logPath = join(runDirectory, 'runner.log');
  const manifest = {
    version: 1,
    runId,
    startedAt,
    candidateFingerprint,
    arguments: process.argv.slice(2),
    kind: 'isolated-component-contracts',
    logPath,
  };
  let bundleSha256: string | undefined;
  let childExitCode: number | null = null;
  await writeFile(manifestPath, JSON.stringify({ ...manifest, status: 'running' }, null, 2));
  // markers.spec.ts also renders in WebKit, which only the pinned image holds.
  const needsWebkit =
    !process.argv.includes('--list') &&
    selectsSpec(process.argv.slice(2), join(import.meta.dir, 'markers.spec.ts'));
  let webkit: Awaited<ReturnType<typeof startVisualBrowser>> | undefined;
  const directory = await mkdtemp(join(tmpdir(), 'werkflow-ui-contracts-'));
  try {
    const build = await Bun.build({
      entrypoints: [join(import.meta.dir, 'fixture.tsx'), join(import.meta.dir, 'next-queue.tsx')],
      outdir: directory,
      target: 'browser',
      format: 'iife',
      minify: CONTRACT_BUNDLE_MINIFY,
      define: {
        'process.env.NODE_ENV': JSON.stringify('production'),
        'process.env.NEXT_PUBLIC_SUPABASE_URL': JSON.stringify(CONTRACT_SUPABASE_URL),
        'process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(CONTRACT_SUPABASE_PUBLISHABLE_KEY),
        'process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA': JSON.stringify('contract-build'),
      },
      plugins: [
        {
          name: 'isolated-service-boundaries',
          setup(builder) {
            builder.onResolve({ filter: /^@\/lib\/incoming-invoices\/(review|decision)-actions$/ }, () => ({
              path: join(import.meta.dir, 'incoming-record-boundaries.tsx'),
            }));
            // Next aliases its Flight client to the Turbopack build.
            builder.onResolve({ filter: /^react-server-dom-webpack\/client$/ }, () => ({
              path: Bun.resolveSync(
                'next/dist/compiled/react-server-dom-turbopack/client.browser',
                import.meta.dir,
              ),
            }));
            builder.onResolve(
              {
                filter:
                  /^(?:@\/lib\/(?:work-templates\/actions|data\/background-read-client)|\.\/work-template-editor-dialog)$/,
              },
              (args) => {
                if (args.importer.endsWith('work-templates-content.tsx'))
                  return { path: join(import.meta.dir, 'work-templates-boundaries.tsx') };
              },
            );
            builder.onResolve(
              {
                filter:
                  /^@\/(components\/organization\/organization-context|lib\/documents\/actions|lib\/data\/background-read-client)$/,
              },
              (args) => {
                if (args.importer.endsWith('/incoming/original.tsx'))
                  return { path: join(import.meta.dir, 'incoming-record-boundaries.tsx') };
                if (args.importer.endsWith('document-viewer-dialog.tsx'))
                  return { path: join(import.meta.dir, 'document-viewer-boundaries.tsx') };
              },
            );
            builder.onResolve(
              {
                filter:
                  /^(?:@\/components\/user\/user-profile-context|@\/hooks\/use-sign-out|next\/navigation)$/,
              },
              (args) => {
                if (args.importer.endsWith('sidebar-profile-card.tsx'))
                  return { path: join(import.meta.dir, 'focus-service-boundaries.ts') };
              },
            );
            // The auth URL contracts drive the real browser client against routed Auth requests.
            builder.onResolve({ filter: /^@\/lib\/supabase\/client$/ }, (args) => {
              if (
                args.importer.endsWith('auth-url-boundaries.tsx') ||
                args.importer.endsWith('reset-password-form.tsx') ||
                args.importer.endsWith('otp-form.tsx')
              )
                return { path: join(repository, 'lib/supabase/client.ts') };
            });
            builder.onResolve(
              { filter: /^@\/lib\/(auth\/actions|supabase\/(transient-client|client))$/ },
              (args) => {
                if (args.importer.endsWith('use-password-change-flow.ts'))
                  return { path: join(import.meta.dir, 'password-change-service-boundaries.ts') };
              },
            );
            builder.onResolve({ filter: /^@\/lib\/settings\/email-change-actions$/ }, (args) => {
              if (/[/\\]components[/\\]settings[/\\]/.test(args.importer))
                return { path: join(import.meta.dir, 'email-change-service-boundaries.ts') };
            });
            builder.onResolve({ filter: /^@\/lib\/billing-parties\/actions$/ }, () => ({
              path: join(import.meta.dir, 'billing-parties-service-boundaries.ts'),
            }));
            builder.onResolve(
              {
                filter:
                  /^(?:@\/lib\/offers\/(?:send-|decision-)?actions|@\/lib\/orders\/actions|@\/lib\/invoices\/line-source-actions|@\/lib\/price-catalog\/(?:package|text-block)-actions|next\/navigation)$/,
              },
              (args) => {
                if (
                  args.path === '@/lib/offers/actions' ||
                  args.path === '@/lib/price-catalog/package-actions' ||
                  args.path === '@/lib/price-catalog/text-block-actions' ||
                  args.path === '@/lib/offers/decision-actions' ||
                  (args.path === '@/lib/orders/actions' &&
                    args.importer.endsWith('offer-conversion-dialog.tsx')) ||
                  args.importer.endsWith('create-offer-dialog.tsx') ||
                  args.importer.endsWith('offer-article-picker.tsx') ||
                  args.importer.endsWith('offer-sending.tsx')
                )
                  return { path: join(import.meta.dir, 'offers-service-boundaries.ts') };
              },
            );
            // The report dialog's contract runs the real launcher, dialog and upload
            // client against stub actions, router, organization and redraw.
            builder.onResolve(
              {
                filter:
                  /^(?:@\/lib\/problem-reports\/(?:actions|file-actions|screenshot\/(?:redraw-screenshot|load-ui-string-catalog))|@\/components\/organization\/organization-context|next\/(?:navigation|link))$/,
              },
              (args) => {
                const reportModule =
                  args.importer.includes('/components/problem-reports/') ||
                  args.importer.endsWith('lib/problem-reports/upload-client.ts');
                if (reportModule) return { path: join(import.meta.dir, 'problem-report-boundaries.tsx') };
              },
            );
            // Support's report page triages and opens originals through its contract's stand-ins.
            builder.onResolve({ filter: /^@\/lib\/problem-reports\/support-actions$/ }, () => ({
              path: join(import.meta.dir, 'support-triage-boundaries.tsx'),
            }));
            builder.onResolve({ filter: /^@\/lib\/clients\/(site-role-)?actions$/ }, () => ({
              path: join(import.meta.dir, 'customer-service-boundaries.ts'),
            }));
            builder.onResolve({ filter: /^@\/lib\/customer-relationships\/actions$/ }, (args) => {
              if (
                /(?:use-customer-timeline|use-follow-up-editor)\.ts$/.test(args.importer) ||
                /(?:communication-preferences-section|use-communication-contact-guard)\.tsx$/.test(
                  args.importer,
                )
              )
                return { path: join(import.meta.dir, 'customer-service-boundaries.ts') };
            });
            // No write or office-only dialog should run on the assigned list.
            builder.onResolve(
              {
                filter:
                  /^(@\/lib\/(jobs|projects)\/actions|@\/components\/auftraege\/shared\/work-billing-parties-download)$/,
              },
              (args) => {
                if (/(?:use-auftraege-(?:row|create)-actions|auftraege-content)\.tsx?$/.test(args.importer))
                  return { path: join(import.meta.dir, 'worker-job-list-boundaries.ts') };
              },
            );
            builder.onResolve({ filter: /^next\/navigation$/ }, (args) => {
              if (args.importer.endsWith('unified-auftraege-desktop-rows.tsx'))
                return { path: join(import.meta.dir, 'list-navigation-service-boundaries.ts') };
            });
            // The work list's project menu and create form write through these; no contract answers them.
            builder.onResolve({ filter: /^@\/lib\/(jobs|projects)\/actions$/ }, (args) => {
              if (
                /(?:project-actions-menu|create-project-(?:form-content|submission))\.tsx?$/.test(
                  args.importer,
                )
              )
                return { path: join(import.meta.dir, 'customer-service-boundaries.ts') };
            });
            // The contact guard's tel: and mailto: links are recorded, not opened.
            builder.onResolve({ filter: /^@\/lib\/navigation\/document-load$/ }, (args) => {
              if (args.importer.endsWith('use-communication-contact-guard.tsx'))
                return { path: join(import.meta.dir, 'customer-service-boundaries.ts') };
            });
            builder.onResolve({ filter: /^next\/navigation$/ }, (args) => {
              if (
                args.importer.endsWith('create-client-dialog.tsx') ||
                args.importer.endsWith('edit-client-dialog.tsx')
              )
                return { path: join(import.meta.dir, 'customer-service-boundaries.ts') };
            });
            // The capture dialog saves and navigates through the request contract's stand-ins.
            builder.onResolve({ filter: /^(@\/lib\/requests\/actions|next\/navigation)$/ }, (args) => {
              if (args.importer.endsWith('use-create-request-form.ts'))
                return { path: join(import.meta.dir, 'request-capture-boundaries.tsx') };
            });
            // The attach dialog writes and navigates through the attach contract's stand-ins.
            builder.onResolve({ filter: /^(@\/lib\/requests\/attach-actions|next\/navigation)$/ }, (args) => {
              if (args.importer.endsWith('attach-request-dialog.tsx'))
                return { path: join(import.meta.dir, 'request-attach-boundaries.tsx') };
            });
            // The request page's own changes and its dialogs' writes wait at the write gate; its documents and
            // realtime are outside the contract.
            builder.onResolve(
              {
                filter:
                  /^(?:@\/lib\/(?:requests\/(?:offer-conversion-)?|service-cases\/)actions|next\/navigation|@\/hooks\/use-realtime-router-refresh|@\/components\/dokumente\/contextual-documents-section)$/,
              },
              (args) => {
                if (
                  /\/components\/anfragen\/(?:use-request-detail-actions|use-(?:edit|convert)-request-form|(?:close|convert)-request(?:-to-service)?-dialog|request-detail-content|request-documents)\.tsx?$/.test(
                    args.importer,
                  )
                )
                  return { path: join(import.meta.dir, 'request-record-boundaries.tsx') };
              },
            );
            // The service lists open rows and create records through their contract's stand-ins.
            builder.onResolve(
              {
                filter:
                  /^(?:@\/components\/organization\/organization-context|next\/navigation|\.\/(?:service-case|equipment)-form-dialog)$/,
              },
              (args) => {
                if (/(?:(?:service-case|equipment)-list-content|service-list-rows)\.tsx$/.test(args.importer))
                  return { path: join(import.meta.dir, 'service-list-boundaries.tsx') };
              },
            );
            // The shop dialog reads the caller's role from its contract.
            builder.onResolve({ filter: /^@\/components\/organization\/organization-context$/ }, (args) => {
              if (args.importer.endsWith('ids-shop-dialog.tsx'))
                return { path: join(import.meta.dir, 'ids-shop-boundaries.tsx') };
            });
            // The KI page's loading view reads the release gate and the role from its contract.
            builder.onResolve(
              { filter: /^@\/components\/(loading-states\/ki-release|organization\/organization-context)$/ },
              (args) => {
                if (args.importer.endsWith('ki-page-skeleton.tsx'))
                  return { path: join(import.meta.dir, 'ki-loading-boundaries.ts') };
              },
            );
            // Exercise the real embedded calendar, leaving its closed dialogs and preference writes out.
            builder.onResolve(
              {
                filter:
                  /^(?:\.\/calendar-(?:dialogs|entry-dialog)|@\/components\/manual-entry-dialog|@\/lib\/calendar\/preferences-actions)$/,
              },
              (args) => {
                if (/\/(calendar-(container|header)\.tsx|use-calendar-preferences\.ts)$/.test(args.importer))
                  return { path: join(import.meta.dir, 'calendar-service-boundaries.tsx') };
              },
            );
            // The office start page's calendar placeholder reads the role from its contract.
            builder.onResolve({ filter: /^@\/components\/organization\/organization-context$/ }, (args) => {
              if (args.importer.endsWith('kalender-page-skeleton.tsx'))
                return { path: join(import.meta.dir, 'office-start-boundaries.tsx') };
            });
            // The count of vacation days reads the active organization from the own vacation contract.
            builder.onResolve({ filter: /^@\/components\/organization\/organization-context$/ }, (args) => {
              if (args.importer.endsWith('use-vacation-section-days-preview.ts'))
                return { path: join(import.meta.dir, 'own-vacation-service-boundaries.ts') };
            });
            // The search dialog reads the active organization from the search contract.
            builder.onResolve({ filter: /^@\/components\/organization\/organization-context$/ }, (args) => {
              if (args.importer.endsWith('global-search-dialog.tsx'))
                return { path: join(import.meta.dir, 'global-search-boundaries.tsx') };
            });
            builder.onResolve({ filter: /^next\/link$/ }, (args) => {
              if (args.importer.endsWith('global-search-dialog.tsx'))
                return { path: join(import.meta.dir, 'global-search-boundaries.tsx') };
            });
            builder.onResolve({ filter: /^@\/components\/organization\/organization-context$/ }, (args) => {
              if (
                args.importer.endsWith('use-vacation-section-days-preview.ts') ||
                args.importer.endsWith('use-suggested-record-number.ts') ||
                args.importer.endsWith('use-client-option.ts') ||
                args.importer.endsWith('use-request-work-targets.ts') ||
                args.importer.endsWith('use-work-billing-parties.ts') ||
                args.importer.endsWith('use-work-lifecycle-dependency-form.ts')
              )
                return { path: join(import.meta.dir, 'calendar-service-boundaries.tsx') };
            });
            // The Abrechnungsgrundlage dialog saves through its contract's stand-in.
            builder.onResolve({ filter: /^@\/lib\/orders\/charging-basis-actions$/ }, (args) => {
              if (args.importer.endsWith('work-charging-basis-dialog.tsx'))
                return { path: join(import.meta.dir, 'charging-basis-service-boundaries.ts') };
            });
            // The conditions section and the Leistungen list save through their contracts' stand-ins.
            builder.onResolve({ filter: /^@\/lib\/price-catalog\/actions$/ }, (args) => {
              if (args.importer.endsWith('leistungen-content.tsx'))
                return { path: join(import.meta.dir, 'leistungen-service-boundaries.ts') };
              if (args.importer.endsWith('client-conditions-section.tsx'))
                return { path: join(import.meta.dir, 'customer-conditions-service-boundaries.ts') };
            });
            // The payment terms section saves through its contract's stand-in.
            builder.onResolve({ filter: /^@\/lib\/invoices\/customer-payment-terms-actions$/ }, (args) => {
              if (args.importer.endsWith('client-payment-terms-section.tsx'))
                return { path: join(import.meta.dir, 'customer-payment-terms-service-boundaries.ts') };
            });
            // The billing review's save waits at the write gate.
            builder.onResolve({ filter: /^@\/lib\/orders\/billing-actions$/ }, () => ({
              path: join(import.meta.dir, 'billing-review-service-boundaries.ts'),
            }));
            builder.onResolve({ filter: /^@\/lib\/vacation\/actions$/ }, () => ({
              path: join(import.meta.dir, 'approval-service-boundaries.ts'),
            }));
            builder.onResolve({ filter: /^@\/lib\/sickness\/actions$/ }, () => ({
              path: join(import.meta.dir, 'absence-service-boundaries.ts'),
            }));
            // The CSV import dialog's repeat check, preview and booking answer through its contract's stand-ins.
            builder.onResolve({ filter: /^@\/lib\/inventory\/import-actions$/ }, () => ({
              path: join(import.meta.dir, 'inventory-import-boundaries.tsx'),
            }));
            // The wholesaler import dialog's actions and the material picker's catalog adopt answer through their contracts.
            builder.onResolve({ filter: /^@\/lib\/inventory\/wholesaler-import-actions$/ }, () => ({
              path: join(import.meta.dir, 'wholesaler-import-boundaries.tsx'),
            }));
            // The Lager view's „Zählen“ opens no count in any contract.
            // The article dialog's price fetch and the basket lookup's route ask no wholesaler in any contract.
            builder.onResolve({ filter: /^@\/lib\/inventory\/omd-actions$/ }, () => ({
              path: join(import.meta.dir, 'omd-boundaries.ts'),
            }));
            builder.onResolve({ filter: /^\.\/ids-basket-omd-request$/ }, () => ({
              path: join(import.meta.dir, 'omd-boundaries.ts'),
            }));
            builder.onResolve({ filter: /^@\/lib\/inventory\/stock-count-actions$/ }, () => ({
              path: join(import.meta.dir, 'stock-count-boundaries.ts'),
            }));
            // The field worker's „Lager“ hands its page changes to its contract, with inert realtime.
            builder.onResolve(
              { filter: /^@\/hooks\/use-(?:list-navigation|realtime-router-refresh)$/ },
              (args) => {
                if (args.importer.endsWith('employee-inventory-content.tsx'))
                  return { path: join(import.meta.dir, 'inventory-movements-boundaries.tsx') };
              },
            );
            // The stock and office loading views read the role and tab from their contract.
            builder.onResolve(
              { filter: /^(?:@\/components\/organization\/organization-context|next\/navigation)$/ },
              (args) => {
                if (args.importer.endsWith('inventar-page-skeleton.tsx'))
                  return { path: join(import.meta.dir, 'inventory-movements-boundaries.tsx') };
              },
            );
            // The office's /inventar takes each read from its contract and writes nothing there.
            builder.onResolve(
              {
                filter:
                  /^@\/(?:hooks\/use-realtime-router-refresh|lib\/inventory\/(?:catalog-|order-)?actions)$/,
              },
              (args) => {
                if (
                  /components\/inventar\/(?:inventory-content|order-list-view|order-detail-view|order-create-dialog|use-inventory-editing|use-article-terms)\.tsx?$/.test(
                    args.importer,
                  )
                )
                  return { path: join(import.meta.dir, 'inventory-office-boundaries.ts') };
              },
            );
            // The basket takeover and its OMD lookup answer through their contract's stand-ins: a line refusal, a
            // router whose refresh reads the fixture's next basket, and inert realtime.
            builder.onResolve(
              {
                filter:
                  /^(?:@\/lib\/ids\/basket-actions|@\/hooks\/use-realtime-router-refresh|next\/navigation)$/,
              },
              (args) => {
                if (/ids-basket-(?:takeover|omd-lookup)\.tsx$/.test(args.importer))
                  return { path: join(import.meta.dir, 'ids-basket-boundaries.ts') };
              },
            );
            // The goods receipt contract books nothing: it pins the client's validation focus.
            builder.onResolve({ filter: /^@\/lib\/inventory\/goods-receipt-actions$/ }, () => ({
              path: join(import.meta.dir, 'inventory-goods-receipt-boundaries.ts'),
            }));
            builder.onResolve({ filter: /^@\/lib\/inventory\/supplier-catalog-actions$/ }, () => ({
              path: join(import.meta.dir, 'supplier-catalog-boundaries.tsx'),
            }));
            // The dialog reads a delivery in the browser through a fake of the private reader.
            builder.onResolve({ filter: /^@\/vendor\/wholesaler-reader\/src\/index$/ }, () => ({
              path: join(import.meta.dir, 'wholesaler-reader-boundaries.ts'),
            }));
            builder.onResolve(
              {
                filter:
                  /^@\/(?:lib\/(?:invites\/(?:actions|cancel-action|delete-action)|personnel\/actions)|hooks\/use-(?:suggested-record-number|member-status|realtime-router-refresh)|components\/realtime\/attention-count-provider)$/,
              },
              (args) => {
                // Only the directory's own files: the live time of one person keeps its real status read.
                if (
                  /\/components\/mitarbeiter\/(?:mitarbeiter-tabs|invite-actions-menu|invite-dialog|personnel-invite-dialog|use-create-personnel-dialog-form)\.tsx?$/.test(
                    args.importer,
                  )
                )
                  return { path: join(import.meta.dir, 'member-role-service-boundaries.ts') };
              },
            );
            builder.onResolve({ filter: /^@\/lib\/members\/actions$/ }, () => ({
              path: join(import.meta.dir, 'member-role-service-boundaries.ts'),
            }));
            // The onboarding screens: their writes wait at the write gate, and a request's live read answers from the spec.
            builder.onResolve(
              { filter: /^@\/lib\/(?:org\/(?:join-request-)?actions|auth\/actions|supabase\/client)$/ },
              (args) => {
                if (
                  /\/(?:join-org-code-form|pending-join-request|create-organization-form)\.tsx$/.test(
                    args.importer,
                  ) ||
                  (args.path === '@/lib/auth/actions' && args.importer.endsWith('delete-account-button.tsx'))
                )
                  return { path: join(import.meta.dir, 'onboarding-boundaries.tsx') };
              },
            );
            builder.onResolve({ filter: /^@\/lib\/org\/join-request-actions$/ }, () => ({
              path: join(import.meta.dir, 'join-request-service-boundaries.ts'),
            }));
            builder.onResolve(
              {
                filter:
                  /^@\/(components\/organization\/organization-context|components\/user\/user-profile-context|lib\/time-tracking\/segment-actions|components\/job-picker-modal)$/,
              },
              (args) => {
                if (
                  args.importer.endsWith('clock-state-provider.tsx') ||
                  args.importer.endsWith('clock-unsent-replacement.tsx') ||
                  args.importer.endsWith('clock-fab.tsx') ||
                  args.importer.endsWith('clock-action-list.tsx') ||
                  args.importer.endsWith('time-activity-dialog.tsx')
                ) {
                  return { path: join(import.meta.dir, 'clock-service-boundaries.tsx') };
                }
              },
            );
            // The overview places the absence sections, which read and write outside the clock's contract.
            builder.onResolve({ filter: /^\.\/(?:vacation|sickness)-section$/ }, (args) => {
              if (args.importer.endsWith('zeiterfassung-dashboard.tsx'))
                return { path: join(import.meta.dir, 'clock-overview-boundaries.tsx') };
            });
            // The correction form is outside the clock's contract; the unsent section only opens it prefilled.
            builder.onResolve({ filter: /^@\/components\/manual-entry-dialog$/ }, (args) => {
              if (args.importer.endsWith('clock-unsent-events.tsx'))
                return { path: join(import.meta.dir, 'clock-unsent-boundaries.tsx') };
            });
            // The guided correction reads the person's entries and opens the correction form: both outside the clock's contract.
            builder.onResolve(
              {
                filter:
                  /^@\/(lib\/time-tracking\/entry-read-actions|components\/zeiterfassung\/(use-closed-time-periods|time-correction-dialog))$/,
              },
              (args) => {
                if (args.importer.endsWith('clock-unsent-replacement.tsx'))
                  return { path: join(import.meta.dir, 'clock-unsent-boundaries.tsx') };
              },
            );
            builder.onResolve({ filter: /^(next\/link|next\/navigation)$/ }, (args) => {
              if (
                args.importer.endsWith('sidebar-link.tsx') ||
                args.importer.endsWith('document-library-breadcrumbs.tsx') ||
                args.importer.endsWith('members-table.tsx') ||
                args.importer.endsWith('personnel-records-section.tsx') ||
                args.importer.endsWith('document-work-context-row-parts.tsx')
              )
                return { path: join(import.meta.dir, 'sidebar-service-boundaries.tsx') };
            });
            // The sidebar fit contract renders the real app shell outside a Next.js app. The shell only carries the
            // delegation dialog's loader, and no contract opens that dialog, so its server actions stay out.
            builder.onResolve(
              {
                filter:
                  /^(next\/navigation|next\/dynamic|\.\/org-switch-overlay|@\/components\/settings\/responsibility-delegation-lazy-dialog)$/,
              },
              (args) => {
                if (/\/(app-shell|phone-tab-bar|request-list-rows|offers-rows)\.tsx$/.test(args.importer))
                  return { path: join(import.meta.dir, 'sidebar-fit-service-boundaries.tsx') };
              },
            );
            builder.onResolve({ filter: /^(next\/navigation|@\/lib\/org\/actions)$/ }, (args) => {
              if (/time-period-(prepare-dialog|record)\.tsx$/.test(args.importer))
                return { path: join(import.meta.dir, 'time-account-boundaries.ts') };
              if (args.importer.endsWith('organization-context.tsx'))
                return { path: join(import.meta.dir, 'organization-service-boundaries.ts') };
            });
            builder.onResolve({ filter: /^next\/link$/ }, (args) => {
              if (
                args.importer.endsWith('parkplatz-panel.tsx') ||
                args.importer.endsWith('on-call-week-switch.tsx') ||
                args.importer.endsWith('service-case-detail-sections.tsx') ||
                args.importer.endsWith('clients-table.tsx') ||
                args.importer.endsWith('client-offers-section.tsx') ||
                args.importer.endsWith('unified-auftraege-row-cells.tsx') ||
                args.importer.endsWith('billing-row.tsx') ||
                args.importer.endsWith('service-list-rows.tsx') ||
                /\/offers-(?:list|rows)\.tsx$/.test(args.importer) ||
                args.importer.endsWith('work-handover-next-step.tsx') ||
                args.importer.endsWith('work-handover-section.tsx') ||
                args.importer.endsWith('page-header.tsx') ||
                args.importer.endsWith('record-actions.tsx') ||
                args.importer.endsWith('job-detail-assignees-card.tsx') ||
                args.importer.endsWith('ids-basket-takeover.tsx') ||
                args.importer.endsWith('chat-page.tsx') ||
                args.importer.endsWith('form-body.tsx') ||
                args.importer.endsWith('area-nav.tsx') ||
                args.importer.endsWith('settings-nav.tsx') ||
                args.importer.endsWith('time-settings-parts.tsx') ||
                args.importer.endsWith('time-account-overview-lists.tsx') ||
                args.importer.endsWith('time-list-frame.tsx') ||
                args.importer.endsWith('time-period-findings.tsx') ||
                args.importer.endsWith('list-figures.tsx') ||
                args.importer.endsWith('list-rows.tsx') ||
                args.importer.endsWith('list-page-frame.tsx') ||
                args.importer.endsWith('invoices-list.tsx') ||
                args.importer.endsWith('list-result-frame.tsx') ||
                args.importer.endsWith('support-queue.tsx') ||
                args.importer.endsWith('record-rows.tsx') ||
                args.importer.endsWith('entity-link-card.tsx') ||
                args.importer.endsWith('anfragen-content.tsx') ||
                args.importer.endsWith('request-customer-card.tsx') ||
                args.importer.endsWith('client-sites-card.tsx') ||
                args.importer.endsWith('login-form.tsx') ||
                args.importer.endsWith('reset-password-form.tsx') ||
                args.importer.endsWith('task-link.tsx') ||
                args.importer.endsWith('aufgaben-preview.tsx') ||
                args.importer.endsWith('vacation-approvals-list.tsx') ||
                args.importer.endsWith('aufgaben-task-row.tsx') ||
                args.importer.endsWith('account-deletion-task-row.tsx') ||
                args.importer.endsWith('refused-phone-task-dialog.tsx') ||
                args.importer.endsWith('account-deletion-card.tsx') ||
                args.importer.endsWith('aufgaben-notifications-section.tsx') ||
                args.importer.endsWith('aufgaben-own-requests-section.tsx') ||
                args.importer.endsWith('office-start-sections.tsx') ||
                args.importer.endsWith('owner-start.tsx') ||
                args.importer.endsWith('job-record-facts.tsx') ||
                args.importer.endsWith('text-link.tsx') ||
                args.importer.endsWith('delete-org-dialog.tsx') ||
                args.importer.endsWith('shared/section.tsx') ||
                args.importer.endsWith('client-duplicate-matches.tsx') ||
                args.importer.endsWith('standalone-screen.tsx') ||
                args.importer.endsWith('cancelled-checkout.tsx') ||
                args.importer.endsWith('onboarding-choices.tsx') ||
                args.importer.endsWith('join-organization-form.tsx') ||
                args.importer.endsWith('ki-panel.tsx') ||
                args.importer.endsWith('ki-rows.tsx') ||
                args.importer.endsWith('ki-record-list.tsx') ||
                /\/components\/service\/equipment-[^/]+\.tsx$/.test(args.importer)
              )
                return { path: join(import.meta.dir, 'day-view-link-boundary.tsx') };
            });
            builder.onResolve({ filter: /^@\/lib\/ui\/module-download$/ }, (args) => {
              if (
                args.importer.endsWith('metadata-section.tsx') ||
                args.importer.endsWith('use-job-list-filters.tsx')
              )
                return { path: join(import.meta.dir, 'field-editor-boundary.ts') };
            });
            // The job list's phone rows keep their real markup; their row menus open dialogs outside the contract.
            builder.onResolve({ filter: /^\.\/(?:job|project)-actions-menu$/ }, (args) => {
              if (args.importer.endsWith('/unified-auftraege-mobile-cards.tsx'))
                return { path: join(import.meta.dir, 'list-drafts-boundaries.tsx') };
            });
            // Only the panel's batch: its row dialogs hold their writes in calendar-dialog-service-boundaries.
            builder.onResolve({ filter: /^@\/lib\/dispatch\/actions$/ }, (args) => {
              if (args.importer.endsWith('use-dispatch-panel-batch.ts'))
                return { path: join(import.meta.dir, 'calendar-views-service-boundaries.tsx') };
            });
            // The calendar views' one optimistic owner writes through these actions; the contract holds each write.
            builder.onResolve(
              { filter: /^@\/lib\/(jobs|parking|planning|work-lifecycle)\/actions$/ },
              (args) => {
                if (
                  args.importer.endsWith('parking-context-dialog.tsx') ||
                  args.importer.endsWith('planning-entry-form.tsx') ||
                  args.importer.endsWith('planning-occurrence-edit-dialog.tsx') ||
                  args.importer.endsWith('use-planning-series-extension.ts') ||
                  args.importer.endsWith('use-calendar-visit-writes.ts') ||
                  args.importer.endsWith('use-calendar-park-mutations.ts')
                )
                  return { path: join(import.meta.dir, 'calendar-views-service-boundaries.tsx') };
              },
            );
            builder.onResolve({ filter: /^next\/navigation$/ }, (args) => {
              if (
                args.importer.endsWith('use-list-navigation.ts') ||
                args.importer.endsWith('/incoming/values-form.tsx') ||
                args.importer.endsWith('use-document-library-navigation.ts') ||
                args.importer.endsWith('job-event-popover.tsx') ||
                args.importer.endsWith('support-filing-form.tsx') ||
                args.importer.endsWith('support-queue.tsx')
              )
                return { path: join(import.meta.dir, 'list-navigation-service-boundaries.ts') };
            });
            builder.onResolve({ filter: /^next\/navigation$/ }, (args) => {
              if (args.importer.endsWith('/components/settings/accounting-settings.tsx'))
                return { path: join(import.meta.dir, 'list-navigation-service-boundaries.ts') };
            });
            builder.onResolve(
              { filter: /^@\/lib\/invoices\/(?:open-item-actions|reverse-payment-action)$/ },
              () => ({
                path: join(import.meta.dir, 'open-item-service-boundaries.ts'),
              }),
            );
            // „Offene Posten“ runs its real list on the address; the spec plays the other session's writes.
            builder.onResolve(
              { filter: /^(?:next\/navigation|next\/link|@\/hooks\/use-realtime-router-refresh)$/ },
              (args) => {
                if (
                  !/\/(?:(?:open-items|incoming|accounting-months|month)-[^/]+|incoming\/(?:record|next-step))\.tsx$/.test(
                    args.importer,
                  )
                )
                  return;
                if (args.path === 'next/navigation')
                  return { path: join(import.meta.dir, 'list-navigation-service-boundaries.ts') };
                return {
                  path: join(
                    import.meta.dir,
                    args.path === 'next/link' ? 'day-view-link-boundary.tsx' : 'open-items-boundaries.tsx',
                  ),
                };
              },
            );
            // The service-case evidence link and its dialog module write through these actions.
            builder.onResolve(
              { filter: /^@\/lib\/(service-cases|customer-relationships)\/actions$/ },
              (args) => {
                if (
                  args.importer.endsWith('service-case-evidence-link.tsx') ||
                  args.importer.endsWith('service-case-detail-dialogs.tsx')
                )
                  return { path: join(import.meta.dir, 'service-evidence-boundaries.ts') };
              },
            );
            // The Bereitschaft week and its dialogs save through these actions.
            builder.onResolve({ filter: /^@\/lib\/on-call\/actions$/ }, (args) => {
              if (/on-call-(?:(?:shift|handover)-dialog|week-content)\.tsx$/.test(args.importer))
                return { path: join(import.meta.dir, 'on-call-service-boundaries.ts') };
            });
            // The Anlage's page writes through held stand-ins; its documents and its replace form are outside this contract.
            builder.onResolve(
              {
                filter:
                  /^(?:@\/lib\/installed-equipment\/actions|@\/components\/(?:dokumente\/contextual-documents-section|organization\/organization-context)|next\/navigation|\.\/equipment-carry-over)$/,
              },
              (args) => {
                if (/\/components\/service\/(?:use-)?equipment-/.test(args.importer))
                  return { path: join(import.meta.dir, 'equipment-actions-boundaries.tsx') };
              },
            );
            // The office job page's own download, loaded in the browser.
            builder.onResolve({ filter: /^next\/dynamic$/ }, (args) => {
              if (
                /\/(?:job-detail-content-loader|work-billing-parties-bare-loader)\.tsx$/.test(args.importer)
              )
                return { path: join(import.meta.dir, 'sidebar-fit-service-boundaries.tsx') };
            });
            // The office job page's writes that no contract submits.
            builder.onResolve(
              {
                filter:
                  /^@\/lib\/(?:projects\/work-lead|qualifications\/requirement|orders\/extra|work-templates)(?:-|\/)actions$/,
              },
              (args) => {
                if (
                  /\/(?:work-lead-section|job-qualification-section|extra-offer-button|order-extra-dialog|use-apply-work-template)\.tsx?$/.test(
                    args.importer,
                  )
                )
                  return { path: join(import.meta.dir, 'office-job-service-boundaries.ts') };
              },
            );
            builder.onResolve({ filter: /^@\/lib\/jobs\/instruction-items-actions$/ }, () => ({
              path: join(import.meta.dir, 'instruction-service-boundaries.ts'),
            }));
            builder.onResolve({ filter: /^@\/lib\/work-artifacts\/(?:customer-decision-)?actions$/ }, () => ({
              path: join(import.meta.dir, 'work-artifact-boundaries.ts'),
            }));
            // The report drafts on a device: the active organization and the photo upload path.
            builder.onResolve(
              {
                filter: /^@\/(components\/organization\/organization-context|lib\/documents\/upload-client)$/,
              },
              (args) => {
                if (
                  args.importer.endsWith('device-drafts.tsx') ||
                  args.importer.endsWith('lib/field-sync/device/draft-sync.ts')
                )
                  return { path: join(import.meta.dir, 'device-draft-boundaries.ts') };
              },
            );
            // „Automationen“ asks for links and deletes through held stand-ins, and no server render follows them.
            builder.onResolve(
              {
                filter:
                  /^@\/(?:lib\/photo-cases\/actions|lib\/data\/background-read-client|hooks\/use-realtime-router-refresh|components\/anfragen\/(?:convert|close)-request-dialog)$/,
              },
              (args) => {
                if (args.importer.includes('/components/automationen/'))
                  return { path: join(import.meta.dir, 'automations-service-boundaries.ts') };
              },
            );
            // The customer decision's signature upload records the file instead of storing it.
            builder.onResolve({ filter: /^@\/lib\/documents\/upload-client$/ }, (args) => {
              if (args.importer.endsWith('use-work-artifact-customer-actions.ts'))
                return { path: join(import.meta.dir, 'work-artifact-boundaries.ts') };
            });
            // „Annahme erfassen“ stages its signed copy through the offers contract's stand-in.
            builder.onResolve({ filter: /^@\/lib\/documents\/upload-client$/ }, (args) => {
              if (args.importer.endsWith('offer-acceptance-dialog.tsx'))
                return { path: join(import.meta.dir, 'offers-service-boundaries.ts') };
            });
            // The job page's saves and the create form's answer with a warning, whose download the contract can fail or hold.
            builder.onResolve(
              {
                filter:
                  /^@\/(lib\/(?:jobs|projects)\/actions|lib\/data\/background-read-client|components\/organization\/organization-context|components\/shared\/lazy-dialog)$/,
              },
              (args) => {
                const writes =
                  /(?:use-job-detail-(?:assignments|metadata-fields)|job-detail-(?:relation|delete)-dialogs?|use-(?:edit-project|create-job)-submit|job-actions-menu)\.tsx?$/;
                const reads = /job-detail-assign-dialog-sections\.tsx$/;
                const warnings = /(?:qualification-warning-dialog-lazy|use-planning-warning-dialog)\.tsx$/;
                const importers = args.path.endsWith('/lazy-dialog')
                  ? warnings
                  : args.path.endsWith('/actions')
                    ? writes
                    : reads;
                if (importers.test(args.importer))
                  return { path: join(import.meta.dir, 'warning-download-boundaries.tsx') };
              },
            );
            // The job edit dialog's save, which its focus contract never reaches,
            // and the job header's handle on the lazily loaded dialog.
            builder.onResolve(
              { filter: /^(@\/lib\/jobs\/actions|\.\/job-detail-content-dialogs)$/ },
              (args) => {
                if (
                  args.importer.endsWith('use-edit-job-submit.ts') ||
                  args.importer.endsWith('job-detail-header.tsx')
                )
                  return { path: join(import.meta.dir, 'edit-job-service-boundaries.ts') };
              },
            );
            // The access proposal's form and office review write through held stand-ins.
            builder.onResolve({ filter: /^@\/lib\/site-access-proposals\/actions$/ }, () => ({
              path: join(import.meta.dir, 'site-access-boundaries.tsx'),
            }));
            // The job files contract uploads and the library's drop contract moves: every other
            // document action is outside them.
            builder.onResolve({ filter: /^@\/lib\/documents\/(?:library-)?actions$/ }, (args) => {
              if (
                /\/(?:use-contextual-documents-row-actions|attach-document-dialog|use-document-library-(?:mutations|drop-targets))\.tsx?$/.test(
                  args.importer,
                )
              )
                return { path: join(import.meta.dir, 'document-upload-boundaries.tsx') };
            });
            builder.onResolve({ filter: /^@\/lib\/documents\/actions$/ }, (args) => {
              if (args.importer.endsWith('document-link-dialog-state.ts'))
                return { path: join(import.meta.dir, 'document-links-boundaries.tsx') };
            });
            // The handover review saves its draft and previews through these held stand-ins.
            builder.onResolve({ filter: /^@\/lib\/(work-handover|documents)\/actions$/ }, (args) => {
              if (args.importer.includes('/components/auftraege/handover/'))
                return { path: join(import.meta.dir, 'work-handover-service-boundaries.ts') };
            });
            // The invoice editor, settings form and „Versand“: held catalog read and settings save, inert
            // issue, release, delivery, router and realtime.
            builder.onResolve(
              {
                filter:
                  /^(?:@\/lib\/invoices\/(?:line-source-actions|issue-actions|release-actions|batch-release-actions|settings-actions|delivery-actions|cancel-actions)|@\/hooks\/use-realtime-router-refresh|next\/navigation|next\/link)$/,
              },
              (args) => {
                if (
                  /(?:invoice-(?:editor|catalog-line|issue|release|delivery|delivery-dialogs|number-series|kind-series|cancel|chain|deductions|instalments|prepayment-skonto|fact-link|record)|invoice-settings-form|invoice-release-setting|release-queue|release-queue-rows|invoices-content)\.tsx$/.test(
                    args.importer,
                  )
                )
                  return { path: join(import.meta.dir, 'invoice-editor-service-boundaries.tsx') };
              },
            );
            builder.onResolve(
              {
                filter:
                  /^(?:@\/lib\/maintenance\/billing-actions|@\/components\/organization\/organization-context|next\/navigation)$/,
              },
              (args) => {
                if (
                  /maintenance-billing(?:-dialog)?\.tsx$/.test(args.importer) ||
                  /\/(?:use-maintenance-billing|use-client-option)\.ts$/.test(args.importer)
                )
                  return { path: join(import.meta.dir, 'maintenance-billing-boundaries.tsx') };
              },
            );
            // A due item's actions, a contract's follow-up, a new plan and a new contract wait at the write gate.
            builder.onResolve(
              { filter: /^@\/lib\/(?:maintenance|customer-relationships)\/actions$/ },
              (args) => {
                if (
                  args.importer.endsWith('maintenance-due-action-state.ts') ||
                  /(?:use-maintenance-(?:coverage|plan)-form\.ts|maintenance-plan-contract-dialog\.tsx)$/.test(
                    args.importer,
                  ) ||
                  args.importer.endsWith('maintenance-coverage-follow-up-dialog.tsx')
                )
                  return { path: join(import.meta.dir, 'maintenance-dialog-boundaries.tsx') };
              },
            );
            builder.onResolve(
              { filter: /^(?:@\/lib\/maintenance\/settings-actions|@\/hooks\/use-realtime-router-refresh)$/ },
              (args) => {
                if (args.importer.endsWith('maintenance-lookahead-card.tsx'))
                  return { path: join(import.meta.dir, 'maintenance-settings-boundaries.tsx') };
              },
            );
            builder.onResolve({ filter: /^@\/lib\/jobs\/auftraege-column-preferences-actions$/ }, (args) => {
              if (args.importer.endsWith('auftraege-column-settings-form.tsx'))
                return { path: join(import.meta.dir, 'maintenance-settings-boundaries.tsx') };
            });
            // Einstellungen → Profil reads and saves through stand-ins; its picture's styles stay out.
            builder.onResolve({ filter: /^@\/lib\/(settings\/actions|supabase\/client)$/ }, (args) => {
              if (
                /components\/settings\/(profile-settings-form|use-profile-avatar-upload)\.tsx?$/.test(
                  args.importer,
                )
              )
                return { path: join(import.meta.dir, 'profile-settings-boundaries.tsx') };
            });
            // Einstellungen → Organisation saves through a held stand-in; no contract deletes.
            builder.onResolve({ filter: /^@\/lib\/org\/(settings|delete)-actions?$/ }, (args) => {
              if (
                /components\/(settings\/organization-settings-form|org\/delete-org-dialog)\.tsx$/.test(
                  args.importer,
                )
              )
                return { path: join(import.meta.dir, 'organization-settings-service-boundaries.ts') };
            });
            // A Servicebericht's „Versand“ sends and records through held stand-ins.
            builder.onResolve({ filter: /^@\/lib\/service-reports\/delivery-actions$/ }, (args) => {
              if (args.importer.endsWith('service-report-delivery-dialog.tsx'))
                return { path: join(import.meta.dir, 'service-report-delivery-boundaries.tsx') };
            });
            // An offer revision's „Versenden“ sends through a held stand-in.
            builder.onResolve({ filter: /^@\/lib\/offers\/delivery-actions$/ }, (args) => {
              if (args.importer.endsWith('offer-revision-delivery.tsx'))
                return { path: join(import.meta.dir, 'offer-delivery-boundaries.tsx') };
            });
            // The WerkFlow KI chat sends its turns, and hears its live channel, through stand-ins the spec drives.
            builder.onResolve({ filter: /^\.\/(?:turn-client|use-ki-live)$/ }, (args) => {
              if (/components\/ki\/use-ki-(?:chat|stop)\.ts$/.test(args.importer))
                return { path: join(import.meta.dir, 'ki-chat-boundaries.tsx') };
            });
            // The composer's uploads wait for the spec; discarding one records it.
            builder.onResolve({ filter: /^@\/lib\/ai\/files\/(?:upload-client|actions)$/ }, (args) => {
              if (args.importer.endsWith('components/ki/ki-attachments.tsx'))
                return { path: join(import.meta.dir, 'ki-files-boundaries.ts') };
            });
            // A WerkFlow KI change card decides through a held stand-in.
            builder.onResolve({ filter: /^@\/lib\/ai\/approval-actions$/ }, (args) => {
              if (args.importer.endsWith('components/ki/ki-approval-card.tsx'))
                return { path: join(import.meta.dir, 'ki-approval-boundaries.ts') };
            });
            // „Konto löschen“ asks and withdraws through a held stand-in whose response renders the route.
            builder.onResolve({ filter: /^@\/lib\/account-deletion\/actions$/ }, () => ({
              path: join(import.meta.dir, 'account-deletion-service-boundaries.ts'),
            }));
            // The WerkFlow KI card switches through a held stand-in whose response renders the route.
            builder.onResolve(
              { filter: /^@\/lib\/settings\/(accounting-actions|customer-number-actions)$/ },
              () => ({
                path: join(import.meta.dir, 'accounting-boundaries.ts'),
              }),
            );
            builder.onResolve({ filter: /^@\/lib\/ai\/settings-actions$/ }, () => ({
              path: join(import.meta.dir, 'ai-settings-service-boundaries.ts'),
            }));
            // „Was WerkFlow KI sich merkt“ saves through a held stand-in whose response renders the route.
            builder.onResolve({ filter: /^@\/lib\/ai\/memory\/actions$/ }, (args) => ({
              path: join(
                import.meta.dir,
                args.importer.endsWith('ki-organization-memory.tsx')
                  ? 'knowledge-service-boundaries.ts'
                  : 'memory-service-boundaries.ts',
              ),
            }));
            builder.onResolve({ filter: /^@\/lib\/invoices\/actions$/ }, () => ({
              path: join(import.meta.dir, 'invoice-service-boundaries.ts'),
            }));
            // The two buttons that draft an invoice from a billing step open it through held stand-ins.
            builder.onResolve(
              { filter: /^(?:@\/lib\/invoices\/billing-step-actions|next\/navigation)$/ },
              (args) => {
                if (/invoice-from-(?:work|step)-button\.tsx$/.test(args.importer))
                  return { path: join(import.meta.dir, 'work-invoice-from-remaining-service-boundaries.ts') };
              },
            );
            builder.onResolve({ filter: /^@\/lib\/qualifications\/actions$/ }, () => ({
              path: join(import.meta.dir, 'qualification-service-boundaries.ts'),
            }));
            builder.onResolve({ filter: /^@\/lib\/org-export\/actions$/ }, () => ({
              path: join(import.meta.dir, 'organization-export-service-boundaries.ts'),
            }));
            builder.onResolve({ filter: /^(?:@\/lib\/company-profile\/actions|\.\/actions)$/ }, (args) => {
              if (
                args.path === '@/lib/company-profile/actions' ||
                (args.path === './actions' && args.importer.endsWith('lib/company-profile/upload-client.ts'))
              )
                return { path: join(import.meta.dir, 'company-profile-service-boundaries.ts') };
            });
            builder.onResolve({ filter: /^next\/navigation$/ }, (args) => {
              if (args.importer.endsWith('use-export-builder.ts'))
                return { path: join(import.meta.dir, 'organization-export-service-boundaries.ts') };
              if (args.importer.endsWith('onboarding/loading-by-segment.tsx'))
                return { path: join(import.meta.dir, 'onboarding-boundaries.tsx') };
            });
            // The Checkout screens' payment starts wait at the write gate.
            builder.onResolve({ filter: /^@\/lib\/subscription\/actions$/ }, () => ({
              path: join(import.meta.dir, 'organization-checkout-boundaries.tsx'),
            }));
            // The offline view's device read, held until the spec answers it.
            builder.onResolve({ filter: /^@\/lib\/field-sync\/device\/today-store$/ }, (args) => {
              if (args.importer.endsWith('offline-today.tsx'))
                return { path: join(import.meta.dir, 'offline-today-service-boundaries.ts') };
            });
            // Aufgaben uses the shell's badge while loading, then hands it the overview counts.
            builder.onResolve(
              { filter: /^@\/(components\/realtime\/attention-count-provider|lib\/attention\/actions)$/ },
              (args) => {
                if (
                  args.importer.endsWith('use-aufgaben-overview.ts') ||
                  args.importer.endsWith('aufgaben-page-skeleton.tsx')
                )
                  return { path: join(import.meta.dir, 'aufgaben-boundaries.tsx') };
              },
            );
            // Aufgaben settles refused phone work through this action; the contract holds each write.
            builder.onResolve({ filter: /^@\/lib\/field-sync\/refusal-actions$/ }, () => ({
              path: join(import.meta.dir, 'aufgaben-boundaries.tsx'),
            }));
            // The field worker's start page: its device day, saved signal, clock, counts and the on-call
            // card's organization answer from the spec.
            builder.onResolve(
              {
                filter:
                  /^@\/(lib\/field-sync\/device\/today-(store|refresh)|components\/clock-state-context|components\/realtime\/attention-count-provider|components\/organization\/organization-context|components\/user\/user-profile-context)$/,
              },
              (args) => {
                if (
                  args.importer.endsWith('worker-start.tsx') ||
                  args.importer.endsWith('worker-start-day.ts') ||
                  args.importer.endsWith('on-call-now-card.tsx')
                )
                  return { path: join(import.meta.dir, 'worker-start-service-boundaries.ts') };
              },
            );
            // E7's refresh of the day has its own contracts (today-refresh.spec.ts); here the spec saves the day.
            builder.onResolve(
              { filter: /^@\/components\/auftraege\/work-pack\/today-refresh-on-start$/ },
              (args) => {
                if (args.importer.endsWith('worker-start.tsx'))
                  return { path: join(import.meta.dir, 'worker-start-service-boundaries.ts') };
              },
            );
            builder.onResolve({ filter: /^next\/link$/ }, (args) => {
              if (
                args.importer.endsWith('worker-start-sections.tsx') ||
                args.importer.endsWith('worker-start-current.tsx')
              )
                return { path: join(import.meta.dir, 'sidebar-service-boundaries.tsx') };
            });
            // The pathname of the `(auth)` layout's landing wipe, moved by the spec.
            builder.onResolve({ filter: /^next\/navigation$/ }, (args) => {
              if (args.importer.endsWith('today-landing-wipe.tsx'))
                return { path: join(import.meta.dir, 'today-landing-boundaries.ts') };
            });
            // The profile and memberships the start page refresh fixtures read in the browser.
            builder.onResolve({ filter: /^@\/lib\/supabase\/client$/ }, (args) => {
              if (
                args.importer.endsWith('user-profile-context.tsx') ||
                args.importer.endsWith('organization-context.tsx')
              )
                return { path: join(import.meta.dir, 'today-refresh-session-boundaries.ts') };
            });
            // The time area's lazy sections, whose downloads the lazy-sections contract answers. Next's build
            // gives them the app router's `next/dynamic`.
            builder.onResolve(
              {
                filter:
                  /^(?:next\/dynamic|\.\/(?:vacation-approvals|pending-approvals|entry-history)|@\/components\/zeiterfassung\/time-correction-dialog-timeline-section)$/,
              },
              (args) => {
                if (!args.importer.endsWith('zeiterfassung-lazy-sections.tsx')) return;
                return args.path === 'next/dynamic'
                  ? { path: join(repository, 'node_modules/next/dist/shared/lib/app-dynamic.js') }
                  : { path: join(import.meta.dir, 'lazy-section-service-boundaries.tsx') };
              },
            );
            // The start page's refresh code, as a chunk that is gone after a deployment.
            builder.onResolve({ filter: /^@\/lib\/field-sync\/device\/today-refresh$/ }, (args) => {
              if (args.importer.endsWith('today-refresh-on-start.tsx'))
                return { path: join(import.meta.dir, 'today-refresh-service-boundaries.ts') };
            });
            builder.onResolve({ filter: /^@\/lib\/time-accounts\/(decision-)?actions$/ }, () => ({
              path: join(import.meta.dir, 'time-account-boundaries.ts'),
            }));
            // The standby rule's save waits in the write gate until the spec answers it.
            builder.onResolve({ filter: /^@\/lib\/time-tracking\/standby-rule-actions$/ }, () => ({
              path: join(import.meta.dir, 'standby-rule-service-boundaries.ts'),
            }));
            // The other writes of Einstellungen → Zeiterfassung wait there as well.
            builder.onResolve(
              {
                filter:
                  /^@\/lib\/(?:time-tracking\/settings-actions|time-accounts\/standby-allowance-actions|org\/calendar-actions)$/,
              },
              () => ({ path: join(import.meta.dir, 'time-settings-service-boundaries.ts') }),
            );
            // The writes of Einstellungen → Mitarbeiter wait there too, and its refresh names its tables.
            builder.onResolve(
              {
                filter:
                  /^@\/(?:lib\/responsibilities\/actions|lib\/personnel\/onboarding-actions|hooks\/use-realtime-router-refresh)$/,
              },
              (args) => {
                if (
                  /components\/settings\/(?:use-)?(?:responsibility|personnel)-[a-z-]+\.tsx?$/.test(
                    args.importer,
                  )
                )
                  return { path: join(import.meta.dir, 'personnel-settings-service-boundaries.ts') };
              },
            );
            builder.onResolve(
              {
                filter:
                  /^@\/(lib\/(?:dispatch\/actions|commitments\/actions|data\/background-read-client)|components\/organization\/organization-context)$/,
              },
              (args) => {
                if (
                  /\/(calendar-entry-dialog|dispatch-panel-(row-dialogs|commitment-dialog))\.tsx$/.test(
                    args.importer,
                  ) ||
                  (args.importer.endsWith('dispatch-issue-dialog.tsx') && args.path.endsWith('/actions'))
                )
                  return { path: join(import.meta.dir, 'calendar-dialog-service-boundaries.ts') };
              },
            );
            builder.onResolve({ filter: /^@\/lib\/calendar\/client$/ }, () => ({
              path: join(import.meta.dir, 'calendar-service-boundaries.tsx'),
            }));
            builder.onResolve({ filter: /^@\/lib\/time-corrections\/actions$/ }, () => ({
              path: join(import.meta.dir, 'calendar-views-service-boundaries.tsx'),
            }));
            builder.onResolve(
              {
                filter:
                  /^@\/(components\/organization\/organization-context|components\/user\/user-profile-context|lib\/time-tracking\/entry-write-actions|lib\/data\/background-read-client)$/,
              },
              (args) => {
                if (
                  /\/(entry-history|entry-history-read|use-withdraw-submission|time-correction-dialog|use-time-correction-dialog)\.tsx?$/.test(
                    args.importer,
                  )
                )
                  return { path: join(import.meta.dir, 'entry-history-boundaries.ts') };
              },
            );
            // „Zeit nachtragen“ reads its day, saves and names its person through its contract's stand-ins.
            builder.onResolve(
              {
                filter:
                  /^@\/(components\/organization\/organization-context|components\/user\/user-profile-context|lib\/time-tracking\/entry-(?:read|write)-actions)$/,
              },
              (args) => {
                if (
                  /manual-entry-(?:copy\.ts|form-content\.tsx)$|use-manual-entry-form-submit\.ts$/.test(
                    args.importer,
                  )
                )
                  return { path: join(import.meta.dir, 'manual-entry-service-boundaries.ts') };
              },
            );
            // Its button's download and that of the Parkplatz context wait for the spec, and its clock only
            // counts the reads after a save.
            builder.onResolve(
              { filter: /^@\/components\/(?:clock-state-context|shared\/lazy-dialog)$/ },
              (args) => {
                if (/(?:manual-entry-button\.tsx|parking-context-dialog-lazy\.ts)$/.test(args.importer))
                  return { path: join(import.meta.dir, 'manual-entry-button-boundaries.ts') };
              },
            );
            builder.onResolve({ filter: /^@\/lib\/data\/background-read-client$/ }, (args) => ({
              path: args.importer.endsWith('use-maintenance-billing.ts')
                ? join(repository, 'lib/data/background-read-client.ts')
                : join(
                    import.meta.dir,
                    args.importer.endsWith('use-edit-project-form.ts') ||
                      args.importer.endsWith('use-suggested-record-number.ts')
                      ? 'worker-job-list-boundaries.ts'
                      : 'background-read-boundaries.ts',
                  ),
            }));
            builder.onResolve({ filter: /^@\/components\/realtime\/realtime-provider$/ }, () => ({
              path: join(repository, 'components/realtime/realtime-provider.tsx'),
            }));
            builder.onResolve(
              {
                filter:
                  /^@\/(lib\/supabase\/client|components\/organization\/organization-context|components\/user\/user-profile-context)$/,
              },
              (args) => {
                if (args.importer.endsWith('aufgaben-page-skeleton.tsx'))
                  return { path: join(import.meta.dir, 'aufgaben-boundaries.tsx') };
                if (
                  args.importer.endsWith('work-artifact-customer-decision.tsx') ||
                  args.importer.endsWith('realtime-provider.tsx') ||
                  args.importer.endsWith('attention-count-provider.tsx') ||
                  args.importer.endsWith('use-calendar-range-data.ts') ||
                  args.importer.endsWith('use-calendar-overlays.ts') ||
                  args.importer.endsWith('use-document-link-employees.ts') ||
                  args.importer.endsWith('use-job-entity-options.ts') ||
                  args.importer.endsWith('use-planning-options.ts')
                ) {
                  return { path: join(import.meta.dir, 'calendar-service-boundaries.tsx') };
                }
              },
            );
            builder.onResolve(
              {
                filter:
                  /^@\/lib\/personnel\/(?:lifecycle|onboarding|document-download|handover|school-day)-actions$/,
              },
              (args) => ({
                path: join(
                  import.meta.dir,
                  args.importer.endsWith('lib/documents/upload-client.ts')
                    ? 'document-upload-boundaries.tsx'
                    : 'personnel-boundaries.ts',
                ),
              }),
            );
            // The personnel sections get a stub upload client; the upload
            // dialog runs the real one against stub Server Actions.
            builder.onResolve({ filter: /^@\/lib\/documents\/upload-client$/ }, (args) => {
              if (args.importer.includes('/components/mitarbeiter/'))
                return { path: join(import.meta.dir, 'personnel-boundaries.ts') };
            });
            builder.onResolve(
              {
                filter:
                  /^(?:@\/lib\/documents\/(?:upload|folder)-actions|@\/lib\/work-artifacts\/signature-upload-actions|\.\/upload-actions)$/,
              },
              (args) => {
                if (args.path.startsWith('@/') || args.importer.endsWith('lib/documents/upload-client.ts'))
                  return { path: join(import.meta.dir, 'document-upload-boundaries.tsx') };
              },
            );
            builder.onResolve(
              {
                filter: /^(@\/lib\/work-lifecycle\/actions|@\/components\/realtime\/realtime-provider)$/,
              },
              () => ({
                path: join(import.meta.dir, 'lifecycle-boundaries.ts'),
              }),
            );
            builder.onResolve(
              {
                filter:
                  /^(next\/navigation|@\/lib\/(dispatch\/actions|settings\/email-change-actions|time-tracking\/(?:clock-state|entry-block|entry-write|review)-actions|inventory\/(?:material-use-|transfer-|reservation-)?actions|supabase\/client))$/,
              },
              () => ({
                path: join(import.meta.dir, 'service-boundaries.ts'),
              }),
            );
            builder.onResolve(
              {
                filter: /(^server-only$|supabase\/(admin|server|service-role))/,
              },
              (args) => {
                throw new Error(`Server dependency must never enter the UI fixture: ${args.path}`);
              },
            );
          },
        },
        {
          // A component that declares 'use memo' renders here as the app ships it: through the React
          // Compiler with the app's options, so a contract sees the compiler's memoization.
          name: 'react-compiler',
          setup(builder) {
            // The clock's outbox, as a file the network can fail to deliver (clock-outbox-boundaries.ts).
            builder.onLoad({ filter: /[/\\]components[/\\]clock-outbox-state\.ts$/ }, async (args) => {
              const [before, after, ...more] = (await readFile(args.path, 'utf8')).split(
                "await import('@/components/clock-unsent-events')",
              );
              if (before === undefined || after === undefined || more.length)
                throw new Error(`${args.path} no longer loads the outbox's code in one place.`);
              return { contents: `${before}await window.loadContractOutbox()${after}`, loader: 'ts' };
            });
            builder.onLoad({ filter: /[/\\](components|hooks)[/\\].*\.tsx?$/ }, async (args) => {
              const source = await readFile(args.path, 'utf8');
              if (!source.includes("'use memo'")) return undefined;
              const compiled = await transformAsync(source, {
                filename: args.path,
                babelrc: false,
                configFile: false,
                parserOpts: { plugins: ['typescript', 'jsx'] },
                plugins: [['babel-plugin-react-compiler', REACT_COMPILER_OPTIONS]],
              });
              if (!compiled?.code) throw new Error(`The React Compiler returned nothing for ${args.path}`);
              return { contents: compiled.code, loader: args.path.endsWith('.tsx') ? 'tsx' : 'ts' };
            });
          },
        },
      ],
    });
    if (!build.success) throw new AggregateError(build.logs, 'UI contract fixture compilation failed.');
    const bundle = build.outputs.find((output) => output.path.endsWith('/fixture.js'));
    if (!bundle) throw new Error('UI contract fixture bundle is missing.');
    // Refuse an empty bundle before Playwright launches a browser.
    const bundleSource = await readFile(bundle.path, 'utf8');
    if (!bundleSource.trim()) throw new Error('UI contract fixture bundle is empty.');
    bundleSha256 = createHash('sha256').update(bundleSource).digest('hex');
    // The app's compiled stylesheet, for contracts that assert rendered
    // geometry (clipping, touch targets). Specs opt in with addStyleTag.
    const stylesheet = await compile(await readFile(join(repository, 'app/globals.css'), 'utf8'), {
      base: join(repository, 'app'),
      onDependency() {},
    });
    const cssPath = join(directory, 'app.css');
    await writeFile(cssPath, stylesheet.build(new Scanner({ sources: stylesheet.sources }).scan()));
    if (needsWebkit) {
      // Contracts measure, so their text keeps the image's own smoothing, as the visual references do.
      webkit = await startVisualBrowser(repository, 'subpixel');
      for (const [signal, code] of [
        ['SIGINT', 130],
        ['SIGTERM', 143],
      ] as const)
        process.once(signal, () => {
          webkit?.stop();
          process.exit(code);
        });
      // WebKit's first start in a new container took 5 s on netcup and 8 s on a Boat machine, more than half of
      // the 15 s a test's setup has. So it happens here, before any test's time runs.
      await warmWebkit(webkit.environment.PW_TEST_CONNECT_WS_ENDPOINT);
    }
    const child = Bun.spawn(
      [
        process.execPath,
        'x',
        'playwright',
        'test',
        '--config',
        join(import.meta.dir, 'playwright.config.ts'),
        ...process.argv.slice(2),
      ],
      {
        cwd: repository,
        env: {
          ...process.env,
          WERKFLOW_UI_CONTRACT_BUNDLE: bundle.path,
          WERKFLOW_UI_CONTRACT_CSS: cssPath,
          WERKFLOW_UI_CONTRACT_RUN_DIRECTORY: runDirectory,
          WERKFLOW_UI_CONTRACT_WEBKIT: webkit?.environment.PW_TEST_CONNECT_WS_ENDPOINT,
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );
    const log = createWriteStream(logPath, { flags: 'a' });
    let logError: Error | null = null;
    log.on('error', (error) => {
      logError ??= error;
    });
    const capture = async (
      source: ReadableStream<Uint8Array>,
      destination: NodeJS.WriteStream,
    ): Promise<void> => {
      const reader = source.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          destination.write(value);
          log.write(value);
        }
      } finally {
        reader.releaseLock();
      }
    };
    process.exitCode = await runWithLogCleanup({
      command: async () => {
        const output = Promise.allSettled([
          capture(child.stdout, process.stdout),
          capture(child.stderr, process.stderr),
        ]);
        childExitCode = await child.exited;
        for (const result of await output) if (result.status === 'rejected') throw result.reason;
        return childExitCode;
      },
      closeLog: () =>
        new Promise<void>((resolveLog, rejectLog) => {
          log.end((error?: Error | null) => {
            const failure = logError ?? error;
            if (failure) rejectLog(failure);
            else resolveLog();
          });
        }),
      reportSecondaryFailure: (error) => {
        console.error(`UI runner log cleanup also failed: ${String(error)}`);
      },
    });
    const listing = process.argv.includes('--list');
    const { counts, reportError } = await readUiContractReport({
      path: join(runDirectory, 'report.json'),
      exitCode: process.exitCode,
      listing,
    });
    const finalCandidateFingerprint = calculateCandidateFingerprint(repository);
    const status =
      process.exitCode !== 0
        ? 'failed'
        : listing
          ? 'discovery'
          : candidateFingerprint !== finalCandidateFingerprint
            ? 'stale'
            : 'passed';
    await writeFile(
      manifestPath,
      JSON.stringify(
        {
          ...manifest,
          status,
          bundleSha256,
          completedAt: new Date().toISOString(),
          exitCode: process.exitCode,
          finalCandidateFingerprint,
          counts,
          reportError,
          ...(process.exitCode !== 0
            ? {
                error: `Playwright exited with code ${process.exitCode}. Original output is recorded in runner.log.`,
              }
            : {}),
        },
        null,
        2,
      ),
    );
    if (status === 'stale')
      throw new Error(
        'UI contract inputs changed during the run. Results remain recorded but do not qualify the final candidate.',
      );
  } catch (error) {
    const current = z.object({ status: z.string() }).parse(JSON.parse(await readFile(manifestPath, 'utf8')));
    if (current.status === 'running')
      await writeFile(
        manifestPath,
        JSON.stringify(
          {
            ...manifest,
            status: 'failed',
            bundleSha256,
            exitCode: childExitCode,
            completedAt: new Date().toISOString(),
            error: error instanceof Error ? error.message : String(error),
          },
          null,
          2,
        ),
      );
    throw error;
  } finally {
    webkit?.stop();
    // mkdtemp owns this exact directory; no repository or user files are removed.
    await rm(directory, { recursive: true, force: true });
  }
});
