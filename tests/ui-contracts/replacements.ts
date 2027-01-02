import { join, resolve } from 'node:path';
import type { BunPlugin } from 'bun';

const repository = resolve(import.meta.dir, '../..');

/**
 * The modules the contract bundle takes from a stand-in instead of the app. The build's module graph
 * names the stand-ins, so contract-comparison.ts (lib/testing/selection) needs no list of them.
 */
export const contractReplacements: BunPlugin = {
  name: 'isolated-service-boundaries',
  setup(builder) {
    builder.onResolve(
      { filter: /^@\/lib\/incoming-invoices\/(review|decision|order-link|credit|reversal)-actions$/ },
      (args) => ({
        path: join(
          import.meta.dir,
          args.path.endsWith('/credit-actions')
            ? 'incoming-credit-boundaries.ts'
            : args.path.endsWith('/reversal-actions')
              ? 'incoming-reversal-boundaries.ts'
              : 'incoming-record-boundaries.tsx',
        ),
      }),
    );
    // Next aliases its Flight client to the Turbopack build.
    builder.onResolve({ filter: /^react-server-dom-webpack\/client$/ }, () => ({
      path: Bun.resolveSync('next/dist/compiled/react-server-dom-turbopack/client.browser', import.meta.dir),
    }));
    builder.onResolve(
      {
        filter: /^@\/lib\/(?:work-templates\/actions|qualifications\/actions|data\/background-read-client)$/,
      },
      (args) => {
        if (
          /\/(?:work-templates-content\.tsx|use-work-template-editor(?:-options)?\.ts)$/.test(args.importer)
        )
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
        filter: /^(?:@\/components\/user\/user-profile-context|@\/hooks\/use-sign-out|next\/navigation)$/,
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
        args.importer.endsWith('otp-form.tsx') ||
        // „Eintrag Details“ reads the job it links to.
        args.importer.endsWith('use-entry-details-resolved-job.ts')
      )
        return { path: join(repository, 'lib/supabase/client.ts') };
    });
    builder.onResolve({ filter: /^@\/lib\/(auth\/actions|supabase\/(transient-client|client))$/ }, (args) => {
      if (args.importer.endsWith('use-password-change-flow.ts'))
        return { path: join(import.meta.dir, 'password-change-service-boundaries.ts') };
    });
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
          /^(?:@\/lib\/offers\/(?:send-|decision-)?actions|@\/lib\/orders\/actions|@\/lib\/invoices\/line-source-actions|@\/lib\/price-catalog\/(?:package|text-block)-actions|@\/hooks\/use-realtime-router-refresh|next\/navigation)$/,
      },
      (args) => {
        if (
          args.path === '@/lib/offers/actions' ||
          args.path === '@/lib/price-catalog/package-actions' ||
          args.path === '@/lib/price-catalog/text-block-actions' ||
          args.path === '@/lib/offers/decision-actions' ||
          (args.path === '@/lib/orders/actions' && args.importer.endsWith('offer-conversion-dialog.tsx')) ||
          args.importer.endsWith('create-offer-dialog.tsx') ||
          args.importer.endsWith('offer-article-picker.tsx') ||
          args.importer.endsWith('offer-steps.tsx') ||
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
        /(?:communication-preferences-section|use-communication-contact-guard)\.tsx$/.test(args.importer)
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
      if (/\/(?:unified-auftraege-desktop-rows|clients-table|invoices-list)\.tsx$/.test(args.importer))
        return { path: join(import.meta.dir, 'list-navigation-service-boundaries.ts') };
    });
    // The work list's project menu and create form write through these; no contract answers them.
    builder.onResolve({ filter: /^@\/lib\/(jobs|projects)\/actions$/ }, (args) => {
      if (/(?:project-actions-menu|create-project-(?:form-content|submission))\.tsx?$/.test(args.importer))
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
        args.importer.endsWith('work-request-entries-section.tsx') ||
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
    builder.onResolve({ filter: /^@\/hooks\/use-(?:list-navigation|realtime-router-refresh)$/ }, (args) => {
      if (args.importer.endsWith('employee-inventory-content.tsx'))
        return { path: join(import.meta.dir, 'inventory-movements-boundaries.tsx') };
    });
    // The office's /inventar takes each read from its contract and writes nothing there.
    builder.onResolve(
      {
        filter: /^@\/(?:hooks\/use-realtime-router-refresh|lib\/inventory\/(?:catalog-|order-)?actions)$/,
      },
      (args) => {
        if (
          /components\/(?:inventar\/(?:inventory-content|order-list-view|order-detail-view|order-create-dialog|use-inventory-editing|use-article-terms)|arbeitsvorlagen\/use-work-template-editor-options)\.tsx?$/.test(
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
        filter: /^(?:@\/lib\/ids\/basket-actions|@\/hooks\/use-realtime-router-refresh|next\/navigation)$/,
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
    // The employee record sections save through their contract's stand-in.
    builder.onResolve({ filter: /^@\/lib\/personnel\/actions$/ }, (args) => {
      if (
        /\/(?:use-(?:work-schedule|employment-condition)-form|personalien-section|work-schedule-section|employment-conditions-section)\.tsx?$/.test(
          args.importer,
        )
      )
        return { path: join(import.meta.dir, 'personnel-terms-service-boundaries.ts') };
    });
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
        args.importer.endsWith('/kalender/calendar-undated.tsx') ||
        args.importer.endsWith('on-call-week-switch.tsx') ||
        args.importer.endsWith('service-case-detail-sections.tsx') ||
        args.importer.endsWith('clients-table.tsx') ||
        args.importer.endsWith('customer-preview.tsx') ||
        args.importer.endsWith('client-offers-section.tsx') ||
        args.importer.endsWith('unified-auftraege-row-cells.tsx') ||
        args.importer.endsWith('billing-row.tsx') ||
        args.importer.endsWith('service-list-rows.tsx') ||
        args.importer.endsWith('/service/maintenance-lists.tsx') ||
        /\/offer(?:s-list|s-rows|-revisions)\.tsx$/.test(args.importer) ||
        args.importer.endsWith('work-handover-next-step.tsx') ||
        args.importer.endsWith('work-handover-record.tsx') ||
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
        args.importer.endsWith('/shared/intent-link.tsx') ||
        args.importer.endsWith('list-figures.tsx') ||
        args.importer.endsWith('list-rows.tsx') ||
        args.importer.endsWith('list-page-frame.tsx') ||
        args.importer.endsWith('invoices-list.tsx') ||
        args.importer.endsWith('list-result-frame.tsx') ||
        args.importer.endsWith('support-queue.tsx') ||
        args.importer.endsWith('record-rows.tsx') ||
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
        args.importer.endsWith('weekly-figures-frame.tsx') ||
        args.importer.endsWith('text-link.tsx') ||
        args.importer.endsWith('entry-details-summary.tsx') ||
        args.importer.endsWith('delete-org-dialog.tsx') ||
        args.importer.endsWith('client-duplicate-matches.tsx') ||
        args.importer.endsWith('standalone-screen.tsx') ||
        args.importer.endsWith('cancelled-checkout.tsx') ||
        args.importer.endsWith('onboarding-choices.tsx') ||
        args.importer.endsWith('join-organization-form.tsx') ||
        args.importer.endsWith('ki-panel.tsx') ||
        args.importer.endsWith('ki-rows.tsx') ||
        args.importer.endsWith('ki-record-list.tsx') ||
        /\/components\/service\/(?:equipment|maintenance-contract)-[^/]+\.tsx$/.test(args.importer)
      )
        return { path: join(import.meta.dir, 'day-view-link-boundary.tsx') };
    });
    builder.onResolve({ filter: /^@\/components\/ui\/date-picker$/ }, (args) => {
      if (
        /\/(client-site-roles-dialog|sickness-report-record-dialog|time-account-date-field)\.tsx$/.test(
          args.importer,
        )
      )
        return { path: join(import.meta.dir, 'missing-date-boundary.tsx') };
    });
    builder.onResolve({ filter: /^@\/lib\/ui\/module-download$/ }, (args) => {
      if (
        args.importer.endsWith('metadata-section.tsx') ||
        args.importer.endsWith('use-job-list-filters.tsx') ||
        args.importer.endsWith('/ui/date-picker.tsx')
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
    builder.onResolve({ filter: /^@\/lib\/(jobs|parking|planning|work-lifecycle)\/actions$/ }, (args) => {
      if (
        args.importer.endsWith('parking-context-dialog.tsx') ||
        args.importer.endsWith('planning-entry-form.tsx') ||
        args.importer.endsWith('planning-occurrence-edit-dialog.tsx') ||
        args.importer.endsWith('use-planning-series-extension.ts') ||
        args.importer.endsWith('use-calendar-visit-writes.ts') ||
        args.importer.endsWith('use-calendar-park-mutations.ts')
      )
        return { path: join(import.meta.dir, 'calendar-views-service-boundaries.tsx') };
    });
    builder.onResolve({ filter: /^next\/navigation$/ }, (args) => {
      if (
        args.importer.endsWith('use-list-navigation.ts') ||
        args.importer.endsWith('maintenance-page-skeleton.tsx') ||
        args.importer.endsWith('maintenance-switch-skeleton.tsx') ||
        args.importer.endsWith('/incoming/values-form.tsx') ||
        args.importer.endsWith('use-document-library-navigation.ts') ||
        args.importer.endsWith('job-event-popover.tsx') ||
        args.importer.endsWith('/shared/intent-link.tsx') ||
        args.importer.endsWith('support-filing-form.tsx') ||
        args.importer.endsWith('support-queue.tsx')
      )
        return { path: join(import.meta.dir, 'list-navigation-service-boundaries.ts') };
    });
    builder.onResolve({ filter: /^next\/navigation$/ }, (args) => {
      if (args.importer.endsWith('/components/settings/accounting-settings.tsx'))
        return { path: join(import.meta.dir, 'list-navigation-service-boundaries.ts') };
    });
    builder.onResolve({ filter: /^@\/lib\/invoices\/(?:open-item-actions|reverse-payment-action)$/ }, () => ({
      path: join(import.meta.dir, 'open-item-service-boundaries.ts'),
    }));
    // „Offene Posten“ runs its real list on the address; the spec plays the other session's writes.
    builder.onResolve(
      { filter: /^(?:next\/navigation|next\/link|@\/hooks\/use-realtime-router-refresh)$/ },
      (args) => {
        if (
          !/\/(?:(?:open-items|incoming|accounting-months|month|handover)-[^/]+|incoming\/(?:record|next-step|credit-dialogs))\.tsx$/.test(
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
    builder.onResolve({ filter: /^@\/lib\/(service-cases|customer-relationships)\/actions$/ }, (args) => {
      if (
        args.importer.endsWith('service-case-evidence-link.tsx') ||
        args.importer.endsWith('service-case-detail-dialogs.tsx')
      )
        return { path: join(import.meta.dir, 'service-evidence-boundaries.ts') };
    });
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
    // The Wartungsvertrag's loading view reads its number from the address.
    builder.onResolve({ filter: /^next\/navigation$/ }, (args) => {
      if (args.importer.endsWith('maintenance-contract-skeleton.tsx'))
        return { path: join(import.meta.dir, 'maintenance-contract-boundaries.tsx') };
    });
    builder.onResolve({ filter: /^@\/lib\/jobs\/instruction-items-actions$/ }, () => ({
      path: join(import.meta.dir, 'instruction-service-boundaries.ts'),
    }));
    // The office job and project pages' own downloads, loaded in the browser.
    builder.onResolve({ filter: /^next\/dynamic$/ }, (args) => {
      if (
        /\/(?:job-detail-content-loader|office-project-loader|work-billing-parties-bare-loader)\.tsx$/.test(
          args.importer,
        )
      )
        return { path: join(import.meta.dir, 'sidebar-fit-service-boundaries.tsx') };
    });
    // The project page's writes: a contract holds the project edit and submits no other.
    builder.onResolve(
      { filter: /^@\/lib\/(?:jobs|projects|qualifications)\/(?:requirement-)?actions$/ },
      (args) => {
        if (
          /\/(?:project-detail-(?:dialogs|metadata-fields)|project-qualification-section)\.tsx$/.test(
            args.importer,
          )
        )
          return { path: join(import.meta.dir, 'office-project-service-boundaries.ts') };
      },
    );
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
    builder.onResolve({ filter: /^\.\/job-material-selection-dialog$/ }, () => ({
      path: join(import.meta.dir, 'material-dialog-boundaries.ts'),
    }));
    builder.onResolve({ filter: /^@\/lib\/inventory\/reservation-actions$/ }, () => ({
      path: join(import.meta.dir, 'material-boundaries.ts'),
    }));
    // The steps' list reads whose saved ticks it may show.
    builder.onResolve(
      {
        filter: /^@\/components\/(?:organization\/organization-context|user\/user-profile-context)$/,
      },
      (args) => {
        if (args.importer.endsWith('use-job-instruction-item-list.ts'))
          return { path: join(import.meta.dir, 'instruction-service-boundaries.ts') };
      },
    );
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
    // The job edit dialog's save, which its focus contract never reaches.
    builder.onResolve({ filter: /^@\/lib\/jobs\/actions$/ }, (args) => {
      if (args.importer.endsWith('use-edit-job-submit.ts'))
        return { path: join(import.meta.dir, 'edit-job-service-boundaries.ts') };
    });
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
    // „Zurückgeben“: a held return, and a router whose refresh the fixture answers.
    builder.onResolve({ filter: /^(?:@\/lib\/invoices\/release-actions|next\/navigation)$/ }, (args) => {
      if (args.importer.endsWith('/invoice-release.tsx') && args.importer.includes('/components/'))
        return { path: join(import.meta.dir, 'invoice-return-service-boundaries.ts') };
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
          /(?:invoice-(?:editor|catalog-line|issue|delivery|delivery-dialogs|number-series|kind-series|cancel|chain|deductions|instalments|prepayment-skonto|fact-link|record|waiting)|invoice-settings-form|invoice-release-setting|release-queue|release-queue-rows|invoices-content)\.tsx$/.test(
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
          /(?:maintenance-(?:billing(?:-dialog)?|content|menu|results)|service-report-list)\.tsx$/.test(
            args.importer,
          ) ||
          /\/(?:use-maintenance-billing|use-client-option)\.ts$/.test(args.importer)
        )
          return { path: join(import.meta.dir, 'maintenance-billing-boundaries.tsx') };
      },
    );
    // A due item's actions, a contract's follow-up, a new plan and a new contract wait at the write gate.
    builder.onResolve({ filter: /^@\/lib\/(?:maintenance|customer-relationships)\/actions$/ }, (args) => {
      if (
        args.importer.endsWith('maintenance-due-action-state.ts') ||
        /(?:use-maintenance-(?:coverage|plan)-form\.ts|maintenance-plan-(?:contract|action)-dialog\.tsx)$/.test(
          args.importer,
        ) ||
        args.importer.endsWith('maintenance-coverage-follow-up-dialog.tsx')
      )
        return { path: join(import.meta.dir, 'maintenance-dialog-boundaries.tsx') };
    });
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
        /components\/settings\/(profile-settings-form|use-profile-avatar-upload)\.tsx?$/.test(args.importer)
      )
        return { path: join(import.meta.dir, 'profile-settings-boundaries.tsx') };
    });
    // Einstellungen → Organisation saves through a held stand-in; no contract deletes.
    builder.onResolve({ filter: /^@\/lib\/org\/(settings|delete)-actions?$/ }, (args) => {
      if (
        /components\/(settings\/organization-settings-form|org\/delete-org-dialog)\.tsx$/.test(args.importer)
      )
        return { path: join(import.meta.dir, 'organization-settings-service-boundaries.ts') };
    });
    // The completed visits' list files and opens reports; its contract does neither.
    builder.onResolve({ filter: /^@\/lib\/(?:service-reports|documents)\/actions$/ }, (args) => {
      if (args.importer.endsWith('service-report-list.tsx'))
        return { path: join(import.meta.dir, 'service-report-delivery-boundaries.tsx') };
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
    builder.onResolve({ filter: /^@\/lib\/accounting\/month-actions$/ }, () => ({
      path: join(import.meta.dir, 'accounting-month-boundaries.ts'),
    }));
    builder.onResolve(
      {
        filter:
          /^@\/lib\/(?:settings\/(accounting-actions|customer-number-actions)|accounting\/handover-actions)$/,
      },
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
    builder.onResolve({ filter: /^(?:@\/lib\/invoices\/billing-step-actions|next\/navigation)$/ }, (args) => {
      if (/invoice-from-(?:work|step)-button\.tsx$/.test(args.importer))
        return { path: join(import.meta.dir, 'work-invoice-from-remaining-service-boundaries.ts') };
    });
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
    builder.onResolve({ filter: /^@\/components\/auftraege\/work-pack\/today-refresh-on-start$/ }, (args) => {
      if (args.importer.endsWith('worker-start.tsx'))
        return { path: join(import.meta.dir, 'worker-start-service-boundaries.ts') };
    });
    builder.onResolve({ filter: /^next\/link$/ }, (args) => {
      if (
        args.importer.endsWith('shared/section.tsx') ||
        args.importer.endsWith('shared/list-day.tsx') ||
        args.importer.endsWith('shared/list-day-visit.tsx')
      )
        return { path: join(import.meta.dir, 'prefetch-link-boundary.tsx') };
    });
    // The pathname of the `(auth)` layout's landing wipe, moved by the spec.
    builder.onResolve({ filter: /^next\/navigation$/ }, (args) => {
      if (args.importer.endsWith('today-landing-wipe.tsx'))
        return { path: join(import.meta.dir, 'today-landing-boundaries.ts') };
    });
    // The profile and memberships the start page refresh fixtures read in the browser.
    builder.onResolve({ filter: /^@\/lib\/supabase\/client$/ }, (args) => {
      if (
        args.importer.endsWith('user-profile-provider.tsx') ||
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
    builder.onResolve({ filter: /^\.\/time-correction-requests$/ }, (args) => {
      if (args.importer.endsWith('zeiterfassung-lazy-sections.tsx'))
        return { path: join(import.meta.dir, 'lazy-correction-service-boundaries.tsx') };
    });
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
    // The logins of Einstellungen → Großhändler wait there as well.
    builder.onResolve({ filter: /^@\/lib\/wholesaler-access\/connection-actions$/ }, () => ({
      path: join(import.meta.dir, 'wholesaler-settings-service-boundaries.ts'),
    }));
    // So do the actions of Einstellungen → Abonnement & Abrechnung, whose next payment the spec sets.
    builder.onResolve({ filter: /^@\/lib\/werkflow-billing\/billing-(?:actions|page)$/ }, () => ({
      path: join(import.meta.dir, 'billing-settings-service-boundaries.ts'),
    }));
    // The writes of Einstellungen → Mitarbeiter wait there too, and its refresh names its tables.
    builder.onResolve(
      {
        filter:
          /^@\/(?:lib\/responsibilities\/actions|lib\/personnel\/onboarding-actions|hooks\/use-realtime-router-refresh)$/,
      },
      (args) => {
        if (/components\/settings\/(?:use-)?(?:responsibility|personnel)-[a-z-]+\.tsx?$/.test(args.importer))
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
          /manual-entry-(?:copy\.ts|form-content\.tsx)$|use-manual-entry-form-submit\.ts$/.test(args.importer)
        )
          return { path: join(import.meta.dir, 'manual-entry-service-boundaries.ts') };
      },
    );
    // Its button's download and that of the Parkplatz context wait for the spec, and its clock only
    // counts the reads after a save.
    builder.onResolve({ filter: /^@\/components\/(?:clock-state-context|shared\/lazy-dialog)$/ }, (args) => {
      if (/(?:manual-entry-button\.tsx|parking-context-dialog-lazy\.ts)$/.test(args.importer))
        return { path: join(import.meta.dir, 'manual-entry-button-boundaries.ts') };
    });
    builder.onResolve({ filter: /^@\/lib\/data\/background-read-client$/ }, (args) => ({
      path: args.importer.endsWith('use-maintenance-billing.ts')
        ? join(repository, 'lib/data/background-read-client.ts')
        : join(
            import.meta.dir,
            args.importer.endsWith('work-list-preview.tsx') ||
              args.importer.endsWith('use-edit-project-form.ts') ||
              args.importer.endsWith('use-create-job-project-link.ts') ||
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
        filter: /^@\/lib\/personnel\/(?:lifecycle|onboarding|document-download|handover|school-day)-actions$/,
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
          /^(next\/navigation|@\/lib\/(dispatch\/actions|settings\/email-change-actions|time-tracking\/(?:clock-state|entry-block|entry-write|review)-actions|inventory\/(?:material-use-|transfer-)?actions|supabase\/client))$/,
      },
      () => ({
        path: join(import.meta.dir, 'service-boundaries.ts'),
      }),
    );
    // Next's own link reads the build's environment as it loads, so one import of it leaves the whole
    // fixture white. Every link without a stand-in above is a plain anchor; it needs no entry there.
    builder.onResolve({ filter: /^next\/link$/ }, () => ({
      path: join(import.meta.dir, 'day-view-link-boundary.tsx'),
    }));
    builder.onResolve(
      {
        filter: /(^server-only$|supabase\/(admin|server|service-role))/,
      },
      (args) => {
        throw new Error(`Server dependency must never enter the UI fixture: ${args.path}`);
      },
    );
  },
};
