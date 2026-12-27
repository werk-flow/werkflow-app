import { SERVICE_DIALOG_INVENTORY } from './service-dialog-inventory';
import type { InventoriedRoute, SurfaceRole } from './mobile-route-inventory';

// Each dialog, confirmation or sheet in lib/ui/dialog-discovery.ts needs a file#Owner|title key and an audit or reason.
// Open by keyboard at 1280 px, measure at 1280, 768 and 375 px, run axe in both themes, check Tab order and Escape without saving.
// dialog-inventory.test.ts rejects missing or stale entries and unaudited create or edit dialogs.
// tests/audit/support/dialog-openers.ts checks at compile time that every opener id has an implementation.
type DialogAudit = {
  route: InventoriedRoute;
  role: SurfaceRole;
  /** The opener in `tests/audit/support/dialog-openers.ts`, named `<area>.<dialog>`. */
  opener: string;
  /** The dialog's own tabs by their `value`, opened and measured one after another. */
  tabs?: readonly string[];
};

// Skip only dialogs the audit world cannot open. Supply any data or server warning needed to reach the others.
type DialogSkipReason =
  /** It renders only on a page outside the app shell and the route inventory. */
  | 'outside-inventoried-pages'
  /** It is a placeholder whose open state is always false. */
  | 'never-opens'
  /** It renders only in an organization released for WerkFlow KI, which the audit world's is not. */
  | 'released-organization-only';

export type DialogInventoryEntry =
  | { audits: readonly DialogAudit[] }
  | { skip: DialogSkipReason; note: string };

export const DIALOG_INVENTORY = {
  'components/shared/dialog-loading-shell.tsx#DialogLoadingShell|Formular wird geladen': {
    audits: [{ route: '/auftraege', role: 'admin', opener: 'work.loading' }],
  },
  "components/clock-fab.tsx#ClockFAB|{isClockedIn ? 'Laufende Zeiterfassung' : 'Zeiterfassung starten'}": {
    audits: [
      { route: '/dashboard', role: 'employee', opener: 'field.clock' },
      // The same sheet while the phone holds a time event the server refused.
      { route: '/dashboard', role: 'employee', opener: 'field.clock-unsent' },
    ],
  },
  'components/clock-unsent-events.tsx#DeleteUnsentDialog|Nicht übertragene Zeiten löschen?': {
    audits: [{ route: '/dashboard', role: 'employee', opener: 'field.unsent-delete' }],
  },
  'components/shared/unsent-work-prompt.tsx#UnsentWorkDialog|Noch nicht übertragen': {
    audits: [{ route: '/dashboard', role: 'employee', opener: 'field.unsent-work' }],
  },
  'components/shared/unsent-work-prompt.tsx#DiscardConfirmation|Nicht Übertragenes verwerfen?': {
    audits: [{ route: '/dashboard', role: 'employee', opener: 'field.unsent-discard' }],
  },
  'components/angebote/create-offer-dialog.tsx#CreateOfferDialog|Angebot anlegen': {
    audits: [{ route: '/angebote', role: 'admin', opener: 'commercial.offer' }],
  },
  'components/angebote/offer-header-dialog.tsx#OfferHeaderDialog|Angebotskopf bearbeiten': {
    audits: [{ route: '/angebote/[offerId]', role: 'admin', opener: 'commercial.offer-header' }],
  },
  'components/angebote/offer-sending.tsx#OfferPreviewDialog|Vorschau {offer.offerNumber}': {
    audits: [{ route: '/angebote/[offerId]', role: 'admin', opener: 'commercial.offer-preview' }],
  },
  'components/angebote/offer-revision-start.tsx#StartOfferRevisionButton|{`Revision ${next} bearbeiten?`}': {
    audits: [{ route: '/angebote/[offerId]', role: 'admin', opener: 'commercial.offer-revision' }],
  },
  'components/angebote/offer-acceptance-dialog.tsx#AcceptOfferDialog|Annahme von Revision {opened.revision.revision} erfassen':
    {
      audits: [{ route: '/angebote/[offerId]', role: 'admin', opener: 'commercial.offer-acceptance' }],
    },
  'components/angebote/offer-decision-reason.tsx#OfferReasonDialog|{STEPS[step].title}': {
    audits: [
      { route: '/angebote/[offerId]', role: 'admin', opener: 'commercial.offer-rejection' },
      { route: '/angebote/[offerId]', role: 'admin', opener: 'commercial.offer-withdrawal' },
      { route: '/angebote/[offerId]', role: 'admin', opener: 'commercial.offer-acceptance-withdrawal' },
    ],
  },
  'components/angebote/offer-conversion-dialog.tsx#OfferConversionDialog|In Arbeit übernehmen': {
    audits: [{ route: '/angebote/[offerId]', role: 'admin', opener: 'commercial.offer-conversion' }],
  },
  'components/rechnungen/create-invoice-dialog.tsx#CreateInvoiceDialog|Rechnung erstellen': {
    audits: [{ route: '/rechnungen', role: 'admin', opener: 'commercial.invoice' }],
  },
  'components/rechnungen/invoice-header.tsx#DeleteInvoiceDraftButton|{`Entwurf für „${invoice.client.name}“ löschen?`}':
    {
      audits: [{ route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-delete' }],
    },
  'components/rechnungen/invoice-delivery-dialogs.tsx#SendInvoiceEmailDialog|Rechnung per E-Mail senden': {
    audits: [{ route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-send' }],
  },
  'components/rechnungen/invoice-delivery-dialogs.tsx#ManualDeliveryDialog|Als manuell versendet markieren': {
    audits: [{ route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-sent-manually' }],
  },
  'components/rechnungen/invoice-cancel.tsx#CancelInvoiceDialog|{copy.title(invoice.invoiceNumber)}': {
    audits: [
      { route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-cancel' },
      { route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-correct' },
    ],
  },
  "components/rechnungen/invoice-issue.tsx#IssueInvoiceButton|{releasing ? 'Rechnung freigeben und ausstellen?' : 'Rechnung ausstellen?'}":
    {
      audits: [
        { route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-issue' },
        { route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-release' },
      ],
    },
  'components/rechnungen/invoice-release.tsx#ReturnInvoiceDialog|Rechnung zurückgeben?': {
    audits: [{ route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-return' }],
  },
  "components/rechnungen/release-queue.tsx#BatchReleaseButton|{batch.length === 1 ? 'Eine Rechnung freigeben?' : `${batch.length} Rechnungen freigeben?`}":
    {
      audits: [{ route: '/rechnungen/freigabe', role: 'admin', opener: 'commercial.invoice-batch-release' }],
    },
  "components/angebote/leistungen/leistung-dialog.tsx#LeistungDialog|{entry ? 'Leistung bearbeiten' : 'Leistung anlegen'}":
    {
      audits: [{ route: '/angebote/leistungen', role: 'admin', opener: 'commercial.leistung' }],
    },
  "components/angebote/textbausteine/textbaustein-dialog.tsx#TextBlockDialog|{entry ? 'Textbaustein bearbeiten' : 'Textbaustein anlegen'}":
    {
      audits: [{ route: '/angebote/textbausteine', role: 'admin', opener: 'commercial.textbaustein' }],
    },
  "components/angebote/leistungspakete/leistungspaket-dialog.tsx#PackageDialog|{entry ? 'Leistungspaket bearbeiten' : 'Leistungspaket anlegen'}":
    {
      audits: [{ route: '/angebote/leistungspakete', role: 'admin', opener: 'commercial.leistungspaket' }],
    },
  'components/angebote/leistungen/leistung-price-dialog.tsx#LeistungPriceDialog|Preise von „ {entry.name} “':
    {
      audits: [{ route: '/angebote/leistungen', role: 'admin', opener: 'commercial.leistung-prices' }],
    },
  'components/problem-reports/problem-report-dialog.tsx#ProblemReportDialog|Problem melden': {
    audits: [
      { route: '/dashboard', role: 'employee', opener: 'reports.field' },
      { route: '/auftraege', role: 'admin', opener: 'reports.office' },
    ],
  },
  'components/problem-reports/screenshot-redaction-view.tsx#ScreenshotRedactionView|Screenshot schwärzen': {
    audits: [
      { route: '/dashboard', role: 'employee', opener: 'reports.redaction-field' },
      { route: '/auftraege', role: 'admin', opener: 'reports.redaction-office' },
    ],
  },
  'components/job-picker-modal.tsx#JobPickerModal|{title}': {
    audits: [{ route: '/dashboard', role: 'employee', opener: 'field.job-picker' }],
  },
  'components/automationen/photo-link-dialog.tsx#NewPhotoLinkDialog|Neuer Link': {
    audits: [{ route: '/automationen', role: 'admin', opener: 'settings.photo-link' }],
  },
  'components/automationen/photo-link-dialog.tsx#PhotoLinkDialog|{`Link für ${name}`}': {
    audits: [{ route: '/automationen', role: 'admin', opener: 'settings.photo-link-reminder' }],
  },
  'components/automationen/photo-link-dialog.tsx#AskCustomerDialog|Noch etwas anfordern': {
    audits: [{ route: '/automationen/[caseId]', role: 'admin', opener: 'settings.photo-case-ask' }],
  },
  'components/automationen/case-open-request.tsx#OpenRequest|Anforderung zurücknehmen?': {
    audits: [{ route: '/automationen/[caseId]', role: 'admin', opener: 'settings.photo-case-withdraw' }],
  },
  "components/automationen/delete-photo-case-dialog.tsx#DeletePhotoCaseDialog|{`${sent ? 'Anfrage von' : 'Link für'} „${photoCase.customerName}“ löschen?`}":
    {
      audits: [
        { route: '/automationen', role: 'admin', opener: 'settings.photo-case-delete' },
        { route: '/automationen/[caseId]', role: 'admin', opener: 'settings.photo-case-page-delete' },
      ],
    },
  'components/ki/ki-planning-dialog.tsx#KiPlanningDialog|Termin planen': {
    skip: 'released-organization-only',
    note: 'The audit organization has no WerkFlow KI. The chat contract opens the planning form for a saved job result and saves a changed selection.',
  },
  'components/ki/ki-panel.tsx#KiPanel|{AI_PRODUCT_NAME}': {
    skip: 'released-organization-only',
    note: 'The job pages render „Mit KI zusammenfassen“ only in a released organization; the E5 journey (tests/golden/e5.spec.ts) opens the panel there on a computer and at 375 px, where it checks the full-screen sheet, sideways overflow, Escape with focus back on the button and the keyboard reopen.',
  },
  'components/manual-entry-dialog.tsx#ManualEntryDialog|{title}': {
    audits: [
      { route: '/zeiterfassung', role: 'admin', opener: 'time.manual-entry' },
      { route: '/zeiterfassung', role: 'employee', opener: 'field.manual-entry' },
    ],
  },
  "components/time-activity-dialog.tsx#TimeActivityDialogForm|{state?.isClockedIn ? 'Aktivität wechseln' : 'Aktivität wählen'}":
    {
      audits: [{ route: '/dashboard', role: 'employee', opener: 'field.time-activity' }],
    },
  'components/anfragen/attach-request-dialog.tsx#AttachDialog|Zu bestehender Arbeit hinzufügen': {
    audits: [{ route: '/anfragen/[requestId]', role: 'admin', opener: 'requests.attach-to-work' }],
  },
  'components/auftraege/shared/work-billing-parties-dialog.tsx#WorkBillingPartiesForm|Auftraggeber und Rechnungsempfänger':
    {
      audits: [{ route: '/anfragen/[requestId]', role: 'admin', opener: 'requests.billing-parties' }],
    },
  'components/anfragen/close-request-dialog.tsx#CloseRequestDialog|Anfrage ohne Auftrag schließen': {
    audits: [{ route: '/anfragen/[requestId]', role: 'admin', opener: 'requests.close' }],
  },
  'components/anfragen/convert-request-dialog.tsx#ConvertRequestDialog|Anfrage umwandeln': {
    audits: [
      {
        route: '/anfragen/[requestId]',
        role: 'admin',
        opener: 'requests.convert',
        tabs: ['job', 'project', 'offer'],
      },
    ],
  },
  'components/anfragen/convert-request-to-service-dialog.tsx#ConvertRequestToServiceDialog|Anfrage als Servicefall übernehmen?':
    {
      audits: [{ route: '/anfragen/[requestId]', role: 'admin', opener: 'requests.convert-to-service' }],
    },
  'components/anfragen/create-request-dialog.tsx#RequestCaptureDialog|Neue Anfrage erfassen': {
    audits: [{ route: '/anfragen', role: 'admin', opener: 'requests.create' }],
  },
  'components/anfragen/edit-request-dialog.tsx#EditRequestDialog|Anfrage bearbeiten': {
    audits: [{ route: '/anfragen/[requestId]', role: 'admin', opener: 'requests.edit' }],
  },
  'components/anfragen/match-request-dialog.tsx#MatchRequestDialog|Kunden zuordnen': {
    audits: [{ route: '/anfragen/[requestId]', role: 'admin', opener: 'requests.assign-customer' }],
  },
  'components/arbeitsvorlagen/apply-work-template-dialog.tsx#ApplyWorkTemplateDialog|Arbeitsvorlage anwenden':
    {
      audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'templates.apply' }],
    },
  'components/arbeitsvorlagen/create-work-template-dialog.tsx#CreateTemplateDialog|Arbeitsvorlage erstellen':
    {
      audits: [{ route: '/arbeitsvorlagen', role: 'admin', opener: 'templates.create' }],
    },
  'components/arbeitsvorlagen/work-template-capabilities-editor.tsx#CreateCapabilityDialog|Qualifikation erstellen':
    {
      audits: [{ route: '/arbeitsvorlagen', role: 'admin', opener: 'templates.create-capability' }],
    },
  'components/arbeitsvorlagen/work-template-editor-dialog.tsx#TemplateEditorDialog|Arbeitsvorlage': {
    skip: 'never-opens',
    note: 'The closed placeholder the editor renders while no draft is loaded; its open state is always false, so no user can see it.',
  },
  'components/arbeitsvorlagen/work-template-editor-dialog.tsx#TemplateEditorDialog|{editable ? `Entwurf · Version ${detail.versionNumber}` : `${detail.name} · Version ${detail.versionNumber}`}':
    {
      audits: [{ route: '/arbeitsvorlagen', role: 'admin', opener: 'templates.editor' }],
    },
  'components/arbeitsvorlagen/work-template-materials-editor.tsx#CreateMaterialDialog|Artikel erstellen': {
    audits: [{ route: '/arbeitsvorlagen', role: 'admin', opener: 'templates.create-material' }],
  },
  'components/dokumente/attach-document-dialog.tsx#AttachDocumentDialog|Vorhandenes Dokument verknüpfen': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'documents.attach' }],
  },
  'components/dokumente/contextual-documents-delete-dialog.tsx#ContextualDocumentsDeleteDialog|Datei in Papierkorb verschieben?':
    {
      audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'documents.contextual-delete' }],
    },
  'components/dokumente/contextual-documents-rename-dialog.tsx#ContextualDocumentsRenameDialog|Datei umbenennen':
    {
      audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'documents.contextual-rename' }],
    },
  'components/dokumente/document-confirm-dialog.tsx#DocumentConfirmDialog|{confirmDialog?.title}': {
    audits: [{ route: '/dokumente', role: 'admin', opener: 'documents.confirm' }],
  },
  'components/dokumente/document-details-dialog.tsx#DocumentDetailsDialog|Dateidetails': {
    audits: [{ route: '/dokumente', role: 'admin', opener: 'documents.details' }],
  },
  'components/dokumente/document-link-dialog.tsx#DocumentLinkDialog|Verknüpfungen verwalten': {
    audits: [{ route: '/dokumente', role: 'admin', opener: 'documents.link' }],
  },
  'components/dokumente/document-move-destination-dialog.tsx#MoveDestinationDialog|{title}': {
    audits: [{ route: '/dokumente', role: 'admin', opener: 'documents.move' }],
  },
  "components/dokumente/document-name-dialogs.tsx#DocumentRenameDialog|{renameDialog?.kind === 'folder' ? 'Ordner umbenennen' : 'Datei umbenennen'}":
    {
      audits: [{ route: '/dokumente', role: 'admin', opener: 'documents.rename' }],
    },
  'components/dokumente/document-name-dialogs.tsx#DocumentCreateFolderDialog|Ordner erstellen': {
    audits: [{ route: '/dokumente', role: 'admin', opener: 'documents.create-folder' }],
  },
  'components/dokumente/document-upload-dialog.tsx#DocumentUploadDialog|{title}': {
    audits: [{ route: '/dokumente', role: 'admin', opener: 'documents.upload' }],
  },
  "components/dokumente/document-viewer-dialog.tsx#DocumentViewerDialog|{document?.displayName ?? 'Dokument'}":
    {
      audits: [{ route: '/dokumente', role: 'admin', opener: 'documents.viewer' }],
    },
  // Its preview needs the private reader, which no audit world carries; the
  // component stand (tests/ui-contracts/wholesaler-import.spec.ts) renders it.
  'components/inventar/wholesaler-import-dialog.tsx#WholesalerImportDialog|Großhandel importieren': {
    audits: [{ route: '/inventar', role: 'admin', opener: 'inventory.wholesaler-import' }],
  },
  'components/inventar/omd-refresh-dialog.tsx#OmdRefreshDialog|Preise vom Großhandel holen': {
    audits: [{ route: '/inventar', role: 'admin', opener: 'inventory.omd-refresh' }],
  },
  'components/inventar/inventory-import-dialog.tsx#ImportDialog|CSV importieren': {
    audits: [
      { route: '/inventar', role: 'admin', opener: 'inventory.import' },
      { route: '/inventar', role: 'admin', opener: 'inventory.import-preview' },
      { route: '/inventar', role: 'admin', opener: 'inventory.import-result' },
      { route: '/inventar', role: 'admin', opener: 'inventory.import-repeat' },
      { route: '/inventar', role: 'admin', opener: 'inventory.import-empty-file' },
      { route: '/inventar', role: 'admin', opener: 'inventory.import-read-failure' },
    ],
  },
  "components/inventar/inventory-item-dialog.tsx#ItemDialog|{form.id ? 'Artikel bearbeiten' : 'Artikel anlegen'}":
    {
      audits: [
        { route: '/inventar', role: 'admin', opener: 'inventory.item' },
        {
          route: '/inventar',
          role: 'admin',
          opener: 'inventory.item-edit',
          tabs: ['stammdaten', 'lieferanten', 'preise'],
        },
        { route: '/inventar', role: 'admin', opener: 'inventory.item-suppliers' },
        { route: '/inventar', role: 'admin', opener: 'inventory.item-prices' },
      ],
    },
  "components/inventar/article-supplier-dialog.tsx#ArticleSupplierDialog|{reference ? 'Lieferant bearbeiten' : 'Lieferant hinzufügen'}":
    {
      audits: [{ route: '/inventar', role: 'admin', opener: 'inventory.article-supplier' }],
    },
  'components/inventar/article-suppliers-panel.tsx#RemoveSupplierDialog|Lieferant „ {name} “ entfernen?': {
    audits: [{ route: '/inventar', role: 'admin', opener: 'inventory.article-supplier-remove' }],
  },
  'components/inventar/inventory-transfer-dialog.tsx#InventoryTransferDialog|Bestand umlagern': {
    audits: [{ route: '/inventar', role: 'admin', opener: 'inventory.transfer' }],
  },
  'components/inventar/inventory-location-dialog.tsx#LocationDialog|Lager anlegen': {
    audits: [{ route: '/inventar', role: 'admin', opener: 'inventory.location' }],
  },
  'components/inventar/stock-count-view.tsx#DiscardCount|Zählung verwerfen?': {
    audits: [
      { route: '/inventar/zaehlung/[countId]', role: 'admin', opener: 'inventory.stock-count-discard' },
    ],
  },
  'components/inventar/ids-shop-dialog.tsx#IdsShopDialog|Im Shop bestellen': {
    audits: [{ route: '/inventar', role: 'admin', opener: 'inventory.ids-shop' }],
  },
  'components/inventar/order-create-dialog.tsx#PurchaseOrderCreateDialog|': {
    audits: [{ route: '/inventar', role: 'admin', opener: 'inventory.order-create' }],
  },
  'components/inventar/goods-receipt-dialog.tsx#GoodsReceiptDialog|': {
    audits: [{ route: '/inventar/bestellungen/[orderId]', role: 'admin', opener: 'inventory.goods-receipt' }],
  },
  'components/inventar/order-detail-view.tsx#CancelOrder|{`Bestellung „${orderTitle(order)}“ stornieren?`}': {
    audits: [{ route: '/inventar/bestellungen/[orderId]', role: 'admin', opener: 'inventory.order-cancel' }],
  },
  'components/inventar/ids-basket-takeover.tsx#DiscardBasket|Warenkorb verwerfen?': {
    audits: [
      { route: '/inventar/warenkoerbe/[basketId]', role: 'admin', opener: 'inventory.ids-basket-discard' },
    ],
  },
  'components/inventar/inventory-stock-adjustment-dialog.tsx#StockAdjustmentDialog|Bestand ändern': {
    audits: [{ route: '/inventar', role: 'admin', opener: 'inventory.stock-adjustment' }],
  },
  'components/inventar/job-material-selection-dialog.tsx#MaterialSelectionDialog|{title}': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'inventory.job-materials' }],
  },
  'components/inventar/location-select-with-create.tsx#CreateLocationDialog|Lager erstellen': {
    audits: [{ route: '/inventar', role: 'admin', opener: 'inventory.create-location' }],
  },
  'components/inventar/supplier-quick-create-dialog.tsx#SupplierQuickCreateDialog|Neuen Lieferanten anlegen':
    {
      audits: [{ route: '/inventar', role: 'admin', opener: 'inventory.create-supplier' }],
    },
  'components/kalender/calendar-entry-dialog.tsx#CalendarEntryDialog|Kalendereintrag erstellen': {
    audits: [
      {
        route: '/kalender',
        role: 'admin',
        opener: 'calendar.entry-create',
        tabs: ['planning', 'job', 'entry'],
      },
    ],
  },
  'components/kalender/calendar-time-correction-dialog.tsx#CalendarTimeCorrectionDialog|Arbeitszeit korrigieren':
    {
      audits: [{ route: '/kalender', role: 'admin', opener: 'calendar.time-correction' }],
    },
  'components/kalender/dispatch-issue-dialog.tsx#DispatchIssueDialog|Einsatz senden': {
    audits: [{ route: '/kalender', role: 'admin', opener: 'calendar.dispatch-issue' }],
  },
  'components/kalender/dispatch-panel-commitment-dialog.tsx#CommitmentDialog|Kundenzusage erfassen': {
    audits: [{ route: '/kalender', role: 'admin', opener: 'calendar.dispatch-commitment' }],
  },
  'components/kalender/dispatch-panel-reason-dialog.tsx#DispatchReasonDialog|{title}': {
    audits: [{ route: '/kalender', role: 'admin', opener: 'calendar.dispatch-reason' }],
  },
  'components/kalender/dispatch-panel.tsx#DispatchPanel|Verschiebung prüfen': {
    audits: [{ route: '/kalender', role: 'admin', opener: 'calendar.dispatch-review' }],
  },
  'components/kalender/entry-details-dialog.tsx#EntryDetailsDialog|Eintrag Details': {
    audits: [{ route: '/kalender', role: 'admin', opener: 'calendar.entry-details' }],
  },
  'components/kalender/entry-details-footer-actions.tsx#EntryDetailsManageActions|Arbeitsblock löschen?': {
    audits: [{ route: '/kalender', role: 'admin', opener: 'calendar.entry-delete' }],
  },
  'components/kalender/parking-context-dialog.tsx#ParkingContextDialog|Parkplatz-Kontext': {
    audits: [{ route: '/kalender', role: 'admin', opener: 'calendar.parking-context' }],
  },
  'components/kalender/planning-occurrence-edit-dialog.tsx#PlanningOccurrenceEditDialog|Geplanten Termin bearbeiten':
    {
      audits: [{ route: '/kalender', role: 'admin', opener: 'calendar.occurrence-edit' }],
    },
  'components/kalender/planning-warning-dialog.tsx#PlanningWarningDialog|Planungshinweise prüfen': {
    audits: [{ route: '/kalender', role: 'admin', opener: 'calendar.planning-warning' }],
  },
  'components/kalender/schedule-parked-dialog.tsx#ScheduleParkedDialog|Auftrag einplanen': {
    audits: [{ route: '/kalender', role: 'admin', opener: 'calendar.schedule-parked' }],
  },
  'components/kunden/client-removal-dialog.tsx#ClientRemovalDialog|{title}': {
    audits: [
      { route: '/kunden', role: 'admin', opener: 'customers.list-delete' },
      { route: '/kunden', role: 'admin', opener: 'customers.list-archive' },
      { route: '/kunden/[clientId]', role: 'admin', opener: 'customers.delete' },
      { route: '/kunden/[clientId]', role: 'admin', opener: 'customers.archive' },
    ],
  },
  "components/kunden/client-contact-dialog.tsx#ClientContactDialog|{contactDialog?.contactId ? 'Ansprechpartner bearbeiten' : 'Ansprechpartner hinzufügen'}":
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.contact' }],
    },
  "components/kunden/client-site-dialog.tsx#ClientSiteDialog|{siteDialog?.siteId ? 'Einsatzort bearbeiten' : 'Einsatzort hinzufügen'}":
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.site' }],
    },
  "components/kunden/client-condition-dialog.tsx#ClientConditionDialog|{newest ? 'Konditionen ändern' : 'Konditionen festlegen'}":
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.conditions' }],
    },
  'components/kunden/client-payment-terms-section.tsx#PaymentTermsDialog|Zahlungsbedingungen': {
    audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.payment-terms' }],
  },
  'components/kunden/client-site-roles-dialog.tsx#ClientSiteRolesDialog|Rollen am Einsatzort': {
    audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.site-roles' }],
  },
  'components/kunden/communication-preference-dialog.tsx#CommunicationPreferenceDialog|Kontaktpräferenz festhalten':
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.preference' }],
    },
  'components/kunden/communication-settings-dialog.tsx#CommunicationSettingsDialog|Allgemeine Kontaktvorgaben':
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.communication-settings' }],
    },
  "components/search/global-search-dialog.tsx#GlobalSearchDialog|{scope === 'chats' ? 'Chats durchsuchen' : 'Suchen'}":
    {
      audits: [
        { route: '/kunden', role: 'admin', opener: 'customers.search-office' },
        { route: '/dashboard', role: 'employee', opener: 'customers.search-field' },
      ],
    },
  'components/kunden/create-client-dialog.tsx#CreateClientDialog|Neuen Kunden anlegen': {
    audits: [{ route: '/kunden', role: 'admin', opener: 'customers.create' }],
  },
  "components/kunden/customer-follow-up-dialog.tsx#CustomerFollowUpDialog|{followUpDraft?.id ? 'Nachfassaktion bearbeiten' : 'Nachfassaktion anlegen'}":
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.follow-up' }],
    },
  'components/kunden/edit-client-dialog.tsx#EditClientDialog|Kunde bearbeiten': {
    audits: [{ route: '/kunden', role: 'admin', opener: 'customers.edit' }],
  },
  'components/kunden/use-communication-contact-guard.tsx#useCommunicationContactGuard|Kontaktvorgabe prüfen':
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.contact-guard' }],
    },
  'components/mitarbeiter/create-personnel-dialog.tsx#CreatePersonnelDialog|Personalakte anlegen': {
    audits: [{ route: '/mitarbeiter', role: 'admin', opener: 'people.create-personnel' }],
  },
  "components/mitarbeiter/employment-condition-dialog.tsx#EmploymentConditionDialog|{condition ? 'Kondition bearbeiten' : 'Kondition hinzufügen'}":
    {
      audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.condition' }],
    },
  'components/mitarbeiter/invite-actions-menu-dialogs.tsx#InviteCancelConfirmDialog|Einladung stornieren?': {
    audits: [{ route: '/mitarbeiter', role: 'admin', opener: 'people.invite-cancel' }],
  },
  'components/mitarbeiter/invite-actions-menu-dialogs.tsx#InviteDeleteConfirmDialog|Einladung löschen?': {
    audits: [{ route: '/mitarbeiter', role: 'admin', opener: 'people.invite-delete' }],
  },
  'components/mitarbeiter/invite-dialog.tsx#InviteDialog|Mitarbeiter einladen': {
    audits: [{ route: '/mitarbeiter', role: 'admin', opener: 'people.invite' }],
  },
  "components/mitarbeiter/member-actions-menu-remove-dialog.tsx#MemberRemoveConfirmDialog|{removalBlockedMessage ? 'Mitglied kann noch nicht entfernt werden' : 'Mitglied entfernen?'}":
    {
      audits: [{ route: '/mitarbeiter', role: 'admin', opener: 'people.member-remove' }],
    },
  'components/mitarbeiter/role-escalation-confirm-dialog.tsx#RoleEscalationConfirmDialog|{copy.title}': {
    audits: [{ route: '/mitarbeiter', role: 'admin', opener: 'people.member-role-escalation' }],
  },
  'components/mitarbeiter/personnel-invite-dialog.tsx#PersonnelInviteDialog|{`Zugang für ${personName} einladen`}':
    {
      audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.personnel-invite' }],
    },
  'components/mitarbeiter/personnel-lifecycle-onboarding-dialogs.tsx#PersonnelLifecyclePlanDialog|Onboardingplan anlegen':
    {
      audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.onboarding-plan' }],
    },
  'components/mitarbeiter/personnel-lifecycle-onboarding-dialogs.tsx#PersonnelLifecycleRequirementDialog|Anforderung ergänzen':
    {
      audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.onboarding-requirement' }],
    },
  'components/mitarbeiter/personnel-lifecycle-handover.tsx#PersonnelLifecycleHandoverDialog|Offene Arbeit übergeben':
    {
      audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.lifecycle-handover' }],
    },
  'components/mitarbeiter/personnel-lifecycle-section.tsx#PersonnelLifecycleSection|Organisationszugang steuern':
    {
      audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.lifecycle-access' }],
    },
  'components/mitarbeiter/personnel-lifecycle-section.tsx#PersonnelLifecycleSection|Beschäftigungsübergang erfassen':
    {
      audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.lifecycle-transition' }],
    },
  'components/mitarbeiter/personnel-lifecycle-section.tsx#PersonnelLifecycleUploadDialog|Geschützte Personalunterlage':
    {
      audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.lifecycle-document' }],
    },
  'components/mitarbeiter/personnel-own-actions-section.tsx#PersonnelEvidenceUploadDialog|Gesundheitsnachweis hochladen':
    {
      audits: [{ route: '/aufgaben', role: 'employee', opener: 'field.evidence-upload' }],
    },
  'components/mitarbeiter/school-day-dialogs.tsx#AddSchoolDayDialog|Berufsschule erfassen': {
    audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.school-day-add' }],
  },
  'components/mitarbeiter/school-day-dialogs.tsx#EndSchoolDayDialog|Enddatum setzen': {
    audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.school-day-end' }],
  },
  'components/mitarbeiter/school-days-section.tsx#CancelSchoolDayDialog|Berufsschule stornieren?': {
    audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.school-day-cancel' }],
  },
  'components/mitarbeiter/sickness-report-correct-dialog.tsx#CorrectSicknessDialog|Krankmeldung korrigieren':
    {
      audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.sickness-correct' }],
    },
  'components/mitarbeiter/sickness-report-manager-dialogs.tsx#ManagerEndDialog|Enddatum setzen': {
    audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.sickness-end' }],
  },
  'components/mitarbeiter/sickness-report-manager-dialogs.tsx#EvidenceDialog|Nachweis verwalten': {
    audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.sickness-evidence' }],
  },
  'components/mitarbeiter/sickness-report-manager-dialogs.tsx#ManagerCancelDialog|Krankmeldung stornieren': {
    audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.sickness-cancel' }],
  },
  'components/mitarbeiter/sickness-report-record-dialog.tsx#RecordSicknessDialog|Krankmeldung erfassen': {
    audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.sickness-record' }],
  },
  'components/mitarbeiter/team-management-dissolve-dialog.tsx#TeamManagementDissolveDialog|Team auflösen?': {
    audits: [{ route: '/mitarbeiter', role: 'admin', opener: 'people.team-dissolve' }],
  },
  'components/mitarbeiter/version-delete-dialog.tsx#VersionDeleteDialog|{title}': {
    audits: [
      { route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.condition-delete' },
      { route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.schedule-delete' },
    ],
  },
  "components/mitarbeiter/work-schedule-dialog.tsx#WorkScheduleDialog|{schedule ? 'Wochenplan bearbeiten' : 'Wochenplan hinzufügen'}":
    {
      audits: [{ route: '/mitarbeiter/[userId]', role: 'admin', opener: 'people.schedule' }],
    },
  'components/onboarding/delete-account-button.tsx#DeleteAccountButton|Konto löschen?': {
    skip: 'outside-inventoried-pages',
    note: 'Opens only on the onboarding start page of a user without an organization, which sits outside the app shell and the route inventory.',
  },
  'components/org/delete-org-dialog.tsx#DeleteOrgDialog|Organisation löschen': {
    audits: [{ route: '/einstellungen/organisation', role: 'admin', opener: 'settings.delete-org' }],
  },
  'components/organization/create-org-dialog.tsx#CreateOrgDialog|Neue Organisation erstellen': {
    audits: [{ route: '/dashboard', role: 'admin', opener: 'settings.create-org' }],
  },
  'components/organization/join-org-dialog.tsx#JoinOrgDialog|Organisation beitreten': {
    audits: [{ route: '/dashboard', role: 'employee', opener: 'settings.join-org' }],
  },
  ...SERVICE_DIALOG_INVENTORY,
  'components/settings/settings-frame.tsx#AreaPicker|{ariaLabel}': {
    audits: [{ route: '/einstellungen/profil', role: 'admin', opener: 'settings.areas' }],
  },
  'components/settings/personnel-onboarding-template-settings.tsx#PersonnelOnboardingTemplateSettings|Onboardingvorlage veröffentlichen':
    {
      audits: [
        { route: '/einstellungen/mitarbeiter', role: 'admin', opener: 'settings.onboarding-template' },
      ],
    },
  'components/settings/billing/billing-subscription-card.tsx#BillingSubscriptionCard|Abo kündigen?': {
    audits: [
      { route: '/einstellungen/abonnement-abrechnung', role: 'admin', opener: 'settings.billing-cancel' },
    ],
  },
  'components/settings/profile-avatar-section.tsx#ProfileAvatarSection|Profilbild anpassen': {
    audits: [{ route: '/einstellungen/profil', role: 'admin', opener: 'settings.avatar' }],
  },
  'components/settings/responsibility-delegation-dialog.tsx#DelegationDialog|Vertretung für {RESPONSIBILITY_LABELS[responsibility]}':
    {
      audits: [{ route: '/einstellungen/mitarbeiter', role: 'admin', opener: 'settings.delegation' }],
    },
  'components/settings/responsibility-settings.tsx#ConfigurationDialog|{RESPONSIBILITY_LABELS[responsibility]} ändern':
    {
      audits: [{ route: '/einstellungen/mitarbeiter', role: 'admin', opener: 'settings.responsibility' }],
    },
  'components/settings/wholesaler-connection-card.tsx#RemoveConnectionButton|{`Zugang zu ${wholesaler.name} entfernen?`}':
    {
      audits: [
        { route: '/einstellungen/grosshaendler', role: 'admin', opener: 'settings.wholesaler-remove' },
      ],
    },
  'components/shared/list-filters.tsx#ListFilterSheet|Filter': {
    skip: 'outside-inventoried-pages',
    note: 'Only the list example in the UI contracts opens this sheet. Register its opener with the first product list.',
  },
  'components/shared/metadata-discard-question.tsx#DiscardQuestion|Ungespeicherte Änderungen verwerfen?': {
    audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'shared.metadata-discard' }],
  },
  'components/shared/metadata-section.tsx#MetadataSection|{pendingSaveConfirmation?.title}': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'shared.metadata-confirm' }],
  },
  'components/zeiterfassung/pending-approvals-header.tsx#PendingApprovalsHeader|Alle Zeiteinträge genehmigen?':
    {
      audits: [{ route: '/zeiterfassung', role: 'admin', opener: 'time.approve-all' }],
    },
  'components/zeiterfassung/entry-history-row-action.tsx#WithdrawSubmissionButton|Nachtrag zurückziehen?': {
    audits: [{ route: '/zeiterfassung', role: 'employee', opener: 'field.withdraw-submission' }],
  },
  'components/zeiterfassung/sickness-section-end-dialog.tsx#OwnSicknessEndDialog|Enddatum setzen': {
    audits: [{ route: '/zeiterfassung', role: 'employee', opener: 'field.sickness-end' }],
  },
  'components/zeiterfassung/sickness-section-report-dialog.tsx#OwnSicknessReportDialog|Krank melden': {
    audits: [{ route: '/zeiterfassung', role: 'employee', opener: 'field.sickness-report' }],
  },
  'components/zeiterfassung/sickness-section-cancel-dialog.tsx#OwnSicknessCancelDialog|Krankmeldung stornieren':
    {
      audits: [{ route: '/zeiterfassung', role: 'employee', opener: 'field.sickness-cancel' }],
    },
  'components/zeiterfassung/time-account-opening-corrections.tsx#OpeningDateDialog|Eröffnungsdatum korrigieren':
    {
      audits: [{ route: '/zeiterfassung/einstellungen', role: 'admin', opener: 'time.account-opening-date' }],
    },
  'components/zeiterfassung/time-account-settings-forms.tsx#TimeAccountAdjustmentDialog|Zeitkonto korrigieren':
    {
      audits: [{ route: '/zeiterfassung/einstellungen', role: 'admin', opener: 'time.account-adjustment' }],
    },
  'components/zeiterfassung/time-correction-dialog.tsx#TimeCorrectionDialog|Zeitkorrektur': {
    audits: [
      { route: '/zeiterfassung', role: 'admin', opener: 'time.correction' },
      { route: '/zeiterfassung', role: 'employee', opener: 'field.time-correction' },
    ],
  },
  'components/zeiterfassung/vacation-approvals.tsx#VacationDecisionReasonDialog|{title}': {
    audits: [{ route: '/zeiterfassung', role: 'admin', opener: 'time.vacation-reason' }],
  },
  'components/zeiterfassung/vacation-section-request-dialog.tsx#OwnVacationRequestDialog|Urlaub beantragen': {
    audits: [{ route: '/zeiterfassung', role: 'employee', opener: 'field.vacation-request' }],
  },
  'components/auftraege/work-pack/field-site-access-dialog.tsx#SiteAccessProposalDialog|Zugang korrigieren': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'employee', opener: 'field.site-access' }],
  },
  'components/auftraege/work-pack/field-equipment-record-dialog.tsx#FieldEquipmentRecordDialog|Verlauf und Dokumente':
    {
      audits: [{ route: '/auftraege/[jobNumber]', role: 'employee', opener: 'field.equipment-record' }],
    },
  'components/aufgaben/refused-phone-task-dialog.tsx#RefusedPhoneTaskDialog|{`${task.workName} von ${task.personName}`}':
    {
      audits: [{ route: '/aufgaben', role: 'admin', opener: 'settings.refused-phone-work' }],
    },
  'components/kunden/site-access-review-dialog.tsx#SiteAccessReviewDialog|{title}': {
    audits: [{ route: '/aufgaben', role: 'admin', opener: 'customers.site-access-review' }],
  },
  "components/auftraege/artifacts/work-artifact-dialog.tsx#WorkArtifactDialog|{detail ? (currentRevision?.title ?? 'Arbeitsnachweis') : 'Arbeitsnachweis erstellen'}":
    {
      audits: [
        { route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.artifact' },
        { route: '/auftraege/[jobNumber]', role: 'employee', opener: 'field.artifact' },
      ],
    },
  // A photo the new report holds on the device, opened full screen from its tile.
  'components/ui/photo-viewer.tsx#PhotoViewer|{title}': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'employee', opener: 'field.artifact-photo' }],
  },
  'components/auftraege/artifacts/device-draft-list.tsx#DeviceDraftDeleteDialog|{deletion?.title}': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'employee', opener: 'field.artifact-draft-delete' }],
  },
  'components/auftraege/billing/billing-correction-dialog.tsx#CorrectionDialog|{`Korrektur zu Schritt ${step.number}`}':
    {
      audits: [
        {
          route: '/auftraege/abrechnung/[targetType]/[targetId]',
          role: 'admin',
          opener: 'work.billing-correction',
        },
      ],
    },
  'components/auftraege/forms/create-auftrag-project-dialog.tsx#CreationDialog|{form.submit.label}': {
    audits: [{ route: '/auftraege', role: 'admin', opener: 'work.create', tabs: ['job', 'project'] }],
  },
  'components/auftraege/forms/create-job-dialog.tsx#CreateJobDialog|Neuen Auftrag erstellen': {
    audits: [
      { route: '/auftraege/projekt/[projectNumber]', role: 'admin', opener: 'work.create-job-in-project' },
    ],
  },
  'components/auftraege/forms/edit-job-dialog.tsx#EditJobDialog|Auftrag bearbeiten': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.edit-job' }],
  },
  'components/auftraege/forms/edit-project-dialog.tsx#EditProjectDialog|Projekt bearbeiten': {
    audits: [{ route: '/auftraege/projekt/[projectNumber]', role: 'admin', opener: 'work.edit-project' }],
  },
  'components/auftraege/forms/park-confirmation-dialog.tsx#ParkConfirmationDialog|{dialogTitle}': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.park-confirm' }],
  },
  'components/auftraege/instructions/job-instruction-item-details-dialog.tsx#InstructionItemDetailsDialog|Schrittdetails bearbeiten':
    {
      audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.instruction-details' }],
    },
  'components/auftraege/job-detail/job-detail-assign-dialog-sections.tsx#JobDetailAssignDialog|Mitarbeiter zuweisen':
    {
      audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.assign-employees' }],
    },
  'components/auftraege/job-detail/order-extra-dialog.tsx#OrderExtraDialog|{TITLES[step]}': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.order-extra-price' }],
  },
  'components/auftraege/job-detail/job-detail-delete-dialog.tsx#JobDetailDeleteDialog|Auftrag löschen?': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.delete-job' }],
  },
  'components/auftraege/job-detail/job-dispatch-challenge-dialog.tsx#JobDispatchChallengeDialog|Rückfrage zum Einsatz':
    {
      audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.dispatch-challenge' }],
    },
  'components/auftraege/job-detail/project-assignment-dialog.tsx#ProjectAssignmentDialog|{title}': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.assign-project' }],
  },
  'components/auftraege/lifecycle/work-lifecycle-artifact-approval-dialog.tsx#ArtifactApprovalDependencyDialog|Freigabe verknüpfen':
    {
      audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.lifecycle-approval' }],
    },
  "components/auftraege/lifecycle/work-lifecycle-blocker-dialog.tsx#WorkBlockerDialog|{kind === 'parking' ? 'Arbeit parken' : blocker ? 'Blocker bearbeiten' : 'Blocker erfassen'}":
    {
      audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.lifecycle-blocker' }],
    },
  'components/auftraege/lifecycle/work-lifecycle-dependency-dialog.tsx#WorkDependencyDialog|Voraussetzung hinzufügen':
    {
      audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.lifecycle-dependency' }],
    },
  'components/auftraege/job-detail/work-charging-basis-dialog.tsx#WorkChargingBasisDialog|{title}': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.charging-basis' }],
  },
  'components/auftraege/lifecycle/work-lifecycle-reason-dialog.tsx#ReasonDialog|{title}': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.lifecycle-reason' }],
  },
  'components/auftraege/lifecycle/work-lifecycle-transition-dialog.tsx#WorkTransitionDialog|{workTransitionActionLabel(snapshot.executionState, transition)}':
    {
      audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.lifecycle-transition' }],
    },
  'components/auftraege/list/filter-bar.tsx#FilterBar|Filter': {
    audits: [{ route: '/auftraege', role: 'admin', opener: 'work.filter-sheet' }],
  },
  'components/auftraege/list/job-actions-menu.tsx#JobActionsMenu|Auftrag löschen?': {
    audits: [{ route: '/auftraege', role: 'admin', opener: 'work.list-delete-job' }],
  },
  'components/auftraege/list/project-actions-menu.tsx#ProjectActionsMenu|Projekt löschen?': {
    audits: [{ route: '/auftraege', role: 'admin', opener: 'work.list-delete-project' }],
  },
  'components/auftraege/project-detail/project-detail-dialogs.tsx#ProjectDetailDeleteDialog|Projekt löschen?':
    {
      audits: [{ route: '/auftraege/projekt/[projectNumber]', role: 'admin', opener: 'work.delete-project' }],
    },
  'components/auftraege/project-detail/project-jobs-assignment-dialog.tsx#ProjectJobsAssignmentDialog|{title}':
    {
      audits: [{ route: '/auftraege/projekt/[projectNumber]', role: 'admin', opener: 'work.project-jobs' }],
    },
  "components/auftraege/project-detail/work-lead-section.tsx#WorkLeadDialog|{current ? 'Projektleitung ändern' : 'Projektleitung benennen'}":
    {
      audits: [{ route: '/auftraege/projekt/[projectNumber]', role: 'admin', opener: 'work.name-work-lead' }],
    },
  'components/auftraege/shared/client-assignment-dialog.tsx#ClientAssignmentDialog|{title}': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.assign-client' }],
  },
  'components/auftraege/shared/create-site-dialog.tsx#CreateSiteDialog|Einsatzort anlegen': {
    audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.create-site' }],
  },
  'components/auftraege/shared/qualification-warning-dialog.tsx#QualificationWarningDialogContent|Zuweisung prüfen':
    {
      audits: [{ route: '/auftraege/[jobNumber]', role: 'admin', opener: 'work.qualification-warning' }],
    },
  'components/kalender/board/shortcuts-help.tsx#ShortcutsHelp|Tastenkürzel': {
    audits: [{ route: '/kalender', role: 'admin', opener: 'calendar.shortcuts' }],
  },
  'components/inventar/job-material-reservation-dialog.tsx#JobMaterialReservationDialog|Material reservieren':
    {
      audits: [
        {
          route: '/auftraege/projekt/[projectNumber]',
          role: 'admin',
          opener: 'inventory.job-material-reservation',
        },
      ],
    },
} as const satisfies Readonly<Record<string, DialogInventoryEntry>>;

type DialogKey = keyof typeof DIALOG_INVENTORY;
type AuditedEntry = Extract<(typeof DIALOG_INVENTORY)[DialogKey], { audits: unknown }>;

/** Every opener id the inventory names; the opener map must implement each one. */
export type DialogOpenerId = AuditedEntry['audits'][number]['opener'];

/** One audit of one dialog, with the dialog's key. */
export type DialogAuditTarget = DialogAudit & { key: DialogKey; opener: DialogOpenerId };

/** Every audit of every dialog, in inventory order. */
export function dialogAuditTargets(): DialogAuditTarget[] {
  return Object.keys(DIALOG_INVENTORY)
    .filter(isDialogKey)
    .flatMap((key) => {
      const entry = DIALOG_INVENTORY[key];
      return 'audits' in entry ? entry.audits.map((audit) => ({ ...audit, key })) : [];
    });
}

function isDialogKey(key: string): key is DialogKey {
  return Object.hasOwn(DIALOG_INVENTORY, key);
}
