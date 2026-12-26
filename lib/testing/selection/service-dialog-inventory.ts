import type { DialogInventoryEntry } from './dialog-inventory';

/** Service dialogs and their rendered audit paths, including replacement follow-up forms. */
export const SERVICE_DIALOG_INVENTORY = {
  'components/service/equipment-detail-content.tsx#EquipmentStateDialog|Zustand ändern': {
    audits: [
      { route: '/service/anlagen/[equipmentNumber]', role: 'admin', opener: 'service.equipment-state' },
    ],
  },
  'components/service/equipment-form-dialog.tsx#EquipmentFormDialog|{title}': {
    audits: [
      { route: '/service/anlagen', role: 'admin', opener: 'service.equipment-form' },
      { route: '/service/anlagen/[equipmentNumber]', role: 'admin', opener: 'service.equipment-replace' },
      { route: '/service/anlagen/[equipmentNumber]', role: 'admin', opener: 'service.replacement-result' },
    ],
  },
  'components/service/equipment-reason-confirm-dialogs.tsx#EquipmentCorrectionDialog|Abschlussaktion korrigieren?':
    {
      audits: [
        {
          route: '/service/anlagen/[equipmentNumber]',
          role: 'admin',
          opener: 'service.equipment-correction',
        },
      ],
    },
  "components/service/equipment-reason-confirm-dialogs.tsx#EquipmentArchiveDialog|{item.archivedAt ? 'Anlage wiederherstellen?' : 'Anlage archivieren?'}":
    {
      audits: [
        { route: '/service/anlagen/[equipmentNumber]', role: 'admin', opener: 'service.equipment-archive' },
      ],
    },
  'components/service/equipment-source-dialog.tsx#EquipmentSourceDialog|Herkunftsnachweis verknüpfen': {
    audits: [
      { route: '/service/anlagen/[equipmentNumber]', role: 'admin', opener: 'service.equipment-source' },
    ],
  },
  'components/service/equipment-work-link-dialog.tsx#EquipmentWorkLinkDialog|Arbeit verknüpfen': {
    audits: [
      { route: '/service/anlagen/[equipmentNumber]', role: 'admin', opener: 'service.equipment-work-link' },
    ],
  },
  'components/service/maintenance-billing-dialog.tsx#MaintenanceBillingDialog|{labels[target.kind]}': {
    audits: [
      { route: '/service/wartung', role: 'admin', opener: 'service.billing-sykasoft' },
      { route: '/service/wartung', role: 'admin', opener: 'service.billing-exempt' },
      { route: '/service/wartung', role: 'admin', opener: 'service.billing-reverse' },
    ],
  },
  'components/service/maintenance-coverage-dialog.tsx#MaintenanceCoverageDialog|Wartungsvertrag erfassen': {
    audits: [
      { route: '/service/wartung', role: 'admin', opener: 'service.coverage' },
      { route: '/service/anlagen/[equipmentNumber]', role: 'admin', opener: 'service.replacement-contract' },
    ],
  },
  'components/service/maintenance-coverage-documents-dialog.tsx#MaintenanceCoverageDocumentsDialog|Dokumente zu {coverage.coverageNumber}':
    {
      audits: [{ route: '/service/wartung', role: 'admin', opener: 'service.coverage-documents' }],
    },
  'components/service/maintenance-coverage-follow-up-dialog.tsx#MaintenanceCoverageFollowUpDialog|Nachfassaktion anlegen':
    {
      audits: [{ route: '/service/wartung', role: 'admin', opener: 'service.coverage-follow-up' }],
    },
  "components/on-call/on-call-shift-dialog.tsx#OnCallShiftDialog|{props.shift ? 'Bereitschaft ändern' : 'Bereitschaft planen'}":
    {
      audits: [
        { route: '/service/bereitschaft', role: 'admin', opener: 'service.on-call-plan' },
        { route: '/service/bereitschaft', role: 'admin', opener: 'service.on-call-change' },
      ],
    },
  'components/on-call/on-call-handover-dialog.tsx#OnCallHandoverDialog|Bereitschaft übergeben': {
    audits: [{ route: '/service/bereitschaft', role: 'admin', opener: 'service.on-call-handover' }],
  },
  'components/on-call/on-call-history-dialog.tsx#OnCallHistoryDialog|Verlauf der Bereitschaft': {
    audits: [{ route: '/service/bereitschaft', role: 'admin', opener: 'service.on-call-history' }],
  },
  "components/on-call/on-call-week-content.tsx#WeekDialogs|{runsNow ? 'Bereitschaft jetzt beenden?' : 'Bereitschaft absagen?'}":
    {
      audits: [{ route: '/service/bereitschaft', role: 'admin', opener: 'service.on-call-end' }],
    },
  'components/service/maintenance-due-action-dialog.tsx#MaintenanceDueActionDialog|Fälligkeit bearbeiten': {
    audits: [
      { route: '/service/wartung', role: 'admin', opener: 'service.due-action' },
      { route: '/service/wartung', role: 'admin', opener: 'service.due-completion' },
    ],
  },
  'components/delivery/document-delivery-dialog.tsx#DocumentDeliveryDialog|{host.title}': {
    audits: [
      { route: '/service/wartung', role: 'admin', opener: 'service.report-delivery' },
      { route: '/service/wartung', role: 'admin', opener: 'service.report-delivery-email' },
      { route: '/angebote/[offerId]', role: 'admin', opener: 'commercial.offer-delivery' },
      { route: '/angebote/[offerId]', role: 'admin', opener: 'commercial.offer-delivery-email' },
    ],
  },
  'components/service/maintenance-plan-action-dialog.tsx#MaintenancePlanActionDialog|{title}': {
    audits: [{ route: '/service/wartung', role: 'admin', opener: 'service.plan-action' }],
  },
  'components/service/maintenance-plan-contract-dialog.tsx#MaintenancePlanContractDialog|Vertrag zuordnen': {
    audits: [{ route: '/service/wartung', role: 'admin', opener: 'service.plan-contract' }],
  },
  "components/service/maintenance-plan-dialog.tsx#MaintenancePlanDialog|{initial ? 'Wartungsplan überarbeiten' : 'Wartungsplan anlegen'}":
    {
      audits: [
        { route: '/service/wartung', role: 'admin', opener: 'service.plan' },
        { route: '/service/anlagen/[equipmentNumber]', role: 'admin', opener: 'service.replacement-plan' },
      ],
    },
  'components/service/service-case-detail-dialogs.tsx#RelationDialog|Servicefälle verknüpfen': {
    audits: [{ route: '/service/faelle/[caseNumber]', role: 'admin', opener: 'service.case-relation' }],
  },
  'components/service/service-case-detail-dialogs.tsx#ServiceCaseEvidenceDialog|Arbeitsnachweis verknüpfen': {
    audits: [{ route: '/service/faelle/[caseNumber]', role: 'admin', opener: 'service.case-evidence' }],
  },
  'components/service/service-case-detail-dialogs.tsx#FollowUpDialog|Nachfassaktion anlegen': {
    audits: [{ route: '/service/faelle/[caseNumber]', role: 'admin', opener: 'service.case-follow-up' }],
  },
  "components/service/service-case-form-dialog.tsx#ServiceCaseFormDialog|{initial ? 'Servicefall bearbeiten' : 'Servicefall erfassen'}":
    {
      audits: [{ route: '/service/faelle', role: 'admin', opener: 'service.case-form' }],
    },
} as const satisfies Readonly<Record<string, DialogInventoryEntry>>;
