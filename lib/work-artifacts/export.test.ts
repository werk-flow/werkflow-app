import { describe, expect, test } from 'bun:test';

import { buildWorkArtifactExport } from './export';
import type { WorkArtifactActionRow, WorkArtifactDetail } from './types';

const ORGANIZATION_ID = '00000000-0000-4000-8000-000000000010';
const AUTHOR_ID = '00000000-0000-4000-8000-000000000011';
const REVISION_ID = '00000000-0000-4000-8000-000000000002';

const artifact: WorkArtifactDetail = {
  id: '00000000-0000-4000-8000-000000000001',
  organization_id: ORGANIZATION_ID,
  job_id: null,
  project_id: null,
  kind: 'measurement',
  status: 'approved',
  current_revision_id: REVISION_ID,
  version: 1,
  void_reason: null,
  voided_at: null,
  voided_by: null,
  created_at: '2026-08-24T08:00:00+00:00',
  created_by: AUTHOR_ID,
  updated_at: '2026-08-24T08:00:00+00:00',
  canReview: false,
  leadReadOnly: false,
  revisions: [
    {
      id: '00000000-0000-4000-8000-000000000002',
      artifact_id: '00000000-0000-4000-8000-000000000001',
      organization_id: ORGANIZATION_ID,
      revision_number: 2,
      kind: 'measurement',
      title: 'Aufmaß <Heizraum>',
      visibility: 'internal_only',
      captured_at: '2026-08-24T08:00:00+00:00',
      created_at: '2026-08-24T08:00:00+00:00',
      created_by: AUTHOR_ID,
      measurement_date: '2026-08-24',
      measurement_location: 'Keller & Flur',
      measurement_notes: null,
      correction_reason: null,
      corrects_revision_id: null,
      customer_statement: null,
      decisions: null,
      deliveries: null,
      impediments: null,
      instruction_item_id: null,
      materials_summary: null,
      next_visit_at: null,
      notable_events: null,
      outstanding_work: null,
      people_present: null,
      performed_work: null,
      progress: null,
      requires_customer_response: false,
      requires_signature: false,
      site_conditions: null,
      site_id: null,
      summary: null,
      visit_ended_at: null,
      visit_started_at: null,
      weather_conditions: null,
      work_date: null,
    },
  ],
  measurementLines: [
    {
      id: '00000000-0000-4000-8000-000000000003',
      organization_id: ORGANIZATION_ID,
      revision_id: '00000000-0000-4000-8000-000000000002',
      line_number: 1,
      description: 'Kupferrohr',
      location: 'Keller',
      quantity: 2.5,
      unit: 'meter',
      note: null,
    },
  ],
  defectDetails: [],
  changeDetails: [],
  documents: [],
  sources: [],
  actions: [],
};

const change: WorkArtifactDetail['changeDetails'][number] = {
  revision_id: REVISION_ID,
  organization_id: ORGANIZATION_ID,
  change_description: 'Rohr verlängert',
  change_reason: 'Umbau',
  requested_by_context: 'Bauleitung',
  expected_labor_minutes: null,
  actual_labor_minutes: null,
  expected_material_summary: null,
  actual_material_summary: null,
  authorization_state: 'not_requested',
  authorized_by: null,
  authorization_channel: null,
  authorized_on: null,
  price_basis: 'agreed_price',
  schedule_impact: null,
};
const previousChange = {
  ...change,
  revision_id: '00000000-0000-4000-8000-000000000007',
  price_basis: 'time_and_material',
} as const;
const changeReport: WorkArtifactDetail = {
  ...artifact,
  kind: 'change_work',
  revisions: artifact.revisions.map((revision) => ({
    ...revision,
    title: 'Regiearbeit',
    kind: 'change_work',
    visibility: 'customer_facing',
    measurement_date: null,
    measurement_location: null,
  })),
  measurementLines: [],
  changeDetails: [previousChange, change],
};

/** An action on the current revision without a signer, reason or comment. */
function revisionAction(
  id: string,
  actionType: WorkArtifactActionRow['action_type'],
  createdAt: string,
): WorkArtifactActionRow {
  return {
    id,
    organization_id: ORGANIZATION_ID,
    artifact_id: artifact.id,
    revision_id: REVISION_ID,
    action_type: actionType,
    created_at: createdAt,
    created_by: AUTHOR_ID,
    capture_method: null,
    comment: null,
    reason: null,
    responsibility_snapshot: null,
    signature_document_id: null,
    signer_company_context: null,
    signer_name: null,
    signer_relationship: null,
    signer_role: null,
    witness_context: null,
    wording_snapshot: null,
  };
}

describe('buildWorkArtifactExport', () => {
  test('is deterministic, escaped and self-identifying', () => {
    const first = buildWorkArtifactExport(artifact);
    const second = buildWorkArtifactExport(artifact);
    expect(first.bytes.equals(second.bytes)).toBe(true);
    expect(first.contentHash).toBe(second.contentHash);
    expect(first.html).toContain(`Inhalts-Hash ${first.contentHash}`);
    expect(first.html).toContain('Aufmaß &lt;Heizraum&gt;');
    expect(first.html).toContain('Keller &amp; Flur');
    // The meta line names the status by its label, never by its code.
    expect(first.html).toContain('Status Intern freigegeben · Renderer');
    expect(first.fileName).toBe(`Arbeitsnachweis-00000000-V2-${first.contentHash.slice(0, 8)}.html`);
  });

  test('only the current revision sets Abrechnung and changing it changes the export identity', () => {
    const agreed = buildWorkArtifactExport(changeReport);
    const timeAndMaterial = buildWorkArtifactExport({
      ...changeReport,
      changeDetails: [previousChange, { ...change, price_basis: 'time_and_material' }],
    });

    expect(agreed.html).toContain('<h2>Abrechnung</h2><p>Preis vereinbart</p>');
    expect(agreed.html).not.toContain('Nach Aufwand');
    expect(timeAndMaterial.html).toContain('<h2>Abrechnung</h2><p>Nach Aufwand</p>');
    expect(timeAndMaterial.html).not.toContain('Preis vereinbart');
    expect(agreed.html + timeAndMaterial.html).not.toMatch(/€|agreed_price|time_and_material/);
    expect(agreed.contentHash).not.toBe(timeAndMaterial.contentHash);
  });

  test('a missing basis never inherits Abrechnung from an older revision', () => {
    const withoutBasis = { ...change, price_basis: null };
    const current = buildWorkArtifactExport({ ...changeReport, changeDetails: [withoutBasis] });
    const withHistory = buildWorkArtifactExport({
      ...changeReport,
      changeDetails: [previousChange, withoutBasis],
    });
    expect(withHistory.html).not.toContain('Abrechnung');
    expect(withHistory.html).not.toContain('Nach Aufwand');
    expect(withHistory).toEqual(current);
    expect(current.contentHash).not.toBe(buildWorkArtifactExport(changeReport).contentHash);
  });

  test('a measurement never shows Abrechnung from a change detail', () => {
    expect(buildWorkArtifactExport({ ...artifact, changeDetails: [change] }).html).not.toContain(
      'Abrechnung',
    );
  });

  for (const report of [artifact, changeReport]) {
    test(`keeps ${report.kind} retry identity after the export event and document were recorded`, () => {
      const first = buildWorkArtifactExport(report);
      const afterExport: WorkArtifactDetail = {
        ...report,
        actions: [
          revisionAction('00000000-0000-4000-8000-000000000004', 'exported', '2026-08-24T08:01:00+00:00'),
        ],
        documents: [
          {
            id: '00000000-0000-4000-8000-000000000005',
            organization_id: ORGANIZATION_ID,
            revision_id: REVISION_ID,
            relation: 'rendered_export',
            document_id: '00000000-0000-4000-8000-000000000012',
            description: null,
            content_hash: first.contentHash,
            renderer_version: first.rendererVersion,
            created_at: '2026-08-24T08:01:00+00:00',
            created_by: AUTHOR_ID,
          },
        ],
      };

      expect(buildWorkArtifactExport(afterExport)).toEqual(first);
    });
  }

  test('changes identity when a rendered decision changes', () => {
    const first = buildWorkArtifactExport(artifact);
    const afterApproval: WorkArtifactDetail = {
      ...artifact,
      actions: [
        revisionAction(
          '00000000-0000-4000-8000-000000000006',
          'internal_approved',
          '2026-08-24T09:00:00+00:00',
        ),
      ],
    };
    expect(buildWorkArtifactExport(afterApproval).contentHash).not.toBe(first.contentHash);
  });
});
