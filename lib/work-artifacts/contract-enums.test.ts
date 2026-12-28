import { expectTypeOf, test } from 'bun:test';
import type { FieldArtifact } from '@werkflow/contracts/field-artifact';
import type { WorkArtifactDraftInput } from '@werkflow/contracts/work-artifact-draft';
import type {
  WorkArtifactContentInput,
  WorkArtifactKind,
  WorkArtifactVisibility,
} from '@werkflow/contracts/work-artifact-types';
import type { Database } from '@werkflow/database-types';

// The contracts package writes the draft's enum values out instead of reading the generated database
// types. `bun run typecheck` proves this test, not its run: it fails when the database or a written
// list gains, loses or renames a value.

type DatabaseEnums = Database['public']['Enums'];

/** Each enum field of the draft's content with the database's values. */
type DatabaseContentEnums = {
  defectSeverity: DatabaseEnums['work_artifact_defect_severity'];
  defectState: DatabaseEnums['work_artifact_defect_state'];
  authorizationState: DatabaseEnums['work_artifact_change_authorization_state'];
  authorizationChannel: DatabaseEnums['work_artifact_change_authorization_channel'];
  priceBasis: DatabaseEnums['work_artifact_change_price_basis'];
};

type DraftContent = WorkArtifactContentInput | WorkArtifactDraftInput['content'];

/** The same fields of a content type, and the unit of its measurement lines. */
type EnumsOf<Content extends DraftContent> = {
  [Field in keyof DatabaseContentEnums]: NonNullable<Content[Field]>;
};
type UnitOf<Content extends DraftContent> = NonNullable<Content['measurementLines']>[number]['unit'];

test('the draft payload and the content type name exactly the enum values of the database', () => {
  expectTypeOf<WorkArtifactDraftInput['kind']>().toEqualTypeOf<DatabaseEnums['work_artifact_kind']>();
  expectTypeOf<WorkArtifactDraftInput['visibility']>().toEqualTypeOf<
    DatabaseEnums['work_artifact_visibility']
  >();
  expectTypeOf<EnumsOf<WorkArtifactDraftInput['content']>>().toEqualTypeOf<DatabaseContentEnums>();
  expectTypeOf<UnitOf<WorkArtifactDraftInput['content']>>().toEqualTypeOf<
    DatabaseEnums['work_artifact_measurement_unit']
  >();

  expectTypeOf<WorkArtifactKind>().toEqualTypeOf<DatabaseEnums['work_artifact_kind']>();
  expectTypeOf<WorkArtifactVisibility>().toEqualTypeOf<DatabaseEnums['work_artifact_visibility']>();
  expectTypeOf<EnumsOf<WorkArtifactContentInput>>().toEqualTypeOf<DatabaseContentEnums>();
  expectTypeOf<UnitOf<WorkArtifactContentInput>>().toEqualTypeOf<
    DatabaseEnums['work_artifact_measurement_unit']
  >();
});

test('the field comparison covers the stored kinds, evidence relations and customer decisions', () => {
  type Content = FieldArtifact['content'];
  type Measurement = Extract<Content, { kind: 'measurement' }>;
  type Change = Extract<Content, { kind: 'change_work' }>;
  expectTypeOf<Change['priceBasis']>().toEqualTypeOf<DatabaseContentEnums['priceBasis'] | null>();
  expectTypeOf<Content['kind']>().toEqualTypeOf<DatabaseEnums['work_artifact_kind']>();
  expectTypeOf<Measurement['measurementLines'][number]['unit']>().toEqualTypeOf<
    DatabaseEnums['work_artifact_measurement_unit']
  >();
  expectTypeOf<FieldArtifact['attachments'][number]['kind']>().toEqualTypeOf<
    Exclude<DatabaseEnums['work_artifact_document_relation'], 'signature_mark' | 'rendered_export'>
  >();
  expectTypeOf<NonNullable<FieldArtifact['decision']>>().toEqualTypeOf<
    Extract<DatabaseEnums['work_artifact_action_type'], `customer_${string}`>
  >();
});
