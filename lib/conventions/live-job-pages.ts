import ts from 'typescript';
import type { RealtimeTable } from '@/lib/realtime/tables';
import { liveExpression } from './live-view-program';
import { routeOfPage } from './route-groups';
import { unwrap } from './query-chains';

export type JobAudience = 'employee' | 'office';
export type LivePage = { role?: JobAudience; hidden?: ReadonlySet<ts.Node> };

/** Both job URLs return the field page early. Keep the enclosing page and its shared reads on both sides. */
export function jobPages(source: ts.SourceFile): LivePage[] {
  if (!routeOfPage(source.fileName).endsWith('/[jobNumber]')) return [{}];
  const branch = source.forEachChild(function find(node): ts.IfStatement | undefined {
    if (ts.isIfStatement(node)) {
      const field = node.thenStatement;
      const last = ts.isBlock(field) ? field.statements.at(-1) : field;
      const returned = last && ts.isReturnStatement(last) && last.expression && unwrap(last.expression);
      const condition = unwrap(node.expression);
      if (
        ts.isPrefixUnaryExpression(condition) &&
        condition.operator === ts.SyntaxKind.ExclamationToken &&
        ts.isCallExpression(condition.operand) &&
        condition.operand.expression.getText() === 'canDoOfficeWork' &&
        returned &&
        ts.isJsxSelfClosingElement(returned) &&
        returned.tagName.getText() === 'FieldWorkPackPage'
      )
        return node;
    }
    return node.forEachChild(find);
  });
  if (!branch || !ts.isBlock(branch.parent) || branch.elseStatement)
    throw new Error(`${source.fileName}: cannot separate the employee and office job pages`);
  const statements = branch.parent.statements;
  return [
    { role: 'employee', hidden: new Set(statements.slice(statements.indexOf(branch) + 1)) },
    { role: 'office', hidden: new Set([branch.thenStatement]) },
  ];
}

/** Client-owned lines have their own reader enabled only for the employee. */
export function fieldOnly(
  checker: ts.TypeChecker,
  enabled: ts.Expression | undefined,
  seen = new Set<ts.Node>(),
): boolean {
  const value = liveExpression(checker, enabled, seen);
  if (!value) return false;
  if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
    return fieldOnly(checker, value.left, seen) || fieldOnly(checker, value.right, seen);
  return (
    ts.isPrefixUnaryExpression(value) &&
    value.operator === ts.SyntaxKind.ExclamationToken &&
    value.operand.getText() === 'isAdminOrManager'
  );
}

// The job's assignment, organization or own-row SELECT policies permit these events.
// New field sources need an explicit check of their policy before a direct listener counts.
const sharedRows = new Set<string>([
  'jobs',
  'projects',
  'job_assignments',
  'job_instruction_items',
  'job_instruction_item_evidence_fulfillments',
  'job_material_lines',
  'inventory_movements',
  'inventory_stock_levels',
  'documents',
  'document_links',
  'planning_dispatches',
  'planning_dispatch_recipients',
  'planning_dispatch_acknowledgements',
  'planning_occurrences',
  'site_access_proposals',
  'work_artifacts',
  'work_handover_packages',
  'time_entries',
  'time_sessions',
  'time_segments',
  'work_blockers',
  'work_dependencies',
] satisfies RealtimeTable[]);

const assignmentSignal = new Set<string>([
  'clients',
  'client_contacts',
  'client_sites',
  'installed_equipment',
  'inventory_items',
  'inventory_locations',
] satisfies RealtimeTable[]);

// The office can select the rows behind the assignment signal and the job's office panels.
const officeRows = new Set<string>([
  'employee_records',
  'work_leads',
  'invoices',
  'service_cases',
  'inventory_categories',
  'inventory_suppliers',
  'inventory_item_barcodes',
  'offers',
  'client_requests',
] satisfies RealtimeTable[]);

export function subscriptionForRead(source: string, role?: JobAudience): string | undefined {
  if (source === 'profiles') return 'profile_signals';
  if (!role || sharedRows.has(source)) return source;
  if (assignmentSignal.has(source)) return role === 'employee' ? 'job_equipment_signals' : source;
  return role === 'office' && officeRows.has(source) ? source : undefined;
}

// The field projection of these shared reads uses personnel rows for access, dispatch and own ids.
// Another reader of employee_records needs a fresh review of which fields reach the page.
const personnelLookups = new Set([
  'lib/data/cached.ts',
  'lib/dispatch/server.ts',
  'lib/planning/server.ts',
  'lib/responsibilities/work-lead.ts',
  'lib/time-corrections/approved-projection.ts',
  'lib/time-tracking/canonical-entries.ts',
  'lib/work-lifecycle/options.ts',
  'lib/work-lifecycle/snapshot-read.ts',
]);

/** Shared server readers reach data which this job page does not present to this role. */
export function jobPageShows(role: JobAudience, source: string, file: string): boolean {
  if (role === 'employee') {
    if (source === 'work_leads' && file === 'lib/responsibilities/work-lead.ts') return false;
    if (source === 'employee_records' && personnelLookups.has(file)) return false;
    // Only managers check whether an original can accept new document links.
    if (source === 'invoices' && file === 'lib/documents/link-options.ts') return false;
  }
  // These snapshots include a warning shown only on the separate handover review.
  // The job's dispatch cards have their own reader.
  return !(
    role === 'office' &&
    source === 'planning_dispatches' &&
    (file === 'lib/work-handover/workspace.ts' || file === 'lib/work-lifecycle/snapshot-read.ts')
  );
}
