import type { Database } from '@werkflow/database-types';
import { PDFDocument } from 'pdf-lib';
import { createHash, randomUUID } from 'node:crypto';
import { buildDocumentStoragePath } from '../../../../lib/documents/storage-path';
import { putStorageObject } from '../../../../lib/storage/r2';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { seedPublishedWorkTemplate, type SeedWorkTemplateItem } from '../../../golden/support/db/work';
import { PHOTOS } from './photo';
import { day, type CompanySeed } from './records';

/** What the company knows and keeps: qualifications, its work templates and its documents. */
export async function seedKnowledge(seed: CompanySeed): Promise<void> {
  await seedQualifications(seed);
  await seedTemplates(seed);
  await seedDocuments(seed);
}

type Holder = {
  person: string;
  /** Days before and after today. */
  from: number;
  until?: number;
  issuer?: string;
  evidence?: 'pending' | 'received';
  note?: string;
};

const QUALIFICATIONS: readonly {
  key: string;
  kind: 'skill' | 'certification';
  name: string;
  description: string;
  holders: readonly Holder[];
}[] = [
  {
    key: 'kaelte',
    kind: 'certification',
    name: 'Sachkunde Kältemittel, Kategorie I',
    description: 'Pflicht für Arbeiten am Kältekreis von Wärmepumpen und Klimageräten.',
    holders: [
      { person: 'aleksandra', from: -900, until: 560, issuer: 'Handwerkskammer', evidence: 'received' },
      { person: 'kim', from: -700, until: 24, issuer: 'Handwerkskammer', evidence: 'received' },
      { person: 'mehmet', from: -20, issuer: 'Schulungszentrum', evidence: 'pending' },
    ],
  },
  {
    key: 'gas',
    kind: 'certification',
    name: 'Arbeiten an Gasinstallationen nach TRGI',
    description: 'Unterweisung durch die verantwortliche Fachkraft, jedes Jahr neu.',
    holders: [
      { person: 'karla', from: -300, until: 65, issuer: 'Betrieb', evidence: 'received' },
      { person: 'kim', from: -300, until: 65, issuer: 'Betrieb', evidence: 'received' },
      { person: 'tobias', from: -400, until: -12, issuer: 'Betrieb', evidence: 'received' },
    ],
  },
  {
    key: 'trinkwasser',
    kind: 'certification',
    name: 'Trinkwasserhygiene, Probenahme an Entnahmestellen',
    description: 'Wer Proben für das Labor nimmt, braucht diesen Nachweis.',
    holders: [
      { person: 'tobias', from: -500, until: 600, issuer: 'Fachverband', evidence: 'received' },
      { person: 'konrad', from: -120, until: 975, issuer: 'Fachverband', evidence: 'received' },
    ],
  },
  {
    key: 'schweissen',
    kind: 'skill',
    name: 'Hartlöten und Schweißen',
    description: 'Kupfer und Stahl bis DN 80.',
    holders: [
      { person: 'mehmet', from: -1200 },
      { person: 'aleksandra', from: -1100, note: 'Auch Stahlrohr an der Heizzentrale.' },
    ],
  },
  {
    key: 'fliesen',
    kind: 'skill',
    name: 'Bodengleiche Duschen abdichten',
    description: 'Verbundabdichtung mit Gefälleplatte.',
    holders: [
      { person: 'mehmet', from: -800 },
      { person: 'kim', from: 21 },
    ],
  },
];

async function seedQualifications(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, ownerId, records } = seed;
  const actor = { p_actor_id: ownerId, p_organization_id: organizationId };
  const { data: retired } = await admin
    .rpc('create_capability_definition', {
      ...actor,
      p_kind: 'skill',
      p_name: 'Einweisung in die alte Rohrpresse',
      p_description: 'Gerät außer Betrieb.',
      p_warning_days: 0,
    })
    .throwOnError();
  await admin.rpc('retire_capability_definition', { ...actor, p_capability_id: retired }).throwOnError();
  for (const { key, kind, name, description, holders } of QUALIFICATIONS) {
    const { data: definition } = await admin
      .rpc('create_capability_definition', {
        p_actor_id: ownerId,
        p_organization_id: organizationId,
        p_kind: kind,
        p_name: name,
        p_description: description,
        p_warning_days: kind === 'certification' ? 60 : 0,
      })
      .throwOnError();
    records.add('capability', key, definition);
    for (const holder of holders)
      await admin
        .rpc(
          'add_employee_capability',
          rpcArgs('add_employee_capability', {
            p_actor_id: ownerId,
            p_organization_id: organizationId,
            p_employee_record_id: records.id('employee', holder.person),
            p_capability_id: definition,
            p_valid_from: day(seed, holder.from),
            p_valid_until: holder.until === undefined ? null : day(seed, holder.until),
            p_issuer: holder.issuer ?? null,
            p_renewal_due_date: null,
            p_confirmation_status: holder.evidence === 'received' ? 'confirmed' : 'unconfirmed',
            p_evidence_state: holder.evidence ?? 'not_required',
            p_operational_note: holder.note ?? null,
            p_supersedes_id: null,
          }),
        )
        .throwOnError();
  }
}

const TEMPLATES: readonly {
  name: string;
  target: 'job' | 'project';
  items: readonly SeedWorkTemplateItem[];
}[] = [
  {
    name: 'Wartung Gas-Brennwertgerät',
    target: 'job',
    items: [
      { content: 'Gerät spannungsfrei schalten und Gashahn schließen', groupLabel: 'Vorbereitung' },
      { content: 'Brenner und Wärmetauscher reinigen', groupLabel: 'Wartung' },
      { content: 'Siphon und Kondensatablauf prüfen', groupLabel: 'Wartung', itemKind: 'checklist' },
      {
        content: 'Abgasmessung durchführen',
        groupLabel: 'Abschluss',
        evidenceDescription: 'Messprotokoll als Foto oder Ausdruck',
        dependsOn: 'Brenner und Wärmetauscher reinigen',
      },
      { content: 'Kundin oder Kunden einweisen', groupLabel: 'Abschluss', requirementState: 'optional' },
    ],
  },
  {
    name: 'Badsanierung in bewohnter Wohnung',
    target: 'project',
    items: [
      { content: 'Laufwege abdecken und Staubschutz setzen' },
      { content: 'Alte Objekte und Leitungen ausbauen' },
      { content: 'Rohinstallation abdrücken', evidenceDescription: 'Druckprotokoll' },
      { content: 'Fertiginstallation und Einweisung', dependsOn: 'Rohinstallation abdrücken' },
    ],
  },
  {
    name: 'Trinkwasserprobe an mehreren Entnahmestellen mit Übergabe an das Labor',
    target: 'job',
    items: [
      { content: 'Entnahmestelle desinfizieren und ablaufen lassen' },
      { content: 'Probe nehmen und beschriften', itemKind: 'checklist' },
      { content: 'Probe gekühlt an das Labor übergeben' },
    ],
  },
];

async function seedTemplates(seed: CompanySeed): Promise<void> {
  for (const { name, target, items } of TEMPLATES)
    await seedPublishedWorkTemplate({
      orgId: seed.organizationId,
      actorId: seed.officeId,
      name,
      targetType: target,
      items,
    });
}

type CompanyDocument = {
  name: string;
  category: 'photo' | 'contract' | 'invoice' | 'offer' | 'report' | 'other';
  folder?: string;
  link?: readonly [
    'employee' | 'job' | 'project' | 'client' | 'request' | 'equipment' | 'service_case',
    string,
  ];
  by?: string;
  photo?: keyof typeof PHOTOS;
};

const FOLDERS = [
  'Vorlagen und Formulare',
  'Arbeitssicherheit',
  'Datenblätter der Hersteller',
  'Schulungen',
] as const;
const DOCUMENTS: readonly CompanyDocument[] = [
  { name: 'Übergabeprotokoll Heizungsanlage.pdf', category: 'other', folder: FOLDERS[0] },
  { name: 'Einwilligung Fotoaufnahmen auf der Baustelle.pdf', category: 'other', folder: FOLDERS[0] },
  { name: 'Gefährdungsbeurteilung Heißarbeiten.pdf', category: 'report', folder: FOLDERS[1] },
  { name: 'Unterweisung Leitern und Tritte.pdf', category: 'report', folder: FOLDERS[1] },
  { name: 'Montageanleitung Kaskadenregler.pdf', category: 'other', folder: FOLDERS[2] },
  {
    name: 'Rahmenvertrag Wohnungsbaugenossenschaft Sonnenhang.pdf',
    category: 'contract',
    link: ['client', 'sonnenhang'],
  },
  { name: 'Strangschema Haus 3 bis 7.pdf', category: 'report', link: ['project', 'heizzentrale'] },
  { name: 'Aushang Wassersperrung Haus 3.pdf', category: 'other', link: ['project', 'heizzentrale'] },
  { name: 'Druckprüfung Rohinstallation Duschbad.pdf', category: 'report', link: ['job', 'rohinstallation'] },
  {
    name: 'Strang 3 vor dem Austausch.png',
    category: 'photo',
    photo: 'risers',
    link: ['job', 'strang3'],
    by: 'kim',
  },
  {
    name: 'Geruchsverschluss vorher.png',
    category: 'photo',
    photo: 'trapBefore',
    link: ['job', 'backstube'],
    by: 'kim',
  },
  {
    name: 'Geruchsverschluss nachher, Anschluss neben dem Knetraum.png',
    category: 'photo',
    photo: 'trapAfter',
    link: ['job', 'backstube'],
    by: 'kim',
  },
  {
    name: 'Wasserfleck im Treppenhaus, Haus 6.png',
    category: 'photo',
    photo: 'dampCeiling',
    link: ['request', 'wasserfleck'],
  },
  { name: 'Einweisung in die Presswerkzeuge.pdf', category: 'report', link: ['employee', 'kim'] },
  { name: 'Zugangsplan zum Heizraum.pdf', category: 'other', link: ['client', 'weg'] },
  { name: 'Laborauftrag Trinkwasserprobe.pdf', category: 'other', link: ['client', 'vollmer'] },
  { name: 'Abgasprotokoll der letzten Wartung.pdf', category: 'report', link: ['equipment', 'therme'] },
  {
    name: 'Ersatzteilblatt Ventilatorlager LW 4000.pdf',
    category: 'other',
    link: ['service_case', 'lueftung'],
  },
];

async function seedDocuments(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, officeId } = seed;
  const { data: folders } = await admin
    .from('document_folders')
    .insert(FOLDERS.map((name) => ({ organization_id: organizationId, name, created_by: officeId })))
    .select('id, name')
    .throwOnError();
  const folderIds = new Map(folders.map(({ id, name }) => [name, id]));
  for (const document of DOCUMENTS) await fileDocument(seed, document, folderIds);
}

async function pdfBytes(name: string): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText(name.replace(/\.pdf$/, ''), { x: 36, y: 760, size: 13 });
  return Buffer.from(await pdf.save());
}

async function storeFile(
  organizationId: string,
  documentId: string,
  name: string,
  photo?: CompanyDocument['photo'],
) {
  const contentType = photo ? 'image/png' : 'application/pdf';
  const body = photo ? PHOTOS[photo]() : await pdfBytes(name);
  const path = buildDocumentStoragePath({ organizationId, documentId, fileName: name });
  await putStorageObject({ organizationId, path, body, contentType });
  return { path, contentType, body };
}

type OriginalFile = Omit<
  Database['public']['Functions']['register_invoice_original']['Args'],
  'p_organization_id' | 'p_actor_id' | 'p_invoice_id'
>;

/** Upload the PDF and wait for its offer or invoice writer to register those same bytes. */
export async function storeOriginal(
  organizationId: string,
  name: string,
  register: (file: OriginalFile) => Promise<void>,
): Promise<void> {
  const documentId = randomUUID();
  const { path, body } = await storeFile(organizationId, documentId, name);
  await register({
    p_document_id: documentId,
    p_storage_path: path,
    p_file_name: name,
    p_size_bytes: body.byteLength,
    p_content_hash: createHash('sha256').update(body).digest('hex'),
  });
}

async function fileDocument(
  seed: CompanySeed,
  { name, category, folder, link, by, photo }: CompanyDocument,
  folderIds: ReadonlyMap<string, string>,
): Promise<void> {
  const documentId = seed.records.add('document', name, randomUUID());
  const { path, contentType, body } = await storeFile(seed.organizationId, documentId, name, photo);
  const area = link?.[0] === 'employee' ? 'user' : link?.[0] === 'client' ? 'customer' : link?.[0];
  await seed.admin
    .rpc(
      'finalize_document_upload',
      rpcArgs('finalize_document_upload', {
        p_actor_id: by ? seed.records.id('user', by) : seed.officeId,
        p_organization_id: seed.organizationId,
        p_document_id: documentId,
        p_folder_id: (folder && folderIds.get(folder)) ?? null,
        p_storage_path: path,
        p_original_file_name: name,
        p_display_name: name,
        p_category: category,
        p_mime_type: contentType,
        p_size_bytes: body.byteLength,
        p_link_kind: link?.[0] ?? null,
        p_link_target_id: link && area ? seed.records.id(area, link[1]) : null,
      }),
    )
    .throwOnError();
}
