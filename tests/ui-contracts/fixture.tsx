import { ComparisonRecord } from './foundation-comparison';
import { FieldWorkPackExecutionSection } from '@/components/auftraege/work-pack/field-work-pack-execution-section';
import { FieldRecordFixture } from './foundation-field-record';
import { ListExample } from './foundation-list';
import { FoundationSelection } from './foundation-selection';
import { FoundationEntryForm, FoundationForm, FormReadFixture } from './foundation-form';
import { FoundationChat } from './foundation-chat';
import { DocumentLinksContractFixture } from './document-links-boundaries';
import { DocumentViewerContractFixture } from './document-viewer-boundaries';
import { ForgivingFieldContractFixture } from './forgiving-field-boundaries';
import { PhotoViewerContractFixture } from './photo-viewer-boundaries';
import { TableColumnsContractFixture } from './table-columns-boundaries';
import { PackagesContractFixture } from './leistungen-packages-boundaries';
import { AutomationCaseContractFixture } from './automation-case-boundaries';
import { AutomationsContractFixture } from './automations-boundaries';
import { TextBlocksContractFixture } from './textbausteine-boundaries';
import { PlanningOptionContractFixture } from './planning-option-boundaries';
import { OfficeJobRefreshFixture, RouteRefreshFixture } from './route-refresh-boundaries';
import { LiveReadCauseFixture } from './live-read-cause-boundaries';
import { PresentationFixture } from './presentation-fixture';
import { SectionFixture } from './section-fixture';
import { InteractionRegistryFixture } from './interaction-registry-fixture';
import { ListDraftsFixture } from './list-drafts-boundaries';
import { FocusFixture } from './focus-fixture';
import { ReturnFocusFixture } from './return-focus-fixture';
import { ReturnFocusMonthFixture } from './return-focus-month-fixture';
import { FoundationPage, initializeFoundationPage } from './foundation-page';
import { DriftFixture } from './drift-fixture';
import { DriftLayoutFixture } from './drift-layout-fixture';
import {
  customerContractRow,
  CreateClientContractFixture,
  CustomerContractFixture,
  CustomerCommunicationContractFixture,
  CustomerMenuEditContractFixture,
  CustomerWorkContractFixture,
  EmployeeWorkContractFixture,
} from './customer-boundaries';
import { ServiceListContractFixture } from './service-list-boundaries';
import { RequestCaptureContractFixture } from './request-capture-boundaries';
import { RequestAttachContractFixture } from './request-attach-boundaries';
import { RequestRecordContractFixture } from './request-record-boundaries';
import { GlobalSearchContractFixture } from './global-search-boundaries';
import { BillingPartiesContractFixture } from './billing-parties-boundaries';
import { ChargingBasisContractFixture } from './charging-basis-boundaries';
import { ApprovalSections } from '@/components/zeiterfassung/approval-sections';
import {
  AbsencePickerContractFixture,
  OwnVacationContractFixture,
  ScheduleParkedPickerContractFixture,
  SicknessRecordContractFixture,
  SicknessSectionsContractFixture,
} from './absence-boundaries';
import { ClockContractFixture } from './clock-boundaries';
import { ClockOverviewContractFixture } from './clock-overview-boundaries';
import './clock-outbox-boundaries';
import { EntryHistory } from '@/components/zeiterfassung/entry-history';
import { BreakRuleWeekFixture } from './break-rule-week-boundaries';
import { WaitLineContractFixture } from './wait-line-boundaries';
import { ClockStateProvider } from '@/components/clock-state-provider';
import { SidebarContractFixture } from './sidebar-boundaries';
import { AppShellSkeletonContractFixture, SidebarFitContractFixture } from './sidebar-fit-boundaries';
import { initializeLazyDialogBoundary, LazyDialogContractFixture } from './lazy-dialog-boundaries';
import { WarningDownloadContractFixture } from './warning-download-boundaries';
import { LazySectionContractFixture } from './lazy-section-boundaries';
import {
  CalendarBoardContractFixture,
  CalendarDayContractFixture,
  CalendarDayLoadingFixture,
  CalendarMonthContractFixture,
} from './calendar-views-boundaries';
import { OptionContractFixture } from './option-boundaries';
import {
  DocumentDropTargetsFixture,
  DocumentRowsFixture,
  DocumentWorkContextFixture,
} from './document-rows-fixture';
import { JobListFiltersFixture, OtherListToolbars } from './job-list-filters-fixture';
import { DocumentSearchFixture, ListNavigationFixture } from './list-navigation-boundaries';
import {
  DocumentArchiveContractFixture,
  initializeDocumentArchiveBoundary,
} from './document-archive-boundaries';
import {
  DocumentUploadContractFixture,
  DocumentVersionUploadContractFixture,
  JobFilesContractFixture,
  OfficeFilesContractFixture,
} from './document-upload-boundaries';
import { OrganizationContractFixture } from './organization-boundaries';
import { MemberRoleContractFixture } from './member-role-boundaries';
import { OrganizationExportContractFixture } from './organization-export-boundaries';
import {
  CompanyLetterheadContractFixture,
  CompanyProfileContractFixture,
} from './company-profile-boundaries';
import {
  TodayRefreshContractFixture,
  TodayRefreshFallbackContractFixture,
  TodayRefreshProfileContractFixture,
  TodayRefreshSwitchContractFixture,
} from './today-refresh-boundaries';
import AuthLayout from '@/app/(auth)/layout';
import { OfflineClockContractFixture, UnsentTimeLandingContractFixture } from './offline-clock-boundaries';
import { OfflineTodayContractFixture } from './offline-today-boundaries';
import { ReturnOnSignal } from '@/app/offline/return-on-signal';
import { RetryButton } from '@/app/offline/retry-button';
import { WorkerStartContractFixture } from './worker-start-boundaries';
import { WorkTemplatesFixture } from './work-templates-boundaries';
import { WorkTemplatesSwitchFixture } from './work-templates-switch-boundaries';
import { WorkHandoverContractFixture } from './work-handover-boundaries';
import { EditJobContractFixture } from './edit-job-boundaries';
import { OfficeJobPageFixture } from './office-job-page-boundaries';
import { SiteAccessProposalContractFixture, SiteAccessReviewContractFixture } from './site-access-boundaries';
import { CalendarContractFixture } from './calendar-boundaries';
import { CalendarParkContractFixture } from './calendar-park-boundaries';
import { FeedbackContractFixture, isFeedbackFixture } from './feedback-boundaries';
import { mountHydrationFixture } from './hydration-boundaries';
import {
  initializeProblemReportBoundary,
  OwnProblemReportsContractFixture,
  ProblemReportContractFixture,
} from './problem-report-boundaries';
import { SupportFilingContractFixture } from './support-filing-boundaries';
import { SupportQueueContractFixture } from './support-queue-boundaries';
import { AccountingMonthsFixture } from './accounting-months-fixture';
import { IncomingRecordFixture } from './incoming-record-boundaries';
import { IncomingFixture } from './incoming-boundaries';
import { OpenItemsContractFixture } from './open-items-boundaries';
import { SupportTriageContractFixture } from './support-triage-boundaries';
import {
  initializeInventoryImportBoundary,
  InventoryImportContractFixture,
} from './inventory-import-boundaries';
import {
  initializeWholesalerImportBoundary,
  WholesalerImportContractFixture,
} from './wholesaler-import-boundaries';
import {
  initializeSupplierCatalogBoundary,
  SupplierCatalogContractFixture,
} from './supplier-catalog-boundaries';
import {
  initializeInventoryUnitBoundary,
  InventoryRefreshContractFixture,
  InventoryUnitContractFixture,
} from './inventory-unit-boundaries';
import { InventoryRecordLoading } from './inventory-record-loading';
import { InventoryStockCountContractFixture } from './inventory-stock-count-fixture';
import { GoodsReceiptContractFixture } from './inventory-goods-receipt-fixture';
import { ArticleTermsContractFixture, initializeArticleTermsBoundary } from './article-terms-boundaries';
import { initializeOmdBoundary } from './omd-boundaries';
import { initializeIdsShopBoundary } from './ids-shop-boundaries';
import { IdsShopContractFixture } from './ids-shop-fixture';
import { IdsBasketContractFixture, IdsBasketOmdContractFixture } from './ids-basket-fixture';
import { OmdRefreshContractFixture } from './omd-refresh-fixture';
import {
  EmployeeStockContractFixture,
  EmployeeStockLoadingContractFixture,
  initializeInventoryMovementsBoundary,
  InventoryMovementsContractFixture,
} from './inventory-movements-boundaries';
import { LeistungenContractFixture } from './leistungen-boundaries';
import {
  CustomerConditionsContractFixture,
  CustomerConditionsSectionContractFixture,
} from './customer-conditions-boundaries';
import { CustomerPaymentTermsContractFixture } from './customer-payment-terms-boundaries';
import { CustomerPhotosContractFixture } from './customer-photos-boundaries';
import { BillingReviewContractFixture } from './billing-review-boundaries';
import { WorkInvoiceFromRemainingContractFixture } from './work-invoice-from-remaining-boundaries';
import { OffersContractFixture } from './offers-boundaries';
import { OfferListContractFixture } from './offer-list-boundaries';
import { OfferWorkLinkContractFixture } from './offer-work-link-boundaries';
import {
  InvoiceDeliveriesContractFixture,
  InvoiceDeliveryRetryContractFixture,
  InvoiceEditorContractFixture,
  InvoiceListContractFixture,
  InvoiceSettingsContractFixture,
  mountInvoiceDeliveriesHydration,
  mountInvoiceEditorHydration,
} from './invoice-editor-boundaries';
import { InvoiceReleaseContractFixture } from './invoice-release-boundaries';
import { InvoiceRecordContractFixture, recordExampleOf } from './invoice-record-boundaries';
import { TimeSettingsContractFixture } from './time-settings-boundaries';
import { AuthUrlContractFixture, isAuthUrlFixture } from './auth-url-boundaries';
import { PersonnelSettingsContractFixture } from './personnel-settings-boundaries';
import { MaintenanceBillingContractFixture } from './maintenance-billing-boundaries';
import { MaintenanceDialogContractFixture } from './maintenance-dialog-boundaries';
import { MaintenanceSettingsContractFixture } from './maintenance-settings-boundaries';
import { ProfileSettingsContractFixture } from './profile-settings-boundaries';
import { ServiceReportDeliveryContractFixture } from './service-report-delivery-boundaries';
import { OfferDeliveryContractFixture } from './offer-delivery-boundaries';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { UnsentWorkHost } from '@/components/shared/unsent-work-host';
import { SectionError } from '@/components/ui/section-error';

import { BannerProvider } from '@/components/ui/banner';
import { LocationSelectWithCreate } from '@/components/inventar/location-select-with-create';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DurationHoursInput } from '@/components/ui/duration-hours-input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { SearchableMultiSelect, SearchableSelect } from '@/components/ui/searchable-select';
import { TimeInput } from '@/components/ui/time-input';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { OpenDialogProvider, RegisterOpenDialog } from '@/components/ui/open-dialog-context';
import { useSignOut } from '@/hooks/use-sign-out';
import { SubscribeButton } from '@/app/upgrade/subscribe-button';
import { CheckoutContractFixture } from './organization-checkout-boundaries';
import { OnboardingContractFixture } from './onboarding-boundaries';
import { SignOutAndRedirectButton } from '@/app/invite-error/sign-out-redirect-button';
import { initializeServiceBoundaries } from './service-boundaries';
import { WorkLifecycleCard } from '@/components/auftraege/lifecycle/work-lifecycle-card';
import { OFFICE_WORK } from '@/components/auftraege/lifecycle/work-lifecycle-office';
import { jobStatusPill } from '@/components/auftraege/job-status';
import {
  contractDispatchCards,
  initializeLifecycleBoundary,
  ROUTE_REFRESH_EVENT,
} from './lifecycle-boundaries';

import { PersonnelLifecycleSection } from '@/components/mitarbeiter/personnel-lifecycle-section';
import { PersonnelOwnActionsSection } from '@/components/mitarbeiter/personnel-own-actions-section';
import { AufgabenContractFixture } from './aufgaben-boundaries';
import { JoinRequestsSection } from '@/components/mitarbeiter/join-requests-section';
import { CalendarOrganizationContext } from './calendar-service-boundaries';
import { initializePersonnelBoundary } from './personnel-boundaries';
import { TaskSectionsAnchorContractFixture, TaskSectionsContractFixture } from './task-section-boundaries';
import { OfficeStartContractFixture } from './office-start-boundaries';
import { OwnerStartContractFixture } from './owner-start-boundaries';
import {
  KiChatContractFixture,
  KiLoadingContractFixture,
  KiPanelContractFixture,
} from './ki-chat-boundaries';

initializeServiceBoundaries();
initializeLifecycleBoundary();
initializeDocumentArchiveBoundary();
initializeLazyDialogBoundary();
initializeProblemReportBoundary();
initializeInventoryUnitBoundary();
initializeArticleTermsBoundary();
initializeInventoryImportBoundary();
initializeWholesalerImportBoundary();
initializeOmdBoundary();
initializeIdsShopBoundary();
initializeSupplierCatalogBoundary();
initializeInventoryMovementsBoundary();
initializeFoundationPage();
const personnelInitialData = initializePersonnelBoundary();

/** The card as a manager's job page shows it, or with `fieldMode` as the assigned worker's work pack does. */
function LifecycleRouteFixture({ fieldMode = false }: { fieldMode?: boolean }): React.JSX.Element {
  const [routeSnapshot, setRouteSnapshot] = useState(window.uiContractLifecycle.snapshot);
  useEffect(() => {
    const reconcile = (): void => setRouteSnapshot(structuredClone(window.uiContractLifecycle.snapshot));
    window.addEventListener(ROUTE_REFRESH_EVENT, reconcile);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, reconcile);
  }, []);
  if (typeof window.uiContractFieldTabs === 'string') {
    // The page read recovers on the first route refresh, with no pending dispatch.
    const unavailable =
      window.uiContractFieldTabs === 'dispatch-error' &&
      routeSnapshot === window.uiContractLifecycle.snapshot;
    return (
      <FieldWorkPackExecutionSection
        jobId={routeSnapshot.targetId}
        jobTitle="Prüfauftrag"
        initialDispatchCards={unavailable ? undefined : contractDispatchCards()}
        initialDispatchError={unavailable ? 'Die Einsatzdaten konnten nicht geladen werden.' : null}
        lifecycleSnapshot={routeSnapshot}
        readOnly={false}
      />
    );
  }
  return (
    <section aria-label="Arbeitsstand und Auftragsdetails">
      <output aria-label="Auftragsstatus">
        {jobStatusPill({ status: 'nicht_bearbeitet', executionState: routeSnapshot.executionState }).children}
      </output>
      <WorkLifecycleCard
        initialSnapshot={routeSnapshot}
        targetLabel="Prüfauftrag"
        isManager={!fieldMode}
        fieldMode={fieldMode}
        office={fieldMode ? undefined : { work: OFFICE_WORK }}
      />
    </section>
  );
}

function NestedLocationFixture(): React.JSX.Element {
  const [location, setLocation] = useState('');
  const [submissions, setSubmissions] = useState(0);
  return (
    <section aria-label="Verschachtelte Lagererstellung">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSubmissions((count) => count + 1);
        }}
      >
        <Field label="Artikelbezeichnung">
          <Input defaultValue="Ventil" />
        </Field>
        <Field label="Lager">
          <LocationSelectWithCreate locations={[]} value={location} onValueChange={setLocation} />
        </Field>
        <Button type="submit">Artikel speichern</Button>
      </form>
      <output aria-label="Artikel gespeichert">{submissions}</output>
      <output aria-label="Übernommenes Lager">{location}</output>
    </section>
  );
}

function DropdownFixture(): React.JSX.Element {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState('Bereit');
  return (
    <section aria-label="Dropdown-Menü">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Projektaktionen testen</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              setRevision((current) => current + 1);
            }}
          >
            Ansicht aktualisieren
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setResult('Übernommen')}>Markierung übernehmen</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <output aria-label="Ansichtsrevision">{revision}</output>
      <output aria-label="Menüergebnis">{result}</output>
    </section>
  );
}

// The owner's request as product dialogs run it: pending until the answer,
// then close on success or keep the dialog open with the error on failure.
// The "Antwort" buttons stand in for the server answer.
function usePendingDialogRequest(onSuccess: () => void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<((succeeded: boolean) => void) | null>(null);
  const start = async (): Promise<void> => {
    setError(null);
    setPending(true);
    const succeeded = await new Promise<boolean>((resolve) => setAnswer(() => resolve));
    setAnswer(null);
    setPending(false);
    if (succeeded) onSuccess();
    else setError('Speichern fehlgeschlagen.');
  };
  const answerControls = answer ? (
    <>
      <Button onClick={() => answer(true)}>Antwort: Erfolg</Button>
      <Button onClick={() => answer(false)}>Antwort: Fehler</Button>
    </>
  ) : null;
  return { pending, error, start, answerControls };
}

// A save whose request disables its button and answers with a warning that
// opens a second, conditionally rendered dialog (the qualification and
// planning warnings): Escape on the warning returns focus to the save button.
function WarningAfterSaveFixture(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [warning, setWarning] = useState(false);
  const save = (): void => {
    setSaving(true);
    window.setTimeout(() => {
      setSaving(false);
      setWarning(true);
    }, 300);
  };
  return (
    <>
      <Button onClick={() => setOpen(true)}>Zuweisung öffnen</Button>
      <Dialog open={open} onOpenChange={setOpen} pending={saving}>
        <DialogContent>
          <DialogTitle>Zuweisung</DialogTitle>
          <DialogDescription>Speichern antwortet mit einem Hinweis.</DialogDescription>
          <Field label="Notiz">
            <Input />
          </Field>
          <Button pending={saving} disabled={saving} onClick={save}>
            Speichern
          </Button>
        </DialogContent>
      </Dialog>
      {warning ? (
        <Dialog open onOpenChange={(next) => !next && setWarning(false)}>
          <DialogContent>
            <DialogTitle>Zuweisung prüfen</DialogTitle>
            <DialogDescription>Die Auswahl deckt nicht alle Hinweise ab.</DialogDescription>
            <Field label="Kurze Begründung">
              <Input />
            </Field>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

// A dialog whose request runs refuses the user's dismissal until it settles;
// `pending` on the registry roots owns this for every caller. The owner's own
// close after the answer always works.
function PendingDialogFixture(): React.JSX.Element {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [saved, setSaved] = useState(0);
  const form = usePendingDialogRequest(() => {
    setDialogOpen(false);
    setSaved((count) => count + 1);
  });
  const confirmation = usePendingDialogRequest(() => {
    setConfirmOpen(false);
    setSaved((count) => count + 1);
  });
  return (
    <section aria-label="Laufende Anfrage">
      <Button onClick={() => setDialogOpen(true)}>Formular öffnen</Button>
      <Button onClick={() => setConfirmOpen(true)}>Bestätigung öffnen</Button>
      <Button onClick={() => setSheetOpen(true)}>Filter öffnen</Button>
      <output aria-label="Gespeicherte Anfragen">{saved}</output>
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} pending={form.pending}>
        <DialogContent>
          <DialogTitle>Formular mit Anfrage</DialogTitle>
          <DialogDescription>Die Anfrage läuft, bis der Server antwortet.</DialogDescription>
          {form.error ? <p role="alert">{form.error}</p> : null}
          {form.answerControls}
          <Button disabled={form.pending} onClick={() => setDialogOpen(false)}>
            Abbrechen
          </Button>
          <Button onClick={() => void form.start()}>Speichern</Button>
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen} pending={confirmation.pending}>
        <AlertDialogContent>
          <AlertDialogTitle>Bestätigung mit Anfrage</AlertDialogTitle>
          <AlertDialogDescription>Die Anfrage läuft, bis der Server antwortet.</AlertDialogDescription>
          {confirmation.error ? <p role="alert">{confirmation.error}</p> : null}
          {confirmation.answerControls}
          <AlertDialogFooter>
            <AlertDialogCancel>Abbrechen</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void confirmation.start();
              }}
            >
              Löschen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <WarningAfterSaveFixture />
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent>
          <SheetTitle>Filter</SheetTitle>
          <SheetDescription>Ein Bereich ohne Auslöser des Primitivs.</SheetDescription>
          <Field label="Suchbegriff">
            <Input />
          </Field>
        </SheetContent>
      </Sheet>
    </section>
  );
}

function SignOutFixture(): React.JSX.Element {
  const { signOut, isSigningOut } = useSignOut();
  return (
    <Button disabled={isSigningOut} onClick={() => void signOut()}>
      Sitzung beenden
    </Button>
  );
}

const OPTIONS = [
  { value: 'anna', label: 'Anna Müller' },
  { value: 'bernd', label: 'Bernd Schmidt' },
  { value: 'cem', label: 'Cem Yılmaz' },
];

function SettlementFixture({
  onRemove,
  onCancelled,
}: {
  onRemove: () => void;
  onCancelled: () => void;
}): React.JSX.Element {
  const [version, setVersion] = useState({ revision: 0 });
  const [status, setStatus] = useState('Bereit');
  const settle = useSettleOnChange(version, 1_000);
  return (
    <>
      <Button
        onClick={() => {
          setStatus('Wartet');
          void settle().then(() => setStatus('Beendet'));
        }}
      >
        Auf Aktualisierung warten
      </Button>
      <Button onClick={() => setVersion({ revision: version.revision + 1 })}>Serverdaten übernehmen</Button>
      <Button
        onClick={() => {
          setStatus('Wartet');
          void settle().then(() => setStatus('Beendet'));
          setVersion({ revision: version.revision + 1 });
        }}
      >
        Aktualisierung mit Serverantwort
      </Button>
      <output aria-label="Aktualisierungsstatus">{status}</output>
      <Button
        onClick={() => {
          void settle().then(onCancelled);
          onRemove();
        }}
      >
        Mit offener Aktualisierung entfernen
      </Button>
    </>
  );
}

function LiveViewEnableFixture(): React.JSX.Element {
  const [enabled, setEnabled] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [search, setSearch] = useState('a');
  const [aborted, setAborted] = useState(0);
  const [requests, setRequests] = useState<
    Array<{ signal: AbortSignal; search: string; complete: () => void; fail: () => void }>
  >([]);
  const view = useLiveView<number>({
    // The contract emits job events through the fake channel (calendar-service-boundaries.tsx).
    tables: ['jobs'],
    enabled,
    read: ({ signal }) =>
      new Promise<LiveViewResult<number>>((resolve) => {
        signal.addEventListener('abort', () => setAborted((count) => count + 1), { once: true });
        setRequests((previous) => [
          ...previous,
          {
            signal,
            // The search of the render whose reader runs, as the job picker reads its request.
            search,
            complete: () => resolve({ ok: true, data: previous.length + 1 }),
            fail: () => resolve({ ok: false, error: 'Lesen fehlgeschlagen' }),
          },
        ]);
      }),
    readKey: search,
  });
  // A changed search reads at once, as the job picker does.
  const { refresh, replace } = view;
  const readSearch = useRef(search);
  useEffect(() => {
    if (readSearch.current === search) return;
    readSearch.current = search;
    void refresh();
  }, [search, refresh]);
  // The read in flight answers, or a retry runs, in the commit of a new search, before its passive effects run.
  const answerOnSearchRef = useRef<(() => void) | null>(null);
  const replaceOnSearchRef = useRef(false);
  useLayoutEffect(() => {
    if (answerOnSearchRef.current) {
      answerOnSearchRef.current();
    }
    answerOnSearchRef.current = null;
    if (replaceOnSearchRef.current) void replace();
    replaceOnSearchRef.current = false;
  }, [search, replace]);
  return (
    <section aria-label="Leseaktivierung">
      <button type="button" onClick={() => setEnabled((previous) => !previous)}>
        {enabled ? 'Lesen deaktivieren' : 'Lesen aktivieren'}
      </button>
      <button type="button" onClick={() => void view.refresh()}>
        Erneut lesen
      </button>
      <button type="button" onClick={() => setSearch((previous) => (previous === 'a' ? 'b' : 'a'))}>
        Suche ändern
      </button>
      <button
        type="button"
        onClick={() => {
          answerOnSearchRef.current = requests.at(-1)?.complete ?? null;
          // After the click's dispatch, so React renders at default priority and runs passive effects in a later task.
          setTimeout(() => setSearch((previous) => (previous === 'a' ? 'b' : 'a')), 0);
        }}
      >
        Suche ändern, während das Lesen antwortet
      </button>
      <button
        type="button"
        onClick={() => {
          replaceOnSearchRef.current = true;
          setSearch((previous) => (previous === 'a' ? 'b' : 'a'));
        }}
      >
        Suche ändern und sofort erneut laden
      </button>
      <button type="button" onClick={() => setDialogOpen((previous) => !previous)}>
        {dialogOpen ? 'Dialog schließen' : 'Dialog öffnen'}
      </button>
      {dialogOpen && <RegisterOpenDialog />}
      <output aria-label="Lesevorgänge">{requests.length}</output>
      <output aria-label="Lesezustand">{view.isRefreshing ? 'Lädt' : 'Ruhend'}</output>
      <output aria-label="Abgebrochene Lesevorgänge">{aborted}</output>
      <output aria-label="Leseergebnis">{view.data ?? 'Unbekannt'}</output>
      <output aria-label="Lesestatus">{view.isStale ? 'Veraltet' : 'Aktuell'}</output>
      {/* A first read that failed: the region's retry, as the live sections render it. */}
      {view.data === undefined && view.error !== null && (
        <SectionError title={view.error} onRetry={view.replace} />
      )}
      {requests.map((request, index) => (
        <div key={index}>
          <output aria-label={`Lesesignal ${index + 1}`}>
            {request.signal.aborted ? 'Abgebrochen' : 'Aktiv'}
          </output>
          <output aria-label={`Lesesuche ${index + 1}`}>{request.search}</output>
          <button type="button" onClick={request.complete}>
            Lesen {index + 1} abschließen
          </button>
          <button type="button" onClick={request.fail}>
            Lesen {index + 1} fehlschlagen
          </button>
        </div>
      ))}
    </section>
  );
}

/** One record; an event turns its viewer from Admin into Büro without a new mount, as a changed role does. */
function PersonnelContractFixture(): React.JSX.Element {
  const [canAdministerAccess, setCanAdministerAccess] = useState(
    window.uiContractPersonnelSetup?.canAdministerAccess ?? true,
  );
  useEffect(() => {
    const becomeOffice = () => setCanAdministerAccess(false);
    window.addEventListener('contract-personnel-becomes-office', becomeOffice);
    return () => window.removeEventListener('contract-personnel-becomes-office', becomeOffice);
  }, []);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <CalendarOrganizationContext value="00000000-0000-4000-8000-000000000001">
          <PersonnelLifecycleSection
            data={personnelInitialData}
            canManage={window.uiContractPersonnelSetup?.canManage ?? true}
            canAdministerAccess={canAdministerAccess}
          />
        </CalendarOrganizationContext>
      </main>
    </BannerProvider>
  );
}

function ContractFixture(): React.JSX.Element {
  const [single, setSingle] = useState('');
  const [multiple, setMultiple] = useState<string[]>([]);
  const [date, setDate] = useState<Date>();
  const [time, setTime] = useState('08:00');
  const [duration, setDuration] = useState('1');
  const [created, setCreated] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [action, setAction] = useState('Bereit');
  const [settlementMounted, setSettlementMounted] = useState(true);
  const [cancelled, setCancelled] = useState(false);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <DropdownFixture />
        <NestedLocationFixture />
        <section aria-label="Zahlung">
          <SubscribeButton />
        </section>
        <section aria-label="Abmeldung">
          <SignOutFixture />
        </section>
        <section aria-label="Einladungswechsel">
          <SignOutAndRedirectButton inviteCode="20000000-0000-4000-8000-000000000001" />
        </section>
        <section aria-label="Einzelauswahl">
          <Field label="Verantwortliche Person" htmlFor="single" required>
            <SearchableSelect
              options={OPTIONS}
              value={single}
              onChange={setSingle}
              allowNone
              searchPlaceholder="Person suchen"
              action={{
                label: 'Person anlegen',
                onClick: () => setCreated(true),
              }}
            />
          </Field>
          <output aria-label="Gewählte Person">{single || 'Keine'}</output>
          <output aria-label="Person angelegt">{created ? 'Ja' : 'Nein'}</output>
          <Button>Nach der Einzelauswahl</Button>
        </section>
        <section aria-label="Mehrfachauswahl">
          <Field label="Team" htmlFor="multiple">
            <SearchableMultiSelect
              options={OPTIONS}
              selectedIds={multiple}
              onSelectionChange={setMultiple}
              allowNone
              searchPlaceholder="Team durchsuchen"
            />
          </Field>
          <output aria-label="Gewähltes Team">{multiple.join(',') || 'Keine'}</output>
          <Button>Nach der Mehrfachauswahl</Button>
        </section>
        <section aria-label="Feldeingabe">
          <Field
            label="Einsatzdatum"
            htmlFor="date"
            description="Datum des Einsatzes"
            error="Datum prüfen"
            required
          >
            <DatePicker value={date} onChange={setDate} />
          </Field>
          <Field
            label="Einsatzbeginn"
            htmlFor="time"
            description="Berliner Ortszeit"
            error="Uhrzeit prüfen"
            required
          >
            <TimeInput value={time} onChange={setTime} />
          </Field>
          <Field
            label="Geplante Dauer"
            htmlFor="duration"
            description="In Stunden"
            error="Dauer prüfen"
            required
          >
            <DurationHoursInput value={duration} onChange={setDuration} />
          </Field>
        </section>
        <section aria-label="Zeilenaktionen">
          <Button>Vor den Aktionen</Button>
          <RowActionsMenu
            actions={[
              {
                label: 'Markieren',
                icon: null,
                onSelect: () => setAction('Markiert'),
              },
              {
                label: 'Bearbeiten',
                icon: null,
                onSelect: () => setDialog(true),
              },
            ]}
          />
          <Button>Nach den Aktionen</Button>
          <output aria-label="Aktionsergebnis">{action}</output>
          <Dialog open={dialog} onOpenChange={setDialog}>
            <DialogContent>
              <DialogTitle>Eintrag bearbeiten</DialogTitle>
              <DialogDescription>Bezeichnung ändern</DialogDescription>
              <Field label="Bezeichnung">
                <Input />
              </Field>
            </DialogContent>
          </Dialog>
        </section>
        <section aria-label="Aktualisierung">
          {settlementMounted && (
            <SettlementFixture
              onRemove={() => setSettlementMounted(false)}
              onCancelled={() => setCancelled(true)}
            />
          )}
          <output aria-label="Warten abgebrochen">{cancelled ? 'Ja' : 'Nein'}</output>
          <Button onClick={() => setSettlementMounted(false)}>Ansicht entfernen</Button>
          <output aria-label="Ansicht vorhanden">{settlementMounted ? 'Ja' : 'Nein'}</output>
        </section>
      </main>
    </BannerProvider>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('UI contract fixture root is missing.');
// The hydration contracts server-render their page into its own container.
const hydrationRoot = document.getElementById('hydration-root');
if (hydrationRoot?.dataset.fixture === 'invoice-deliveries-hydration')
  mountInvoiceDeliveriesHydration(hydrationRoot);
else if (hydrationRoot?.dataset.fixture === 'invoice-editor-hydration')
  mountInvoiceEditorHydration(hydrationRoot);
else if (hydrationRoot)
  mountHydrationFixture(
    hydrationRoot,
    hydrationRoot.dataset.fixture === 'instruction-hydration' ||
      hydrationRoot.dataset.fixture === 'request-list-hydration' ||
      hydrationRoot.dataset.fixture === 'offer-list-hydration' ||
      hydrationRoot.dataset.fixture === 'late-code-hydration'
      ? hydrationRoot.dataset.fixture
      : 'auftraege-hydration',
  );
// The root layout's host of the unsent-work question, which no fixture renders.
const unsentWorkHost = document.createElement('div');
document.body.append(unsentWorkHost);
createRoot(unsentWorkHost).render(<UnsentWorkHost />);
createRoot(root).render(
  hydrationRoot ? null : window.uiContractFixture === 'planning-options' ? (
    <PlanningOptionContractFixture />
  ) : window.uiContractFixture === 'dialog-pending' ? (
    <main>
      <h1>Komponentenverträge</h1>
      <PendingDialogFixture />
    </main>
  ) : window.uiContractFixture === 'problem-report' ? (
    <ProblemReportContractFixture />
  ) : window.uiContractFixture === 'own-problem-reports' ? (
    <OwnProblemReportsContractFixture />
  ) : window.uiContractFixture === 'support-triage' ? (
    <SupportTriageContractFixture />
  ) : window.uiContractFixture === 'support-queue' ? (
    <SupportQueueContractFixture />
  ) : window.uiContractFixture === 'accounting-months' ? (
    <AccountingMonthsFixture />
  ) : window.uiContractFixture === 'incoming-record' ? (
    <IncomingRecordFixture />
  ) : window.uiContractFixture === 'incoming-invoices' ? (
    <IncomingFixture />
  ) : window.uiContractFixture === 'open-items' ? (
    <OpenItemsContractFixture />
  ) : window.uiContractFixture === 'support-filing' ? (
    <SupportFilingContractFixture />
  ) : window.uiContractFixture === 'inventory-record-loading' ? (
    <InventoryRecordLoading />
  ) : window.uiContractFixture === 'inventory-stock-count' ? (
    <InventoryStockCountContractFixture />
  ) : window.uiContractFixture === 'inventory-employee-stock' ? (
    <BannerProvider>
      <EmployeeStockContractFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'inventory-employee-loading' ? (
    <BannerProvider>
      <EmployeeStockLoadingContractFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'inventory-goods-receipt' ? (
    <GoodsReceiptContractFixture />
  ) : window.uiContractFixture === 'inventory-unit' ? (
    <InventoryUnitContractFixture />
  ) : window.uiContractFixture === 'inventory-refresh' ? (
    <BannerProvider>
      <InventoryRefreshContractFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'article-terms' ? (
    <BannerProvider>
      <ArticleTermsContractFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'omd-refresh' ? (
    <BannerProvider>
      <OmdRefreshContractFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'ids-shop' ? (
    <IdsShopContractFixture />
  ) : window.uiContractFixture === 'ids-basket-takeover' ? (
    <IdsBasketContractFixture />
  ) : window.uiContractFixture === 'ids-basket-omd' ? (
    <IdsBasketOmdContractFixture />
  ) : window.uiContractFixture === 'inventory-import' ? (
    <BannerProvider>
      <InventoryImportContractFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'wholesaler-import' ? (
    <WholesalerImportContractFixture />
  ) : window.uiContractFixture === 'supplier-catalog' ? (
    <SupplierCatalogContractFixture />
  ) : window.uiContractFixture === 'inventory-movements' ? (
    <InventoryMovementsContractFixture />
  ) : window.uiContractFixture === 'leistungen-packages' ? (
    <PackagesContractFixture />
  ) : window.uiContractFixture === 'customer-photos' ? (
    <CustomerPhotosContractFixture />
  ) : window.uiContractFixture === 'automation-case' ? (
    <BannerProvider>
      <AutomationCaseContractFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'automations' ? (
    <BannerProvider>
      <AutomationsContractFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'textbausteine' ? (
    <TextBlocksContractFixture />
  ) : window.uiContractFixture === 'leistungen' ? (
    <LeistungenContractFixture />
  ) : window.uiContractFixture === 'customer-conditions' ? (
    <CustomerConditionsContractFixture />
  ) : window.uiContractFixture === 'customer-conditions-section' ? (
    <BannerProvider>
      <CustomerConditionsSectionContractFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'customer-payment-terms' ? (
    <BannerProvider>
      <CustomerPaymentTermsContractFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'billing-review' ? (
    <BannerProvider>
      <BillingReviewContractFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'work-invoice-from-remaining' ? (
    <WorkInvoiceFromRemainingContractFixture />
  ) : window.uiContractFixture === 'charging-basis' ? (
    <BannerProvider>
      <ChargingBasisContractFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'focus' ? (
    <FocusFixture />
  ) : window.uiContractFixture === 'return-focus' ? (
    <ReturnFocusFixture />
  ) : window.uiContractFixture === 'return-focus-month' ? (
    <ReturnFocusMonthFixture />
  ) : window.uiContractFixture === 'form-read' ? (
    <main style={{ height: '100dvh' }}>
      <FormReadFixture />
    </main>
  ) : window.uiContractFixture === 'selection' || window.uiContractFixture === 'selection-limit' ? (
    <main style={{ height: '100dvh', position: 'relative' }}>
      <FoundationSelection atLimit={window.uiContractFixture === 'selection-limit'} />
    </main>
  ) : window.uiContractFixture === 'entry-form' ? (
    <AuthLayout>
      <FoundationEntryForm />
    </AuthLayout>
  ) : window.uiContractFixture === 'list-page' ? (
    <main style={{ height: '100dvh', marginLeft: innerWidth >= 1024 ? 248 : 0 }}>
      <ListExample />
    </main>
  ) : window.uiContractFixture === 'form-page' ? (
    <main style={{ height: '100dvh' }}>
      <FoundationForm />
    </main>
  ) : window.uiContractFixture === 'chat-page' ? (
    <main style={{ height: '100dvh' }}>
      <FoundationChat />
    </main>
  ) : window.uiContractFixture === 'foundation' ? (
    <FoundationPage />
  ) : window.uiContractFixture === 'drift-measures' ? (
    <DriftFixture />
  ) : window.uiContractFixture === 'drift-layouts' ? (
    <DriftLayoutFixture />
  ) : window.uiContractFixture === 'comparison' ? (
    <ComparisonRecord />
  ) : window.uiContractFixture === 'interaction-registry' ? (
    <InteractionRegistryFixture />
  ) : window.uiContractFixture === 'list-drafts' ? (
    <ListDraftsFixture />
  ) : window.uiContractFixture === 'section' ? (
    <SectionFixture />
  ) : window.uiContractFixture === 'presentation' ? (
    <PresentationFixture />
  ) : window.uiContractFixture === 'customer' ? (
    <CustomerContractFixture />
  ) : window.uiContractFixture === 'service-case-list' ? (
    <ServiceListContractFixture list="cases" />
  ) : window.uiContractFixture === 'equipment-list' ? (
    <ServiceListContractFixture list="equipment" />
  ) : window.uiContractFixture === 'customer-create' ? (
    <CreateClientContractFixture />
  ) : window.uiContractFixture === 'customer-work' ? (
    <CustomerWorkContractFixture />
  ) : window.uiContractFixture === 'employee-work' ? (
    <EmployeeWorkContractFixture />
  ) : window.uiContractFixture === 'customer-menu-edit' ? (
    <CustomerMenuEditContractFixture />
  ) : window.uiContractFixture === 'customer-communication' ? (
    <CustomerCommunicationContractFixture />
  ) : window.uiContractFixture === 'request-capture' ? (
    <RequestCaptureContractFixture />
  ) : window.uiContractFixture === 'request-attach' ? (
    <RequestAttachContractFixture />
  ) : window.uiContractFixture === 'request-record' ? (
    <RequestRecordContractFixture />
  ) : window.uiContractFixture === 'global-search' ? (
    <GlobalSearchContractFixture />
  ) : window.uiContractFixture === 'billing-parties' ? (
    <BillingPartiesContractFixture />
  ) : window.uiContractFixture === 'offers' ? (
    <OffersContractFixture />
  ) : window.uiContractFixture === 'offer-list' ? (
    <OfferListContractFixture />
  ) : window.uiContractFixture === 'offer-work-link' ? (
    <OfferWorkLinkContractFixture />
  ) : window.uiContractFixture === 'invoice-editor' ? (
    <InvoiceEditorContractFixture />
  ) : window.uiContractFixture === 'invoice-list' ? (
    <InvoiceListContractFixture />
  ) : window.uiContractFixture === 'invoice-release' ? (
    <InvoiceReleaseContractFixture />
  ) : recordExampleOf(window.uiContractFixture) ? (
    <InvoiceRecordContractFixture />
  ) : window.uiContractFixture === 'invoice-settings' ? (
    <InvoiceSettingsContractFixture />
  ) : window.uiContractFixture === 'time-settings' ? (
    <TimeSettingsContractFixture />
  ) : window.uiContractFixture === 'personnel-settings' ? (
    <PersonnelSettingsContractFixture />
  ) : window.uiContractFixture === 'invoice-deliveries-issued' ? (
    <InvoiceDeliveriesContractFixture cancelled={false} />
  ) : window.uiContractFixture === 'invoice-deliveries-cancelled' ? (
    <InvoiceDeliveriesContractFixture cancelled />
  ) : window.uiContractFixture === 'invoice-deliveries-retry' ? (
    <InvoiceDeliveryRetryContractFixture />
  ) : window.uiContractFixture === 'invoice-deliveries-stale-retry' ? (
    <InvoiceDeliveryRetryContractFixture stale />
  ) : window.uiContractFixture === 'maintenance-billing' ||
    window.uiContractFixture === 'maintenance-billing-invoiced' ||
    window.uiContractFixture === 'maintenance-billing-access' ||
    window.uiContractFixture === 'maintenance-billing-workspace-error' ? (
    <MaintenanceBillingContractFixture />
  ) : window.uiContractFixture === 'maintenance-due-action' ||
    window.uiContractFixture === 'maintenance-follow-up' ||
    window.uiContractFixture === 'maintenance-create' ? (
    <MaintenanceDialogContractFixture />
  ) : window.uiContractFixture === 'maintenance-settings' ? (
    <MaintenanceSettingsContractFixture />
  ) : window.uiContractFixture === 'profile-settings' ? (
    <ProfileSettingsContractFixture />
  ) : window.uiContractFixture === 'service-report-delivery' ? (
    <ServiceReportDeliveryContractFixture />
  ) : window.uiContractFixture === 'offer-delivery' ? (
    <OfferDeliveryContractFixture />
  ) : window.uiContractFixture === 'approvals' || window.uiContractFixture === 'approvals-earlier-role' ? (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <ApprovalSections
          organizationId="contract-organization"
          userId="contract-admin"
          canApproveLeave
          canApproveTime={Boolean(window.holdApprovalDownloads)}
          isAdmin={window.uiContractFixture === 'approvals'}
          currentUserRole={window.uiContractFixture === 'approvals' ? 'admin' : 'employee'}
        />
      </main>
    </BannerProvider>
  ) : window.uiContractFixture === 'sickness-record' ? (
    <SicknessRecordContractFixture />
  ) : window.uiContractFixture === 'sickness-sections' ? (
    <SicknessSectionsContractFixture />
  ) : window.uiContractFixture === 'own-vacation' ? (
    <OwnVacationContractFixture />
  ) : window.uiContractFixture === 'absence-picker' ? (
    <AbsencePickerContractFixture />
  ) : window.uiContractFixture === 'schedule-parked-picker' ? (
    <ScheduleParkedPickerContractFixture />
  ) : window.uiContractFixture === 'route-refresh' ? (
    <RouteRefreshFixture />
  ) : window.uiContractFixture === 'office-job-page' ? (
    <OfficeJobPageFixture />
  ) : window.uiContractFixture === 'office-job-transition' ? (
    <OfficeJobRefreshFixture>
      <LifecycleRouteFixture />
    </OfficeJobRefreshFixture>
  ) : window.uiContractFixture === 'office-job-refresh' ? (
    <OfficeJobRefreshFixture />
  ) : window.uiContractFixture === 'live-read-cause' ? (
    <LiveReadCauseFixture />
  ) : window.uiContractFixture === 'live-view' ? (
    <main>
      <h1>Komponentenverträge</h1>
      <OpenDialogProvider>
        <RealtimeProvider>
          <LiveViewEnableFixture />
        </RealtimeProvider>
      </OpenDialogProvider>
    </main>
  ) : window.uiContractFixture === 'forgiving-field' ? (
    <ForgivingFieldContractFixture />
  ) : window.uiContractFixture === 'photo-viewer' ? (
    <PhotoViewerContractFixture />
  ) : window.uiContractFixture === 'table-columns' ? (
    <TableColumnsContractFixture />
  ) : window.uiContractFixture === 'clock' ? (
    <ClockContractFixture />
  ) : window.uiContractFixture === 'clock-overview' ? (
    <ClockOverviewContractFixture />
  ) : window.uiContractFixture === 'wait-line' ? (
    <WaitLineContractFixture />
  ) : window.uiContractFixture?.startsWith('entry-history-') ? (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <EntryHistory
          organizationId="contract-organization"
          showDirectEntryChanges={window.uiContractFixture === 'entry-history-buero'}
        />
      </main>
    </BannerProvider>
  ) : window.uiContractFixture === 'break-rule-week' ? (
    <BreakRuleWeekFixture />
  ) : window.uiContractFixture === 'sidebar' ? (
    <SidebarContractFixture />
  ) : window.uiContractFixture === 'sidebar-fit' ? (
    <SidebarFitContractFixture />
  ) : window.uiContractFixture === 'app-shell-skeleton' ? (
    <AppShellSkeletonContractFixture />
  ) : window.uiContractFixture === 'lazy-dialog' ? (
    <LazyDialogContractFixture />
  ) : window.uiContractFixture === 'warning-download' ? (
    <WarningDownloadContractFixture />
  ) : window.uiContractFixture === 'lazy-sections' ? (
    <LazySectionContractFixture />
  ) : window.uiContractFixture === 'organization' ? (
    <OrganizationContractFixture />
  ) : window.uiContractFixture === 'organization-export' ? (
    <OrganizationExportContractFixture />
  ) : window.uiContractFixture === 'company-profile' ? (
    <CompanyProfileContractFixture />
  ) : window.uiContractFixture === 'company-letterhead' ? (
    <CompanyLetterheadContractFixture />
  ) : window.uiContractFixture === 'draft-landing' ? (
    <AuthLayout>
      <h1>Komponentenverträge</h1>
    </AuthLayout>
  ) : window.uiContractFixture === 'today-refresh' ? (
    <TodayRefreshContractFixture />
  ) : window.uiContractFixture === 'today-refresh-switch' ? (
    <TodayRefreshSwitchContractFixture />
  ) : window.uiContractFixture === 'today-refresh-profile' ? (
    <TodayRefreshProfileContractFixture />
  ) : window.uiContractFixture === 'today-refresh-fallback' ? (
    <TodayRefreshFallbackContractFixture />
  ) : window.uiContractFixture === 'offline-today' ? (
    <OfflineTodayContractFixture />
  ) : window.uiContractFixture === 'offline-retry' ? (
    <main>
      <ReturnOnSignal />
      <RetryButton />
    </main>
  ) : window.uiContractFixture === 'worker-start' ? (
    <WorkerStartContractFixture />
  ) : window.uiContractFixture === 'offline-clock' ? (
    <OfflineClockContractFixture />
  ) : window.uiContractFixture === 'unsent-time-landing' ? (
    <UnsentTimeLandingContractFixture />
  ) : window.uiContractFixture === 'work-templates-switch' ? (
    <WorkTemplatesSwitchFixture />
  ) : window.uiContractFixture === 'work-templates' ? (
    <WorkTemplatesFixture />
  ) : window.uiContractFixture === 'work-handover' ? (
    <WorkHandoverContractFixture />
  ) : window.uiContractFixture === 'edit-job' ? (
    <EditJobContractFixture client={{ ...customerContractRow('Familie Beispiel'), phone: '030 000000' }} />
  ) : window.uiContractFixture === 'site-access-review' ? (
    <SiteAccessReviewContractFixture />
  ) : window.uiContractFixture === 'site-access-proposal' ? (
    <SiteAccessProposalContractFixture />
  ) : window.uiContractFixture === 'calendar-board' ? (
    <CalendarBoardContractFixture />
  ) : window.uiContractFixture === 'calendar-day-loading' ? (
    <CalendarDayLoadingFixture />
  ) : window.uiContractFixture === 'calendar-day' ? (
    <CalendarDayContractFixture />
  ) : window.uiContractFixture === 'calendar-month' ? (
    <CalendarMonthContractFixture />
  ) : window.uiContractFixture === 'calendar-park' ? (
    <CalendarParkContractFixture />
  ) : window.uiContractFixture === 'list-navigation' ? (
    <ListNavigationFixture />
  ) : window.uiContractFixture === 'other-list-toolbars' ? (
    <OtherListToolbars />
  ) : window.uiContractFixture === 'job-list-filters' ? (
    <JobListFiltersFixture />
  ) : window.uiContractFixture === 'document-links' ? (
    <DocumentLinksContractFixture />
  ) : window.uiContractFixture === 'document-rows' ? (
    <DocumentRowsFixture />
  ) : window.uiContractFixture === 'document-drop-targets' ? (
    <BannerProvider>
      <DocumentDropTargetsFixture />
    </BannerProvider>
  ) : window.uiContractFixture === 'document-work-context' ? (
    <DocumentWorkContextFixture />
  ) : window.uiContractFixture === 'document-search' ? (
    <DocumentSearchFixture />
  ) : window.uiContractFixture === 'document-viewer' ? (
    <DocumentViewerContractFixture />
  ) : window.uiContractFixture === 'document-archive' ? (
    <DocumentArchiveContractFixture />
  ) : window.uiContractFixture === 'document-upload' ? (
    <DocumentUploadContractFixture />
  ) : window.uiContractFixture === 'document-version-upload' ? (
    <DocumentVersionUploadContractFixture />
  ) : window.uiContractFixture === 'job-files' ? (
    <JobFilesContractFixture />
  ) : window.uiContractFixture === 'office-files' ? (
    <OfficeFilesContractFixture />
  ) : window.uiContractFixture === 'project-files' ? (
    <OfficeFilesContractFixture project />
  ) : window.uiContractFixture === 'options' ? (
    <OptionContractFixture />
  ) : window.uiContractFixture === 'calendar' ? (
    <CalendarContractFixture />
  ) : window.uiContractFixture === 'lifecycle' ? (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        {/* The spec emits events through the fake channel (calendar-service-boundaries.tsx). */}
        <RealtimeProvider>
          <LifecycleRouteFixture />
        </RealtimeProvider>
      </main>
    </BannerProvider>
  ) : window.uiContractFixture === 'lifecycle-field' ? (
    <BannerProvider>
      <ClockStateProvider>
        <main>
          <h1>Komponentenverträge</h1>
          {window.uiContractFieldTabs ? (
            <RealtimeProvider>
              <FieldRecordFixture execution={<LifecycleRouteFixture fieldMode />} />
            </RealtimeProvider>
          ) : (
            <LifecycleRouteFixture fieldMode />
          )}
        </main>
      </ClockStateProvider>
    </BannerProvider>
  ) : window.uiContractFixture === 'task-sections' ? (
    <main>
      <h1>Komponentenverträge</h1>
      <TaskSectionsContractFixture />
    </main>
  ) : window.uiContractFixture === 'task-sections-anchor' ? (
    <main>
      <h1>Komponentenverträge</h1>
      <TaskSectionsAnchorContractFixture />
    </main>
  ) : window.uiContractFixture === 'office-start' ? (
    <main>
      <h1>Komponentenverträge</h1>
      <OfficeStartContractFixture />
    </main>
  ) : window.uiContractFixture === 'ki-chat' ? (
    <KiChatContractFixture />
  ) : window.uiContractFixture === 'ki-panel' ? (
    <KiPanelContractFixture />
  ) : window.uiContractFixture === 'ki-loading' ? (
    <KiLoadingContractFixture />
  ) : window.uiContractFixture === 'owner-start' ? (
    <main>
      <h1>Komponentenverträge</h1>
      <OwnerStartContractFixture />
    </main>
  ) : window.uiContractFixture === 'aufgaben' ? (
    <AufgabenContractFixture />
  ) : window.uiContractFixture === 'own-personnel' ? (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <PersonnelOwnActionsSection />
      </main>
    </BannerProvider>
  ) : window.uiContractFixture === 'join-requests' ? (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <JoinRequestsSection
          requests={[
            {
              id: 'contract-request-rita',
              name: 'Rita Requester',
              email: 'rita@example.test',
              requestedAt: '2026-10-02T08:00:00.000Z',
            },
            {
              id: 'contract-request-sven',
              name: 'Sven Second',
              email: null,
              requestedAt: '2026-10-02T09:00:00.000Z',
            },
          ]}
        />
      </main>
    </BannerProvider>
  ) : window.uiContractFixture === 'onboarding' ? (
    <OnboardingContractFixture />
  ) : window.uiContractFixture === 'member-role' ? (
    <MemberRoleContractFixture />
  ) : window.uiContractFixture === 'personnel' ? (
    <PersonnelContractFixture />
  ) : isAuthUrlFixture(window.uiContractFixture) ? (
    <AuthUrlContractFixture name={window.uiContractFixture} />
  ) : window.uiContractFixture === 'checkout-first' ||
    window.uiContractFixture === 'checkout-existing' ||
    window.uiContractFixture === 'checkout-cancelled' ? (
    <CheckoutContractFixture name={window.uiContractFixture} />
  ) : isFeedbackFixture(window.uiContractFixture) ? (
    <FeedbackContractFixture name={window.uiContractFixture} />
  ) : (
    <ContractFixture />
  ),
);
