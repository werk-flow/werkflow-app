/** Pure naming rules of the document library: copy names and the next free folder name. */

export function getCopyDisplayName(fileName: string): string {
  return `Kopie von ${fileName.trim() || 'Dokument'}`;
}

/**
 * The preferred folder name, or the first `name (n)` that no sibling uses,
 * compared case-insensitively. A document's name is numbered by the database
 * function that writes it (`app_private.free_document_name`).
 */
export function firstAvailableName(preferredName: string, takenNames: ReadonlySet<string>): string {
  const taken = new Set([...takenNames].map((name) => name.toLowerCase()));
  if (!taken.has(preferredName.toLowerCase())) return preferredName;

  let counter = 1;
  while (taken.has(`${preferredName} (${counter})`.toLowerCase())) counter++;
  return `${preferredName} (${counter})`;
}
