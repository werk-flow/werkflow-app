import { sameFields } from '@/lib/ui/memo-equality';

export type RelationAttempt<Draft> = { key: string; draft: Draft };

/** A reopened dialog may retry only the values it sent. */
export function previousRelationKey<Draft extends object>(
  draft: Draft,
  attempt: RelationAttempt<Draft> | undefined,
): string | undefined {
  return attempt && sameFields(draft, attempt.draft) ? attempt.key : undefined;
}
